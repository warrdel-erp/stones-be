import { Op } from "sequelize";
import Event from "../models/event.model";
import EventLog from "../models/eventLog.model";

// ─── 1. Get all events (paginated + filterable) ───────────────────────────────

export interface GetEventsOptions {
  page?: number;
  limit?: number;
  status?: string;
  eventType?: string;
  userId?: number;
  clientId?: number;
  fromDate?: string;
  toDate?: string;
}

export const getAllEvents = async (opts: GetEventsOptions) => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
  const offset = (page - 1) * limit;

  const where: any = {};

  if (opts.status) where.status = opts.status;
  if (opts.eventType) where.eventType = { [Op.like]: `%${opts.eventType}%` };
  if (opts.userId) where.userId = opts.userId;
  if (opts.clientId) where.clientId = opts.clientId;

  if (opts.fromDate || opts.toDate) {
    where.startedAt = {};
    if (opts.fromDate) where.startedAt[Op.gte] = new Date(opts.fromDate);
    if (opts.toDate) where.startedAt[Op.lte] = new Date(opts.toDate);
  }

  const { count, rows } = await (Event as any).findAndCountAll({
    where,
    order: [["startedAt", "DESC"]],
    limit,
    offset,
    skipAudit: true,
  });

  return {
    events: rows,
    total: count,
    page,
    limit,
  };
};

// ─── 2. Get single event by ID ────────────────────────────────────────────────

export const getEventById = async (id: number) => {
  const event = await (Event as any).findOne({
    where: { id },
    skipAudit: true,
  });
  return event ?? null;
};

// ─── 3. Get event logs by eventId ────────────────────────────────────────────

export interface GetEventLogsOptions {
  page?: number;
  limit?: number;
  action?: string;
  entity?: string;
}

export const getEventLogs = async (
  eventId: number,
  opts: GetEventLogsOptions
) => {
  // Verify parent event exists first
  const event = await (Event as any).findOne({
    where: { id: eventId },
    skipAudit: true,
  });
  if (!event) return null;

  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const offset = (page - 1) * limit;

  const where: any = { eventId };
  if (opts.action) where.action = opts.action;
  if (opts.entity) where.entity = { [Op.like]: `%${opts.entity}%` };

  const { count, rows } = await (EventLog as any).findAndCountAll({
    where,
    order: [["createdAt", "ASC"]],
    limit,
    offset,
    skipAudit: true,
  });

  return {
    event,
    logs: rows,
    total: count,
    page,
    limit,
  };
};
