import { Response } from "express";
import { AuthRequest } from "../middleware/authMiddleware";
import catchAsync from "../helper/asyncCatch";
import { SuccessResponse } from "../helper/response";
import { AppError } from "../helper/appError";
import * as EventService from "../services/event.service";

// ─── GET /api/events ──────────────────────────────────────────────────────────
// Query params: page, limit, status, eventType, userId, clientId, fromDate, toDate

export const getAllEvents = catchAsync(
  async (req: AuthRequest, res: Response) => {
    const {
      page,
      limit,
      status,
      eventType,
      userId,
      clientId,
      fromDate,
      toDate,
    } = req.query as Record<string, string>;

    const result = await EventService.getAllEvents({
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
      status,
      eventType,
      userId: userId ? parseInt(userId, 10) : undefined,
      clientId: clientId ? parseInt(clientId, 10) : undefined,
      fromDate,
      toDate,
    });

    SuccessResponse(res, 200, "Events fetched successfully", result.events, {
      page: result.page,
      limit: result.limit,
      total: result.total,
    });
  }
);

// ─── GET /api/events/:id ──────────────────────────────────────────────────────

export const getEventById = catchAsync(
  async (req: AuthRequest, res: Response) => {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) throw new AppError("Invalid event id", 400);

    const event = await EventService.getEventById(id);
    if (!event) throw new AppError("Event not found", 404);

    SuccessResponse(res, 200, "Event fetched successfully", event);
  }
);

// ─── GET /api/events/:id/logs ─────────────────────────────────────────────────
// Query params: page, limit, action, entity

export const getEventLogs = catchAsync(
  async (req: AuthRequest, res: Response) => {
    const eventId = parseInt(req.params.id, 10);
    if (isNaN(eventId)) throw new AppError("Invalid event id", 400);

    const { page, limit, action, entity } = req.query as Record<string, string>;

    const result = await EventService.getEventLogs(eventId, {
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
      action,
      entity,
    });

    if (!result) throw new AppError("Event not found", 404);

    SuccessResponse(
      res,
      200,
      "Event logs fetched successfully",
      { event: result.event, logs: result.logs },
      { page: result.page, limit: result.limit, total: result.total }
    );
  }
);
