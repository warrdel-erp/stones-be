import { Transaction } from "sequelize";
import { AppError } from "../helper/appError";
import {
  MAX_READ_STATUS_BATCH_SIZE,
  ReadEntityType,
} from "../constants/readStatus";
import * as readStatusRepository from "../repositories/readStatus.repository";
import * as readStatusTabSummaryRepository from "../repositories/readStatusTabSummary.repository";
import { requestContext } from "../utils/requestContext";
import { READ_ENTITY_TYPE, READ_ENTITY_TYPE_VALUES } from "../constants/readStatus";

export const markRecordAsRead = async (
  accountId: number,
  entityType: ReadEntityType,
  entityId: number,
  transaction?: Transaction
) => {
  if (!accountId) {
    throw new AppError("Account ID is required to track read status", 400);
  }

  const existing = await readStatusRepository.findReadStatus(
    accountId,
    entityType,
    entityId,
    transaction
  );

  if (existing) {
    return {
      entityType,
      entityId,
      isRead: true,
      readAt: new Date(existing.readAt).toISOString(),
    };
  }

  const readAt = new Date();
  await readStatusRepository.insertReadStatusIgnoreDuplicates(
    [{ accountId, entityType, entityId, readAt }],
    transaction
  );

  return {
    entityType,
    entityId,
    isRead: true,
    readAt: readAt.toISOString(),
  };
};

export const getReadStatusMap = async (
  accountId: number,
  entityType: ReadEntityType,
  entityIds: number[]
) => {
  if (!accountId) {
    throw new AppError("Account ID is required to fetch read status", 400);
  }

  const uniqueIds = Array.from(
    new Set(entityIds.filter((id) => Number.isInteger(id) && id > 0))
  ).slice(0, MAX_READ_STATUS_BATCH_SIZE);

  if (!uniqueIds.length) {
    return {
      entityType,
      readMap: {} as Record<number, string>,
    };
  }

  const rows = await readStatusRepository.findReadStatusesByEntityIds(
    accountId,
    entityType,
    uniqueIds
  );

  const readMap: Record<number, string> = {};
  for (const row of rows) {
    readMap[Number(row.entityId)] = new Date(row.readAt).toISOString();
  }

  return {
    entityType,
    readMap,
  };
};

/**
 * Optional server-side helper to enrich any list of plain/Sequelize records
 * with `isRead` and `readAt` fields for the current authenticated account.
 */
export const attachReadStatus = async <T extends Record<string, any>>(
  entityType: ReadEntityType,
  records: T[],
  idField: string = "id"
): Promise<Array<T & { isRead: boolean; readAt: string | null }>> => {
  if (!records.length) {
    return [];
  }

  const accountId = requestContext.getStore()?.accountId;
  if (!accountId) {
    return records.map((record) => ({
      ...record,
      isRead: false,
      readAt: null,
    }));
  }

  const ids = records
    .map((record) => Number(record?.[idField]))
    .filter((id) => Number.isInteger(id) && id > 0);

  const { readMap } = await getReadStatusMap(accountId, entityType, ids);

  return records.map((record) => {
    const id = Number(record?.[idField]);
    const readAt = readMap[id] ?? null;
    return {
      ...record,
      isRead: Boolean(readAt),
      readAt,
    };
  });
};

export const getTabUnreadSummary = async (
  accountId: number,
  entityType: string,
  scope?: string
): Promise<{ entityType: ReadEntityType; tabs: Record<string, boolean> }> => {
  if (!accountId) {
    throw new AppError("Account ID is required to fetch tab read status", 400);
  }

  if (!READ_ENTITY_TYPE_VALUES.includes(entityType as ReadEntityType)) {
    throw new AppError(`Unsupported entityType: ${entityType}`, 400);
  }

  const store = requestContext.getStore();
  const clientId = store?.companyId || store?.clientId;
  if (!clientId) {
    throw new AppError("Tenant context not found", 400);
  }

  const typedEntity = entityType as ReadEntityType;
  let tabs: Record<string, boolean> = {};

  switch (typedEntity) {
    case READ_ENTITY_TYPE.PURCHASE_ORDER:
      tabs = await readStatusTabSummaryRepository.getPurchaseOrderTabUnread(
        clientId,
        accountId
      );
      break;
    case READ_ENTITY_TYPE.SALES_ORDER:
      tabs = await readStatusTabSummaryRepository.getSalesOrderTabUnread(
        clientId,
        accountId
      );
      break;
    case READ_ENTITY_TYPE.STOCK_TRANSFER:
      tabs = await readStatusTabSummaryRepository.getStockTransferTabUnread(
        clientId,
        accountId,
        store?.locationId,
        store?.locationScope
      );
      break;
    case READ_ENTITY_TYPE.RETURN:
      tabs = await readStatusTabSummaryRepository.getReturnTabUnread(
        clientId,
        accountId
      );
      break;
    case READ_ENTITY_TYPE.PACKAGING_LIST:
      tabs = await readStatusTabSummaryRepository.getPackagingListTabUnread(
        clientId,
        accountId
      );
      break;
    case READ_ENTITY_TYPE.LOADING_ORDER:
      tabs = await readStatusTabSummaryRepository.getLoadingOrderTabUnread(
        clientId,
        accountId
      );
      break;
    case READ_ENTITY_TYPE.SIPL:
      tabs = await readStatusTabSummaryRepository.getSiplTabUnread(
        clientId,
        accountId
      );
      break;
    case READ_ENTITY_TYPE.PRODUCT:
      tabs = await readStatusTabSummaryRepository.getProductTabUnread(
        clientId,
        accountId
      );
      break;
    case READ_ENTITY_TYPE.CUSTOMER:
      tabs = await readStatusTabSummaryRepository.getCustomerTabUnread(
        clientId,
        accountId,
        scope
      );
      break;
    case READ_ENTITY_TYPE.VENDOR:
      tabs = await readStatusTabSummaryRepository.getVendorTabUnread(
        clientId,
        accountId,
        scope
      );
      break;
    default:
      tabs = {};
      break;
  }

  return {
    entityType: typedEntity,
    tabs,
  };
};
