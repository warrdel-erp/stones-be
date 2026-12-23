import { Response } from "express";
import catchAsync from "../helper/asyncCatch";
import { SuccessResponse } from "../helper/response";
import { AuthRequest } from "../middleware/authMiddleware";
import * as stockTransferService from "../services/stockTransfer.service";
import { AppError } from "../helper/appError";

const buildActorContext = (req: AuthRequest): stockTransferService.TransferActorContext => {
  const accountId = req.user?.accountId;
  const clientId = req.user?.clientId;
  if (!accountId || !clientId) {
    throw new AppError("Authenticated account context is required", 401);
  }
  return {
    accountId,
    clientId,
    defaultLocationId: req.user?.defaultLocationId,
    locationScope: req.user?.locationScope || "location",
  };
};

export const listStockTransfers = catchAsync(async (req: AuthRequest, res: Response) => {
  const actor = buildActorContext(req);
  const { page, limit, status, direction, locationId, search, fromDate, toDate } = req.query;

  const result = await stockTransferService.listStockTransfers(actor, {
    page: page ? Number(page) : undefined,
    limit: limit ? Number(limit) : undefined,
    status: status ? String(status) : undefined,
    direction: direction ? (String(direction) as any) : undefined,
    locationId: locationId ? Number(locationId) : undefined,
    search: search ? String(search) : undefined,
    fromDate: fromDate ? String(fromDate) : undefined,
    toDate: toDate ? String(toDate) : undefined,
  });

  return SuccessResponse(
    res,
    200,
    "Stock transfers fetched successfully",
    result.data,
    result.paginationData
  );
});

export const getStockTransferById = catchAsync(async (req: AuthRequest, res: Response) => {
  const actor = buildActorContext(req);
  const id = Number(req.params.id);
  if (!id || Number.isNaN(id)) {
    throw new AppError("Invalid transfer ID", 400);
  }

  const transfer = await stockTransferService.getStockTransferById(actor, id);
  return SuccessResponse(res, 200, "Stock transfer fetched successfully", transfer);
});

export const createStockTransfer = catchAsync(async (req: AuthRequest, res: Response) => {
  const actor = buildActorContext(req);
  const transfer = await stockTransferService.createStockTransfer(actor, req.body);
  return SuccessResponse(res, 201, "Stock transfer created successfully", transfer);
});

export const updateStockTransfer = catchAsync(async (req: AuthRequest, res: Response) => {
  const actor = buildActorContext(req);
  const id = Number(req.params.id);
  if (!id || Number.isNaN(id)) {
    throw new AppError("Invalid transfer ID", 400);
  }

  const transfer = await stockTransferService.updateStockTransfer(actor, id, req.body);
  return SuccessResponse(res, 200, "Stock transfer updated successfully", transfer);
});

export const submitStockTransfer = catchAsync(async (req: AuthRequest, res: Response) => {
  const actor = buildActorContext(req);
  const id = Number(req.params.id);
  if (!id || Number.isNaN(id)) {
    throw new AppError("Invalid transfer ID", 400);
  }

  const transfer = await stockTransferService.submitStockTransfer(actor, id);
  return SuccessResponse(res, 200, "Stock transfer submitted successfully", transfer);
});

export const confirmStockTransfer = catchAsync(async (req: AuthRequest, res: Response) => {
  const actor = buildActorContext(req);
  const id = Number(req.params.id);
  if (!id || Number.isNaN(id)) {
    throw new AppError("Invalid transfer ID", 400);
  }

  const transfer = await stockTransferService.confirmStockTransfer(actor, id);
  return SuccessResponse(
    res,
    200,
    "Stock transfer confirmed and inventory relocated successfully",
    transfer
  );
});

export const cancelStockTransfer = catchAsync(async (req: AuthRequest, res: Response) => {
  const actor = buildActorContext(req);
  const id = Number(req.params.id);
  if (!id || Number.isNaN(id)) {
    throw new AppError("Invalid transfer ID", 400);
  }

  const transfer = await stockTransferService.cancelStockTransfer(
    actor,
    id,
    req.body?.cancellationReason
  );
  return SuccessResponse(res, 200, "Stock transfer cancelled successfully", transfer);
});

export const getInventoryProductTransferHistory = catchAsync(
  async (req: AuthRequest, res: Response) => {
    const inventoryProductId = Number(req.params.inventoryProductId);
    const includeAll = req.query.includeAll === "true";

    const history = await stockTransferService.getInventoryProductTransferHistory(
      inventoryProductId,
      includeAll
    );
    return SuccessResponse(
      res,
      200,
      "Inventory product transfer history fetched successfully",
      history
    );
  }
);
