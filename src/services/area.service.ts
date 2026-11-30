import Area from "../models/area.model";
import { scoped } from "../utils/scoped";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";

export const createArea = async (data: any, clientId: number) => {
  return await withAuditEvent(AUDIT_EVENTS.AREA_CREATE, async ({ transaction }) => {
    return await scoped(Area).create({ ...data, clientId }, { transaction });
  });
};

export const getAreasByWarehouse = async (warehouseId: number) => {
  return await scoped(Area).findAll({
    where: { warehouseId },
    order: [["createdAt", "DESC"]],
  });
};

export const getAreaById = async (id: number) => {
  return await scoped(Area).findOne({
    where: { id },
  });
};

export const updateArea = async (id: number, data: any) => {
  return await withAuditEvent(AUDIT_EVENTS.AREA_UPDATE, async ({ transaction }) => {
    const [updatedCount] = await scoped(Area).update(data, {
      where: { id },
      transaction,
      individualHooks: true,
    });
    if (updatedCount > 0) {
      return await scoped(Area).findOne({
        where: { id },
        transaction,
      });
    }
    return null;
  });
};

export const deleteArea = async (id: number) => {
  return await withAuditEvent(AUDIT_EVENTS.AREA_DELETE, async ({ transaction }) => {
    return await scoped(Area).destroy({
      where: { id },
      transaction,
      individualHooks: true,
    });
  });
};
