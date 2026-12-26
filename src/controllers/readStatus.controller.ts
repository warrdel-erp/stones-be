import { Response } from "express";
import catchAsync from "../helper/asyncCatch";
import { SuccessResponse } from "../helper/response";
import { AppError } from "../helper/appError";
import { AuthRequest } from "../middleware/authMiddleware";
import * as readStatusService from "../services/readStatus.service";
import { ReadEntityType } from "../constants/readStatus";

export const markRecordAsReadController = catchAsync(
  async (req: AuthRequest, res: Response) => {
    const accountId = req.user?.accountId;
    if (!accountId) {
      throw new AppError("User account context not found", 401);
    }

    const { entityType, entityId } = req.body as {
      entityType: ReadEntityType;
      entityId: number;
    };

    const result = await readStatusService.markRecordAsRead(
      Number(accountId),
      entityType,
      Number(entityId)
    );

    return SuccessResponse(res, 200, "Record marked as read", result);
  }
);

export const getBatchReadStatusController = catchAsync(
  async (req: AuthRequest, res: Response) => {
    const accountId = req.user?.accountId;
    if (!accountId) {
      throw new AppError("User account context not found", 401);
    }

    const { entityType, entityIds } = req.body as {
      entityType: ReadEntityType;
      entityIds: number[];
    };

    const result = await readStatusService.getReadStatusMap(
      Number(accountId),
      entityType,
      (entityIds || []).map(Number)
    );

    return SuccessResponse(res, 200, "Read statuses fetched successfully", result);
  }
);

export const getTabUnreadSummaryController = catchAsync(
  async (req: AuthRequest, res: Response) => {
    const accountId = req.user?.accountId;
    if (!accountId) {
      throw new AppError("User account context not found", 401);
    }

    const { entityType } = req.params;
    const scope = typeof req.query?.scope === "string" ? req.query.scope : undefined;

    const result = await readStatusService.getTabUnreadSummary(
      Number(accountId),
      entityType,
      scope
    );

    return SuccessResponse(res, 200, "Tab unread summary fetched successfully", result);
  }
);
