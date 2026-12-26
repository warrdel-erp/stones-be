import { Op, Transaction } from "sequelize";
import UserReadStatus from "../models/userReadStatus.model";
import { scoped } from "../utils/scoped";
import { ReadEntityType } from "../constants/readStatus";

export const findReadStatus = async (
  accountId: number,
  entityType: ReadEntityType,
  entityId: number,
  transaction?: Transaction
) => {
  return scoped(UserReadStatus).findOne({
    where: {
      accountId,
      entityType,
      entityId,
    },
    attributes: ["entityId", "readAt"],
    raw: true,
    transaction,
  });
};

export const insertReadStatusIgnoreDuplicates = async (
  rows: Array<{
    accountId: number;
    entityType: ReadEntityType;
    entityId: number;
    readAt: Date;
  }>,
  transaction?: Transaction
) => {
  if (!rows.length) {
    return [];
  }

  return scoped(UserReadStatus).bulkCreate(rows, {
    ignoreDuplicates: true,
    transaction,
    skipAudit: true,
  } as any);
};

export const findReadStatusesByEntityIds = async (
  accountId: number,
  entityType: ReadEntityType,
  entityIds: number[]
): Promise<Array<{ entityId: number; readAt: Date | string }>> => {
  if (!entityIds.length) {
    return [];
  }

  return scoped(UserReadStatus).findAll({
    where: {
      accountId,
      entityType,
      entityId: {
        [Op.in]: entityIds,
      },
    },
    attributes: ["entityId", "readAt"],
    raw: true,
  });
};
