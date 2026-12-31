import { Op } from "sequelize";
import { sequelize } from "../config/database";
import * as models from "../models";
import { SIPL_FILE_TYPE, SiplFileType } from "../constants";
import { BILL_REFERENCE_TYPES, FILE_UPLOAD_STATUS } from "../constants/tableTypes";
import { AppError } from "../helper/appError";
import { scoped } from "../utils/scoped";
import * as siplRepository from "../repositories/sipl.repository";
import * as siplFileRepository from "../repositories/siplFile.repository";
import * as s3FileRepo from "../repositories/s3File.repository";
import * as s3FileService from "./s3File.service";

/**
 * Fetch all files attached to a SIPL, enriched with signed S3 URLs,
 * linked Vendor Bill info, uploader info, and per-file AI scan status.
 */
export const getSiplFilesWithDetails = async (siplId: number) => {
  const rows: any[] = await siplFileRepository.findSiplFilesBySiplId(siplId);
  const plainFiles = rows.map((r: any) => r.get({ plain: true }));

  if (plainFiles.length === 0) {
    return [];
  }

  const siplFileIds = plainFiles.map((f: any) => f.id);

  // Fetch AI extraction drafts/confirmations associated with these files
  const tempItems: any[] = await scoped(models.TempAiExtractedSiplItem).findAll({
    where: {
      siplId,
      siplFileId: { [Op.in]: siplFileIds },
    },
    order: [["createdAt", "DESC"]],
  });

  const latestTempByFileId = new Map<number, any>();
  for (const item of tempItems) {
    const plain = item.get({ plain: true });
    const fid = Number(plain.siplFileId);
    if (fid && !latestTempByFileId.has(fid)) {
      latestTempByFileId.set(fid, plain);
    }
  }

  return await Promise.all(
    plainFiles.map(async (file: any) => {
      if (file.s3File?.s3Bucket && file.s3File?.s3Key) {
        file.s3File.url = await s3FileService.generateSignedGetUrl(
          file.s3File.s3Bucket,
          file.s3File.s3Key
        );
      }

      const latestTemp = latestTempByFileId.get(Number(file.id));
      let aiScanStatus: "none" | "pending" | "confirmed" = "none";
      let pendingDraftCount = 0;
      let confirmedCount = 0;
      let tempId: number | null = null;

      if (latestTemp) {
        const count = Array.isArray(latestTemp.extractedData) ? latestTemp.extractedData.length : 0;
        if (latestTemp.status === "pending") {
          aiScanStatus = "pending";
          pendingDraftCount = count;
          tempId = latestTemp.id;
        } else if (latestTemp.status === "confirmed") {
          aiScanStatus = "confirmed";
          confirmedCount = count;
          tempId = latestTemp.id;
        }
      }

      return {
        ...file,
        aiScanStatus,
        pendingDraftCount,
        confirmedCount,
        tempId,
      };
    })
  );
};

/**
 * Attach one or more confirmed S3 files to a SIPL with a specific fileType
 * and optional Vendor Bill link (required when fileType === 'vendor_bill').
 */
export const attachSiplFiles = async (
  siplId: number,
  input: {
    s3FileIds: number[];
    fileType: SiplFileType;
    billId?: number | null;
  },
  user: { clientId: number; accountId: number }
) => {
  const { s3FileIds, fileType, billId } = input;
  const uniqueS3FileIds = Array.from(new Set(s3FileIds));

  await sequelize.transaction(async (transaction) => {
    const sipl: any = await siplRepository.findSIPLByIdScoped(siplId, transaction);
    if (!sipl) {
      throw new AppError("SIPL not found.", 404);
    }
    if (sipl.status === "canceled") {
      throw new AppError("Cannot upload documents to a canceled SIPL.", 400);
    }

    let resolvedBillId: number | null = null;
    if (fileType === SIPL_FILE_TYPE.VENDOR_BILL && billId) {
      const bill: any = await scoped(models.Bill).findOne({
        where: {
          id: billId,
          referenceType: BILL_REFERENCE_TYPES.SIPL,
          referenceId: siplId,
        },
        transaction,
      });
      if (!bill) {
        throw new AppError("Selected Vendor Bill does not exist on this SIPL.", 404);
      }
      resolvedBillId = bill.id;
    }

    // Validate all S3 files exist, belong to this tenant, and are confirmed active
    const s3Files: any[] = await scoped(models.S3File).findAll({
      where: {
        id: { [Op.in]: uniqueS3FileIds },
        clientId: user.clientId,
      },
      transaction,
    });

    if (s3Files.length !== uniqueS3FileIds.length) {
      throw new AppError("One or more uploaded files could not be found.", 404);
    }

    for (const s3File of s3Files) {
      if (s3File.status !== FILE_UPLOAD_STATUS.ACTIVE) {
        throw new AppError(
          `File "${s3File.originalName}" has not been confirmed yet. Please wait for upload completion.`,
          400
        );
      }
    }

    const recordsToCreate = uniqueS3FileIds.map((s3FileId) => ({
      siplId,
      s3FileId,
      fileType,
      billId: resolvedBillId,
      clientId: user.clientId,
      uploadedById: user.accountId,
    }));

    await siplFileRepository.createSiplFiles(recordsToCreate, transaction);

    // Mark S3 files permanent
    await Promise.all(
      uniqueS3FileIds.map((fid) => s3FileRepo.markS3FilePermanent(fid, transaction))
    );
  });

  return await getSiplFilesWithDetails(siplId);
};

/**
 * Delete a file attached to a SIPL (and its S3 object if unreferenced elsewhere).
 */
export const deleteSiplFile = async (siplId: number, fileId: number) => {
  return await sequelize.transaction(async (transaction) => {
    const sipl: any = await siplRepository.findSIPLByIdScoped(siplId, transaction);
    if (!sipl) {
      throw new AppError("SIPL not found.", 404);
    }
    if (sipl.status === "canceled") {
      throw new AppError("Cannot delete documents from a canceled SIPL.", 400);
    }

    const siplFile: any = await siplFileRepository.findSiplFileById(siplId, fileId, transaction);
    if (!siplFile) {
      throw new AppError("SIPL document not found.", 404);
    }

    const s3FileId = Number(siplFile.s3FileId);

    // If legacy sipls.s3FileId pointed to this file, clear it safely
    if (sipl.s3FileId && Number(sipl.s3FileId) === s3FileId) {
      await scoped(models.SIPL).update(
        { s3FileId: null },
        { where: { id: siplId }, transaction }
      );
    }

    await siplFileRepository.deleteSiplFileById(siplId, fileId, transaction);

    const remainingRefs = await siplFileRepository.countSiplFilesByS3FileId(
      s3FileId,
      fileId,
      transaction
    );
    if (remainingRefs === 0) {
      await s3FileService.deleteS3File(s3FileId, transaction);
    }

    return { deletedId: fileId };
  });
};
