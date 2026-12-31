import { Op, Transaction } from "sequelize";
import * as models from "../models";
import { scoped } from "../utils/scoped";

export const createSiplFiles = async (records: any[], transaction?: Transaction) => {
  return await scoped(models.SiplFile).bulkCreate(records, { transaction });
};

export const findSiplFilesBySiplId = async (siplId: number, transaction?: Transaction) => {
  return await scoped(models.SiplFile).findAll({
    where: { siplId },
    include: [
      {
        model: models.S3File,
        as: "s3File",
      },
      {
        model: models.Bill,
        as: "bill",
        attributes: ["id", "invoice", "invoiceCode", "clientBillNumber", "amount", "billDate", "vendorId"],
        include: [
          {
            model: models.Vendor,
            as: "vendor",
            attributes: ["id", "name"],
          },
        ],
      },
      {
        association: "uploadedBy",
        attributes: ["id", "email"],
        include: [
          { association: "user", attributes: ["id", "username"] },
          { association: "client", attributes: ["id", "firstName", "lastName"] },
        ],
      },
    ],
    order: [["createdAt", "DESC"]],
    transaction,
  });
};

export const findSiplFileById = async (
  siplId: number,
  fileId: number,
  transaction?: Transaction
) => {
  return await scoped(models.SiplFile).findOne({
    where: { id: fileId, siplId },
    include: [
      {
        model: models.S3File,
        as: "s3File",
      },
    ],
    transaction,
  });
};

export const countSiplFilesByS3FileId = async (
  s3FileId: number,
  excludeSiplFileId?: number,
  transaction?: Transaction
) => {
  return await scoped(models.SiplFile).count({
    where: {
      s3FileId,
      ...(excludeSiplFileId ? { id: { [Op.ne]: excludeSiplFileId } } : {}),
    },
    transaction,
  });
};

export const deleteSiplFileById = async (
  siplId: number,
  fileId: number,
  transaction?: Transaction
) => {
  return await scoped(models.SiplFile).destroy({
    where: { id: fileId, siplId },
    transaction,
  });
};
