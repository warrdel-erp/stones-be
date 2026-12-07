import { Op, Transaction } from "sequelize";
import Event, { EventAttributes } from "../models/event.model";
import EventLog, { EventLogAttributes } from "../models/eventLog.model";
import User from "../models/user.model";
import Client from "../models/client.model";
import { EVENT_STATUS } from "../constants/auditEvents";

export interface ListEventsFilter {
  eventType?: string;
  status?: string;
  userId?: number;
  clientId?: number;
  startDate?: Date;
  endDate?: Date;
  limit?: number;
  offset?: number;
}

/**
 * Creates a new event record in the events table.
 */
export const createEvent = async (
  data: EventAttributes,
  transaction?: Transaction
) => {
  return await (Event as any).create(data, { transaction, skipAudit: true } as any);
};

/**
 * Updates an event's status, completion time, and optional error message.
 */
export const updateEventStatus = async (
  eventId: number,
  status: string,
  errorMessage?: string | null,
  transaction?: Transaction
) => {
  return await Event.update(
    {
      status,
      errorMessage: errorMessage ?? null,
      completedAt: new Date(),
    },
    {
      where: { id: eventId },
      transaction,
      skipAudit: true,
    } as any
  );
};

/**
 * Finds an event by primary key, including related event logs, user, and client.
 */
export const findEventById = async (eventId: number) => {
  return await Event.findByPk(eventId, {
    include: [
      {
        model: EventLog,
        as: "logs",
      },
      {
        model: User,
        as: "user",
        attributes: ["id", "userid", "firstName", "lastName", "role"],
      },
      {
        model: Client,
        as: "client",
        attributes: ["id", "firstName", "lastName", "email"],
      },
    ],
  });
};

/**
 * Lists events matching filter criteria with pagination.
 */
export const listEvents = async (filter: ListEventsFilter = {}) => {
  const where: any = {};

  if (filter.eventType) {
    where.eventType = filter.eventType;
  }
  if (filter.status) {
    where.status = filter.status;
  }
  if (filter.userId) {
    where.userId = filter.userId;
  }
  if (filter.clientId) {
    where.clientId = filter.clientId;
  }
  if (filter.startDate || filter.endDate) {
    where.createdAt = {};
    if (filter.startDate) {
      where.createdAt[Op.gte] = filter.startDate;
    }
    if (filter.endDate) {
      where.createdAt[Op.lte] = filter.endDate;
    }
  }

  const limit = filter.limit ?? 50;
  const offset = filter.offset ?? 0;

  return await Event.findAndCountAll({
    where,
    limit,
    offset,
    order: [["createdAt", "DESC"]],
    include: [
      {
        model: EventLog,
        as: "logs",
      },
    ],
  });
};

/**
 * Creates an event log entry in the event_logs table.
 */
export const createEventLog = async (
  data: EventLogAttributes,
  transaction?: Transaction
) => {
  return await (EventLog as any).create(data, { transaction, skipAudit: true } as any);
};

/**
 * Finds all event log records associated with a specific eventId.
 */
export const findLogsByEventId = async (eventId: number) => {
  return await EventLog.findAll({
    where: { eventId },
    order: [["createdAt", "ASC"]],
  });
};

/**
 * Finds audit history logs for a specific entity type and entityId.
 */
export const findLogsByEntity = async (entity: string, entityId: string | number) => {
  return await EventLog.findAll({
    where: {
      entity,
      entityId: String(entityId),
    },
    include: [
      {
        model: Event,
        as: "event",
      },
    ],
    order: [["createdAt", "DESC"]],
  });
};
