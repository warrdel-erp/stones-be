import { Transaction } from "sequelize";
import { AppError } from "../helper/appError";
import * as stockTransferRepository from "../repositories/stockTransfer.repository";
import { checkInventoryProductAvailability } from "./inventoryProduct.service";
import { withAuditEvent } from "../utils/withAuditEvent";
import { AUDIT_EVENTS } from "../constants/auditEvents";
import {
  STOCK_TRANSFER_ITEM_STATUS,
  STOCK_TRANSFER_STATUS,
} from "../constants/tableTypes";
import { INVENTORY_ITEM_STATUS } from "../constants";
import { requestContext } from "../utils/requestContext";
import {
  canCancelTransfer,
  canConfirmTransfer,
  canEditTransfer,
  canSubmitTransfer,
} from "../utils/stockTransferStatus";

export interface TransferActorContext {
  accountId: number;
  clientId: number;
  defaultLocationId?: number;
  locationScope?: "location" | "company";
}

const assertLocationScopeAccess = (
  actor: TransferActorContext,
  fromLocationId: number,
  toLocationId?: number,
  mode: "source_only" | "source_or_destination" = "source_only"
) => {
  if (actor.locationScope === "company") return;

  const userLocId = actor.defaultLocationId;
  if (!userLocId) {
    throw new AppError("Operating location is not configured for your account", 400);
  }

  if (mode === "source_only") {
    if (userLocId !== fromLocationId) {
      throw new AppError(
        "You can only create or modify stock transfers originating from your active warehouse location",
        403
      );
    }
    return;
  }

  if (userLocId !== fromLocationId && userLocId !== toLocationId) {
    throw new AppError(
      "Warehouse actions are limited to the matching source or destination location",
      403
    );
  }
};

const runWithLocationContext = async <T>(
  locationId: number,
  fn: () => Promise<T>
): Promise<T> => {
  const currentStore = requestContext.getStore();
  if (!currentStore) {
    return await fn();
  }
  return await requestContext.run(
    {
      ...currentStore,
      locationId,
    },
    fn
  );
};

const validateLocations = async (
  fromLocationId: number,
  toLocationId: number,
  transaction?: Transaction
) => {
  if (fromLocationId === toLocationId) {
    throw new AppError("Source and destination locations must be different", 400);
  }

  const [fromLoc, toLoc] = await Promise.all([
    stockTransferRepository.findLocationById(fromLocationId, transaction),
    stockTransferRepository.findLocationById(toLocationId, transaction),
  ]);

  if (!fromLoc) {
    throw new AppError("Source location not found", 404);
  }
  if (!toLoc) {
    throw new AppError("Destination location not found", 404);
  }

  return { fromLoc, toLoc };
};

const validateEligibleInventoryItems = async (
  inventoryProductIds: number[],
  fromLocationId: number,
  options: {
    checkPendingLocks: boolean;
    excludeTransferId?: number;
    transaction?: Transaction;
  }
) => {
  const uniqueIds = Array.from(new Set(inventoryProductIds));
  if (uniqueIds.length === 0) {
    throw new AppError("At least one inventory item must be selected", 400);
  }

  // Scope inventory product validation strictly to clientId + fromLocationId
  const inventoryProducts: any[] = await runWithLocationContext(fromLocationId, () =>
    stockTransferRepository.findInventoryProductsForValidation(
      uniqueIds,
      options.transaction
    )
  );

  const ipMap = new Map<number, any>();
  for (const ip of inventoryProducts) {
    ipMap.set(ip.id, ip);
  }

  const errors: string[] = [];

  for (const id of uniqueIds) {
    const ip = ipMap.get(id);
    if (!ip) {
      errors.push(`Item #${id} was not found in the selected source location`);
      continue;
    }

    if (ip.locationId !== fromLocationId) {
      errors.push(
        `Item ${ip.combinedNumber || `#${id}`} is no longer at the source location`
      );
      continue;
    }

    if (!checkInventoryProductAvailability(ip, false)) {
      const reason =
        ip.status !== INVENTORY_ITEM_STATUS.IN_INVENTORY
          ? `status is ${ip.status}`
          : "it is currently on Hold";
      errors.push(`Item ${ip.combinedNumber || `#${id}`} is not eligible (${reason})`);
    }
  }

  if (options.checkPendingLocks) {
    const lockedItems: any[] =
      await stockTransferRepository.findPendingTransferItemsByInventoryIds(
        uniqueIds,
        options.excludeTransferId,
        options.transaction
      );

    for (const locked of lockedItems) {
      const ip = ipMap.get(locked.inventoryProductId);
      const label = ip?.combinedNumber || `#${locked.inventoryProductId}`;
      const code = locked.stockTransfer?.code || `#${locked.stockTransferId}`;
      errors.push(`Item ${label} is already reserved in pending transfer ${code}`);
    }
  }

  if (errors.length > 0) {
    throw new AppError(errors[0], 400, errors);
  }

  return uniqueIds.map((id) => ipMap.get(id));
};

export const listStockTransfers = async (
  actor: TransferActorContext,
  query: {
    page?: number;
    limit?: number;
    status?: string;
    direction?: "all" | "outgoing" | "incoming";
    locationId?: number;
    search?: string;
    fromDate?: string;
    toDate?: string;
  }
) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));

  const restrictedLocationId =
    actor.locationScope === "company" ? undefined : actor.defaultLocationId;

  const operatingLocationId =
    actor.locationScope === "company"
      ? query.locationId || actor.defaultLocationId
      : actor.defaultLocationId;

  const { count, rows } = await stockTransferRepository.findAllPaginated({
    page,
    limit,
    status: query.status,
    direction: query.direction,
    operatingLocationId,
    restrictedLocationId,
    search: query.search,
    fromDate: query.fromDate,
    toDate: query.toDate,
  });

  const formatted = rows.map((row: any) => {
    const plain = row.toJSON ? row.toJSON() : row;
    const items = plain.items || [];
    let totalSqFt = 0;

    for (const item of items) {
      const slab = item.inventoryProduct?.slab;
      if (item.inventoryProduct?.isSlabType && slab) {
        const len = Number(slab.receivingLength ?? slab.packageLength ?? 0);
        const wid = Number(slab.receivingWidth ?? slab.packageWidth ?? 0);
        totalSqFt += (len * wid) / 144;
      }
    }

    return {
      ...plain,
      itemCount: items.length,
      totalSqFt: Math.round(totalSqFt * 100) / 100,
    };
  });

  return {
    data: formatted,
    paginationData: {
      total: count,
      page,
      limit,
      totalPages: Math.ceil(count / limit),
    },
  };
};

export const getStockTransferById = async (
  actor: TransferActorContext,
  id: number
) => {
  const transfer: any = await stockTransferRepository.findByIdWithDetails(id);
  if (!transfer) {
    throw new AppError("Stock transfer request not found", 404);
  }

  assertLocationScopeAccess(
    actor,
    transfer.fromLocationId,
    transfer.toLocationId,
    "source_or_destination"
  );

  return transfer;
};

export const createStockTransfer = async (
  actor: TransferActorContext,
  payload: {
    fromLocationId: number;
    toLocationId: number;
    transferDate: string;
    expectedArrivalDate?: string | null;
    reason: string;
    remarks?: string | null;
    status?: "DRAFT" | "PENDING";
    inventoryProductIds: number[];
  }
) => {
  const targetStatus =
    payload.status === STOCK_TRANSFER_STATUS.PENDING
      ? STOCK_TRANSFER_STATUS.PENDING
      : STOCK_TRANSFER_STATUS.DRAFT;

  assertLocationScopeAccess(actor, payload.fromLocationId, payload.toLocationId, "source_only");

  return await withAuditEvent(
    {
      eventType:
        targetStatus === STOCK_TRANSFER_STATUS.PENDING
          ? AUDIT_EVENTS.STOCK_TRANSFER_SUBMIT
          : AUDIT_EVENTS.STOCK_TRANSFER_CREATE,
      metadata: {
        fromLocationId: payload.fromLocationId,
        toLocationId: payload.toLocationId,
        targetStatus,
        itemCount: payload.inventoryProductIds.length,
      },
    },
    async ({ transaction }) => {
      await validateLocations(payload.fromLocationId, payload.toLocationId, transaction);

      const eligibleProducts = await validateEligibleInventoryItems(
        payload.inventoryProductIds,
        payload.fromLocationId,
        {
          checkPendingLocks: targetStatus === STOCK_TRANSFER_STATUS.PENDING,
          transaction,
        }
      );

      const now = new Date();
      const createdTransfer: any = await stockTransferRepository.createStockTransfer(
        {
          fromLocationId: payload.fromLocationId,
          toLocationId: payload.toLocationId,
          transferDate: payload.transferDate,
          expectedArrivalDate: payload.expectedArrivalDate || null,
          reason: payload.reason,
          remarks: payload.remarks || null,
          status: targetStatus,
          createdById: actor.accountId,
          submittedById:
            targetStatus === STOCK_TRANSFER_STATUS.PENDING ? actor.accountId : null,
          submittedAt: targetStatus === STOCK_TRANSFER_STATUS.PENDING ? now : null,
        },
        transaction
      );

      const itemStatus =
        targetStatus === STOCK_TRANSFER_STATUS.PENDING
          ? STOCK_TRANSFER_ITEM_STATUS.PENDING
          : STOCK_TRANSFER_ITEM_STATUS.DRAFT;

      const itemsToCreate = eligibleProducts.map((ip: any) => ({
        stockTransferId: createdTransfer.id,
        inventoryProductId: ip.id,
        productId: ip.productId,
        fromLocationId: payload.fromLocationId,
        toLocationId: payload.toLocationId,
        fromBinId: ip.binId || null,
        toBinId: null,
        status: itemStatus,
      }));

      await stockTransferRepository.bulkCreateItems(itemsToCreate, transaction);

      return await stockTransferRepository.findByIdWithDetails(
        createdTransfer.id,
        transaction
      );
    }
  );
};

export const updateStockTransfer = async (
  actor: TransferActorContext,
  id: number,
  payload: {
    fromLocationId?: number;
    toLocationId?: number;
    transferDate?: string;
    expectedArrivalDate?: string | null;
    reason?: string;
    remarks?: string | null;
    inventoryProductIds?: number[];
  }
) => {
  return await withAuditEvent(
    {
      eventType: AUDIT_EVENTS.STOCK_TRANSFER_UPDATE,
      metadata: { stockTransferId: id },
    },
    async ({ transaction }) => {
      const existing: any = await stockTransferRepository.findById(id, transaction);
      if (!existing) {
        throw new AppError("Stock transfer request not found", 404);
      }

      if (!canEditTransfer(existing.status)) {
        throw new AppError(
          `Only DRAFT transfers can be edited (current status: ${existing.status})`,
          400
        );
      }

      const nextFromLocationId = payload.fromLocationId ?? existing.fromLocationId;
      const nextToLocationId = payload.toLocationId ?? existing.toLocationId;

      assertLocationScopeAccess(actor, existing.fromLocationId, existing.toLocationId, "source_only");
      assertLocationScopeAccess(actor, nextFromLocationId, nextToLocationId, "source_only");

      await validateLocations(nextFromLocationId, nextToLocationId, transaction);

      const nextInventoryIds =
        payload.inventoryProductIds ??
        (existing.items || []).map((item: any) => item.inventoryProductId);

      const eligibleProducts = await validateEligibleInventoryItems(
        nextInventoryIds,
        nextFromLocationId,
        {
          checkPendingLocks: false,
          excludeTransferId: id,
          transaction,
        }
      );

      await stockTransferRepository.updateStockTransfer(
        id,
        {
          fromLocationId: nextFromLocationId,
          toLocationId: nextToLocationId,
          transferDate: payload.transferDate ?? existing.transferDate,
          expectedArrivalDate:
            payload.expectedArrivalDate !== undefined
              ? payload.expectedArrivalDate || null
              : existing.expectedArrivalDate,
          reason: payload.reason ?? existing.reason,
          remarks:
            payload.remarks !== undefined ? payload.remarks || null : existing.remarks,
        },
        transaction
      );

      // Replace draft items cleanly so fromLocationId/toLocationId/fromBinId snapshots stay exact
      await stockTransferRepository.deleteItemsByTransferId(id, transaction);
      const itemsToCreate = eligibleProducts.map((ip: any) => ({
        stockTransferId: id,
        inventoryProductId: ip.id,
        productId: ip.productId,
        fromLocationId: nextFromLocationId,
        toLocationId: nextToLocationId,
        fromBinId: ip.binId || null,
        toBinId: null,
        status: STOCK_TRANSFER_ITEM_STATUS.DRAFT,
      }));
      await stockTransferRepository.bulkCreateItems(itemsToCreate, transaction);

      return await stockTransferRepository.findByIdWithDetails(id, transaction);
    }
  );
};

export const submitStockTransfer = async (
  actor: TransferActorContext,
  id: number
) => {
  return await withAuditEvent(
    {
      eventType: AUDIT_EVENTS.STOCK_TRANSFER_SUBMIT,
      metadata: { stockTransferId: id },
    },
    async ({ transaction }) => {
      const existing: any = await stockTransferRepository.findById(id, transaction);
      if (!existing) {
        throw new AppError("Stock transfer request not found", 404);
      }

      if (!canSubmitTransfer(existing.status)) {
        throw new AppError(
          `Only DRAFT transfers can be submitted (current status: ${existing.status})`,
          400
        );
      }

      assertLocationScopeAccess(
        actor,
        existing.fromLocationId,
        existing.toLocationId,
        "source_only"
      );

      const itemIds = (existing.items || []).map((item: any) => item.inventoryProductId);
      const eligibleProducts = await validateEligibleInventoryItems(
        itemIds,
        existing.fromLocationId,
        {
          checkPendingLocks: true,
          excludeTransferId: id,
          transaction,
        }
      );

      // Refresh fromBinId snapshot at submission time
      const ipById = new Map<number, any>(eligibleProducts.map((ip: any) => [ip.id, ip]));
      for (const item of existing.items || []) {
        const ip = ipById.get(item.inventoryProductId);
        await stockTransferRepository.updateTransferItem(
          item.id,
          {
            fromBinId: ip?.binId || null,
            status: STOCK_TRANSFER_ITEM_STATUS.PENDING,
          },
          transaction
        );
      }

      await stockTransferRepository.updateStockTransfer(
        id,
        {
          status: STOCK_TRANSFER_STATUS.PENDING,
          submittedById: actor.accountId,
          submittedAt: new Date(),
        },
        transaction
      );

      return await stockTransferRepository.findByIdWithDetails(id, transaction);
    }
  );
};

export const confirmStockTransfer = async (
  actor: TransferActorContext,
  id: number
) => {
  return await withAuditEvent(
    {
      eventType: AUDIT_EVENTS.STOCK_TRANSFER_CONFIRM,
      metadata: { stockTransferId: id },
    },
    async ({ transaction }) => {
      const existing: any = await stockTransferRepository.findById(id, transaction);
      if (!existing) {
        throw new AppError("Stock transfer request not found", 404);
      }

      if (!canConfirmTransfer(existing.status)) {
        throw new AppError(
          `Only PENDING transfers can be confirmed (current status: ${existing.status})`,
          400
        );
      }

      assertLocationScopeAccess(
        actor,
        existing.fromLocationId,
        existing.toLocationId,
        "source_or_destination"
      );

      await validateLocations(existing.fromLocationId, existing.toLocationId, transaction);

      const itemIds = (existing.items || []).map((item: any) => item.inventoryProductId);
      const eligibleProducts = await validateEligibleInventoryItems(
        itemIds,
        existing.fromLocationId,
        {
          checkPendingLocks: true,
          excludeTransferId: id,
          transaction,
        }
      );

      const now = new Date();
      const ipById = new Map<number, any>(eligibleProducts.map((ip: any) => [ip.id, ip]));

      // Snapshot latest source bin before clearing and mark items TRANSFERRED
      for (const item of existing.items || []) {
        const ip = ipById.get(item.inventoryProductId);
        await stockTransferRepository.updateTransferItem(
          item.id,
          {
            fromBinId: ip?.binId ?? item.fromBinId ?? null,
            toBinId: null,
            status: STOCK_TRANSFER_ITEM_STATUS.TRANSFERRED,
            transferredAt: now,
          },
          transaction
        );
      }

      const slabInventoryIds = eligibleProducts
        .filter((ip: any) => ip.isSlabType)
        .map((ip: any) => ip.id);
      const genericInventoryIds = eligibleProducts
        .filter((ip: any) => !ip.isSlabType)
        .map((ip: any) => ip.id);

      // Relocate InventoryProduct (locationId -> toLocationId, binId -> null)
      // plus child Slab and GenericProduct records, strictly scoped to clientId + fromLocationId
      await runWithLocationContext(existing.fromLocationId, async () => {
        await stockTransferRepository.relocateInventoryProducts(
          itemIds,
          existing.toLocationId,
          transaction
        );
        await stockTransferRepository.relocateSlabs(
          slabInventoryIds,
          existing.toLocationId,
          transaction
        );
        await stockTransferRepository.relocateGenericProducts(
          genericInventoryIds,
          existing.toLocationId,
          transaction
        );
      });

      await stockTransferRepository.updateStockTransfer(
        id,
        {
          status: STOCK_TRANSFER_STATUS.CONFIRMED,
          confirmedById: actor.accountId,
          confirmedAt: now,
        },
        transaction
      );

      return await stockTransferRepository.findByIdWithDetails(id, transaction);
    }
  );
};

export const cancelStockTransfer = async (
  actor: TransferActorContext,
  id: number,
  cancellationReason?: string | null
) => {
  return await withAuditEvent(
    {
      eventType: AUDIT_EVENTS.STOCK_TRANSFER_CANCEL,
      metadata: { stockTransferId: id, cancellationReason: cancellationReason || null },
    },
    async ({ transaction }) => {
      const existing: any = await stockTransferRepository.findById(id, transaction);
      if (!existing) {
        throw new AppError("Stock transfer request not found", 404);
      }

      if (!canCancelTransfer(existing.status)) {
        throw new AppError(
          `Cannot cancel a transfer in ${existing.status} status`,
          400
        );
      }

      assertLocationScopeAccess(
        actor,
        existing.fromLocationId,
        existing.toLocationId,
        "source_or_destination"
      );

      await stockTransferRepository.updateItemsByTransferId(
        id,
        { status: STOCK_TRANSFER_ITEM_STATUS.CANCELLED },
        transaction
      );

      await stockTransferRepository.updateStockTransfer(
        id,
        {
          status: STOCK_TRANSFER_STATUS.CANCELLED,
          cancelledById: actor.accountId,
          cancelledAt: new Date(),
          cancellationReason: cancellationReason || null,
        },
        transaction
      );

      return await stockTransferRepository.findByIdWithDetails(id, transaction);
    }
  );
};

export const getInventoryProductTransferHistory = async (
  inventoryProductId: number,
  includeAllStatuses: boolean = false
) => {
  if (!inventoryProductId || Number.isNaN(inventoryProductId)) {
    throw new AppError("Valid inventory product ID is required", 400);
  }

  return await stockTransferRepository.findInventoryProductTransferHistory(
    inventoryProductId,
    includeAllStatuses
  );
};
