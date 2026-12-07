import * as slabRemeasurementRepository from "../repositories/slabRemeasurement.repository";
import * as slabRepository from "../repositories/slab.repository";
import { AppError } from "../helper/appError";
import { INVENTORY_ITEM_STATUS } from "../constants";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

export async function createSlabLogService(slabLogData: any) {
  const slab = await slabRepository.findByIdSimple(slabLogData.slabId);

  if (!slab) {
    throw new AppError("Slab not found", 400);
  }

  if (slab.status == INVENTORY_ITEM_STATUS.IN_INVENTORY) {
    return await withAuditEvent(AUDIT_EVENTS.SLAB_REMEASURE, async ({ transaction }) => {
      return await slabRemeasurementRepository.createSlabLog(slabLogData, transaction);
    });
  } else {
    throw new AppError(`Slab is not in inventory it's status is ${slab.status}`, 400);
  }
}
