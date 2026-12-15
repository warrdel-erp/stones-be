import { Request, Response } from "express";
import catchAsync from "../helper/asyncCatch";
import { AppError } from "../helper/appError";
import { SuccessResponse } from "../helper/response";
import {
  getLogs,
  getLogById,
  clearLogs,
  getAvailableLogDates,
} from "../services/requestLogger.service";

/**
 * Controller to fetch available log file dates
 */
export const getLogDatesApi = catchAsync(async (_req: Request, res: Response) => {
  const dates = await getAvailableLogDates();
  return SuccessResponse(res, 200, "Available log dates fetched successfully", { dates });
});

/**
 * Controller to fetch paginated JSON logs for React UI / API
 */
export const getLogsApi = catchAsync(async (req: Request, res: Response) => {
  const {
    date,
    method,
    status,
    userId,
    clientId,
    accountId,
    email,
    endpoint,
    path: pathParam,
    url,
    minDuration,
    maxDuration,
    ip,
    isAuth,
    page,
    limit,
  } = req.query;

  const result = await getLogs({
    date: date ? String(date) : undefined,
    method: method ? String(method) : undefined,
    status: status ? String(status) : undefined,
    userId: userId ? String(userId) : undefined,
    clientId: clientId ? String(clientId) : undefined,
    accountId: accountId ? String(accountId) : undefined,
    email: email ? String(email) : undefined,
    endpoint: endpoint
      ? String(endpoint)
      : pathParam
      ? String(pathParam)
      : url
      ? String(url)
      : undefined,
    minDuration: minDuration !== undefined ? String(minDuration) : undefined,
    maxDuration: maxDuration !== undefined ? String(maxDuration) : undefined,
    ip: ip ? String(ip) : undefined,
    isAuth: isAuth !== undefined ? String(isAuth) : undefined,
    page: page !== undefined ? String(page) : undefined,
    limit: limit !== undefined ? String(limit) : undefined,
  });

  return SuccessResponse(
    res,
    200,
    "Request logs fetched successfully",
    {
      source: result.source,
      date: result.date,
      stats: result.stats,
      logs: result.logs,
    },
    {
      page: result.page,
      limit: result.limit,
      total: result.totalRecords,
    }
  );
});

/**
 * Controller to fetch single log detail by ID
 */
export const getLogByIdApi = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;
  const date = req.query.date ? String(req.query.date) : "live";

  const log = await getLogById(id, date);
  if (!log) {
    throw new AppError("Log entry not found", 404);
  }

  return SuccessResponse(res, 200, "Log entry fetched successfully", log);
});

/**
 * Controller to clear in-memory logs
 */
export const clearLogsApi = catchAsync(async (_req: Request, res: Response) => {
  const result = clearLogs();
  return SuccessResponse(res, 200, "In-memory logs cleared", result);
});
