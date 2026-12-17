import * as binRepository from "../repositories/bin.repository";
import * as models from "../models";
import { AppError } from "../helper/appError";
import { requestContext } from "../utils/requestContext";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

export async function getBinsByLocation(locationId: number) {
  // Check if location exists
  const location = await models.Location.findByPk(locationId);

  if (!location) {
    throw new AppError("Location not found", 400);
  }

  // Fetch bins from the repository
  return await binRepository.findBinsByLocation(locationId);
}

export async function create(payload: any, defaultLocationId: number) {
  const { name } = payload;

  if (!name) {
    throw new AppError("Name is required", 400);
  }

  const warehouse = await models.Warehouse.findOne({
    where: { locationId: defaultLocationId },
  });
  if (!warehouse) {
    throw new AppError("Warehouse not found for default location", 404);
  }

  const warehouseData = warehouse.get({ plain: true });
  const enrichedPayload = {
    name,
    areaId: payload.areaId,
    typeId: payload.typeId,
    warehouseId: warehouseData.id,
  };

  return await withAuditEvent(AUDIT_EVENTS.BIN_CREATE, async ({ transaction }) => {
    return await binRepository.createBin(enrichedPayload, { transaction });
  });
}

export async function getAll(status?: string) {
  return await binRepository.getAllBins(status);
}

export async function getOne(id: number) {
  const bin = await binRepository.getBinById(id);
  if (!bin) {
    throw new AppError("Bin not found", 404);
  }
  return bin;
}

export async function update(id: number, data: any) {
  const bin = await binRepository.getBinById(id);
  if (!bin) {
    throw new AppError("Bin not found", 404);
  }

  return await withAuditEvent(AUDIT_EVENTS.BIN_UPDATE, async ({ transaction }) => {
    await binRepository.updateBin(id, data, { transaction });
    return await binRepository.getBinById(id);
  });
}

export async function remove(id: number) {
  const bin = await binRepository.getBinById(id);
  if (!bin) {
    throw new AppError("Bin not found", 404);
  }
  try {
    return await withAuditEvent(AUDIT_EVENTS.BIN_DELETE, async ({ transaction }) => {
      return await binRepository.deleteBin(id, { transaction });
    });
  } catch (error) {
    throw new AppError("Bin can not be deleted", 400);
  }
}
