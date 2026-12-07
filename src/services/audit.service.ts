import * as auditRepository from "../repositories/audit.repository";
import { withAuditEvent, AuditEventOptions, AuditEventContext, AuditEventCallback } from "../utils/withAuditEvent";
import { AppError } from "../helper/appError";

export { withAuditEvent, AuditEventOptions, AuditEventContext, AuditEventCallback };

/**
 * Retrieves details of an audit event including all its mutation logs.
 */
export const getEventDetails = async (eventId: number) => {
  const event = await auditRepository.findEventById(eventId);
  if (!event) {
    throw new AppError(`Event with id ${eventId} not found`, 404);
  }
  return event;
};

/**
 * Lists audit events with filters and pagination.
 */
export const listAuditEvents = async (filter: auditRepository.ListEventsFilter = {}) => {
  return await auditRepository.listEvents(filter);
};

/**
 * Retrieves full audit history for a specific entity instance.
 */
export const getEntityAuditHistory = async (entity: string, entityId: string | number) => {
  return await auditRepository.findLogsByEntity(entity, entityId);
};
