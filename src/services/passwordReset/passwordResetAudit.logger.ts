import { Transaction } from "sequelize";
import Event from "../../models/event.model";
import * as auditRepository from "../../repositories/audit.repository";
import { sanitizeAuditData } from "../../utils/auditDiff";
import {
  AuditEventContext,
  AuditEventOptions,
  withAuditEvent,
} from "../../utils/withAuditEvent";
import { IPasswordResetAuditLogger } from "./passwordReset.interfaces";

/**
 * Functional Single Responsibility audit logger for the password reset lifecycle.
 * Bridges PasswordResetService with Stone CRM's `events` and `event_logs` tables,
 * ensuring all forensic metadata is persisted while redacting sensitive values.
 */
export const createPasswordResetAuditLogger = (): IPasswordResetAuditLogger => ({
  runAuditedOperation: async <T>(
    options: AuditEventOptions,
    callback: (ctx: AuditEventContext) => Promise<T>
  ): Promise<T> => {
    const sanitizedOptions: AuditEventOptions = {
      ...options,
      metadata: options.metadata ? sanitizeAuditData(options.metadata) : null,
    };

    return withAuditEvent(sanitizedOptions, callback);
  },

  updateEventContext: async (
    eventId: number,
    updates: {
      userId?: number | null;
      clientId?: number | null;
      companyId?: number | null;
      status?: "PENDING" | "SUCCESS" | "FAILED";
      errorMessage?: string | null;
      metadata?: Record<string, any>;
    },
    transaction?: Transaction
  ): Promise<void> => {
    try {
      const existing: any = await (Event as any).findByPk(eventId, {
        transaction,
        skipAudit: true,
      });

      if (!existing) return;

      const patch: Record<string, any> = {};

      if (updates.userId !== undefined) patch.userId = updates.userId;
      if (updates.clientId !== undefined) patch.clientId = updates.clientId;
      if (updates.companyId !== undefined) patch.companyId = updates.companyId;
      if (updates.status !== undefined) {
        patch.status = updates.status;
        if (updates.status === "SUCCESS" || updates.status === "FAILED") {
          patch.completedAt = new Date();
        }
      }
      if (updates.errorMessage !== undefined) {
        patch.errorMessage = updates.errorMessage;
      }
      if (updates.metadata) {
        const merged = {
          ...(existing.metadata && typeof existing.metadata === "object"
            ? existing.metadata
            : {}),
          ...sanitizeAuditData(updates.metadata),
        };
        patch.metadata = merged;
      }

      if (Object.keys(patch).length > 0) {
        await Event.update(patch, {
          where: { id: eventId },
          transaction,
          skipAudit: true,
        } as any);
      }
    } catch (err) {
      console.error(
        `[PasswordResetAuditLogger] Failed to update event ${eventId} context:`,
        err
      );
    }
  },

  recordEventLog: async (data: {
    eventId: number;
    action: "CREATE" | "UPDATE" | "DELETE";
    entity: string;
    entityId: string;
    oldData?: any;
    newData?: any;
    diff?: any;
    transaction?: Transaction;
  }): Promise<void> => {
    try {
      await auditRepository.createEventLog(
        {
          eventId: data.eventId,
          action: data.action,
          entity: data.entity,
          entityId: data.entityId,
          oldData: data.oldData !== undefined ? sanitizeAuditData(data.oldData) : null,
          newData: data.newData !== undefined ? sanitizeAuditData(data.newData) : null,
          diff: data.diff !== undefined ? sanitizeAuditData(data.diff) : null,
        },
        data.transaction
      );
    } catch (err) {
      console.error(
        `[PasswordResetAuditLogger] Failed to write event_log for event ${data.eventId}:`,
        err
      );
    }
  },
});
