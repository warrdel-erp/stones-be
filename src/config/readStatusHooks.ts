import { Sequelize } from "sequelize-typescript";
import { TRACKED_MODEL_TO_ENTITY_TYPE } from "../constants/readStatus";
import { requestContext } from "../utils/requestContext";
import { scoped } from "../utils/scoped";
import UserReadStatus from "../models/userReadStatus.model";

const getModelName = (instance: any): string =>
  instance?.constructor?.name ||
  instance?._modelOptions?.name?.singular ||
  instance?.name ||
  "";

const getEntityId = (instance: any): number | null => {
  const pkAttr =
    instance?.constructor?.primaryKeyAttribute ||
    instance?.primaryKeyAttribute ||
    "id";
  const raw =
    instance?.get?.(pkAttr) ??
    instance?.[pkAttr] ??
    instance?.get?.("id") ??
    instance?.id;
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
};

const autoMarkCreatorRead = async (instances: any[], options: any) => {
  if (!instances.length || options?.skipReadTracking) {
    return;
  }

  const store = requestContext.getStore();
  const accountId = store?.accountId;
  const tenantId = store?.companyId || store?.clientId;
  if (!accountId || !tenantId) {
    return;
  }

  const rows: Array<{
    accountId: number;
    entityType: string;
    entityId: number;
    readAt: Date;
  }> = [];

  const now = new Date();

  for (const instance of instances) {
    const modelName = getModelName(instance);
    if (!modelName || modelName === "UserReadStatus") {
      continue;
    }

    const entityType = TRACKED_MODEL_TO_ENTITY_TYPE[modelName];
    if (!entityType) {
      continue;
    }

    const entityId = getEntityId(instance);
    if (!entityId) {
      continue;
    }

    rows.push({
      accountId: Number(accountId),
      entityType,
      entityId,
      readAt: now,
    });
  }

  if (!rows.length) {
    return;
  }

  try {
    await scoped(UserReadStatus).bulkCreate(rows, {
      ignoreDuplicates: true,
      transaction: options?.transaction,
      skipAudit: true,
      skipReadTracking: true,
    } as any);
  } catch (error) {
    console.error("[ReadStatusHooks] Failed to auto-mark created record as read:", error);
  }
};

/**
 * Registers global Sequelize hooks that automatically mark newly created
 * tracked records as read for the authenticated creator.
 */
export const applyReadStatusHooks = (sequelize: Sequelize) => {
  sequelize.addHook("afterCreate", async (instance: any, options: any) => {
    await autoMarkCreatorRead([instance], options);
  });

  sequelize.addHook("afterBulkCreate", async (instances: any[], options: any) => {
    if (options?.individualHooks || !Array.isArray(instances)) {
      return;
    }
    await autoMarkCreatorRead(instances, options);
  });
};
