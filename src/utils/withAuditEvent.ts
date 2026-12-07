import { Transaction } from "sequelize";
import { sequelize } from "../config/database";
import Event from "../models/event.model";
import { auditContext } from "./auditContext";
import { requestContext } from "./requestContext";
import { EVENT_STATUS } from "../constants/auditEvents";

export interface AuditEventOptions {
  eventType: string;
  userId?: number | null;
  clientId?: number | null;
  companyId?: number | null;
  metadata?: any;
}

export interface AuditEventContext {
  transaction: Transaction;
  eventId: number;
}

export type AuditEventCallback<T> = (ctx: AuditEventContext) => Promise<T>;

/**
 * Wraps a service operation in an audited database transaction according to the event log architecture:
 * 1. Inserts a PENDING event into the `events` table.
 * 2. Stores the eventId in AsyncLocalStorage (auditContext).
 * 3. Begins a database transaction.
 * 4. Executes the business callback ({ transaction, eventId }).
 * 5. Commits the transaction and updates event status to SUCCESS.
 * 6. On failure, rolls back the transaction and marks event as FAILED with errorMessage.
 */
export async function withAuditEvent<T>(
  eventTypeOrOptions: string | AuditEventOptions,
  callback: AuditEventCallback<T>
): Promise<T> {
  const reqStore = requestContext.getStore();

  const options: AuditEventOptions =
    typeof eventTypeOrOptions === "string"
      ? { eventType: eventTypeOrOptions }
      : eventTypeOrOptions;

  const eventType = options.eventType;
  const userId = options.userId !== undefined ? options.userId : (reqStore?.userId ?? reqStore?.accountId ?? null);
  const clientId = options.clientId !== undefined ? options.clientId : (reqStore?.clientId ?? reqStore?.companyId ?? null);
  const companyId = options.companyId !== undefined ? options.companyId : (reqStore?.companyId ?? reqStore?.clientId ?? null);
  const metadata = options.metadata || null;

  // Step 5: INSERT INTO event (status: 'PENDING', eventType, userId, ...)
  // Must execute outside the business transaction so the event record persists even if the callback fails.
  const event: any = await (Event as any).create({
    eventType,
    status: EVENT_STATUS.PENDING,
    userId,
    clientId,
    companyId,
    metadata,
    startedAt: new Date(),
  }, { skipAudit: true } as any);

  const eventId: number = event.id;

  try {
    // Step 6: AsyncLocalStorage me eventId store karta hai
    const result = await auditContext.run(
      {
        eventId,
        eventType,
        userId: userId ?? undefined,
        clientId: clientId ?? undefined,
        companyId: companyId ?? undefined,
        metadata,
      },
      async () => {
        // Step 7: BEGIN Transaction
        return await sequelize.transaction(async (transaction: Transaction) => {
          auditContext.setTransaction(transaction);

          // Step 8: Callback run karta hai ({ transaction })
          const res = await callback({ transaction, eventId });

          // Step 14 & 15: Operation successfully finished -> COMMIT Transaction
          return res;
        });
      }
    );

    // Step 16: UPDATE event SET status = 'SUCCESS', completedAt = NOW()
    await Event.update(
      {
        status: EVENT_STATUS.SUCCESS,
        completedAt: new Date(),
      },
      {
        where: { id: eventId },
        skipAudit: true,
      } as any
    );

    // Step 17: Response return hota hai
    return result;
  } catch (error: any) {
    // Step 15 (Rollback): Transaction was rolled back by sequelize.transaction
    // Update event SET status = 'FAILED', errorMessage = error.message, completedAt = NOW()
    try {
      await Event.update(
        {
          status: EVENT_STATUS.FAILED,
          errorMessage: error?.message || String(error),
          completedAt: new Date(),
        },
        {
          where: { id: eventId },
          skipAudit: true,
        } as any
      );
    } catch (updateErr) {
      console.error(`[withAuditEvent] Failed to update event ${eventId} status to FAILED:`, updateErr);
    }

    // Rethrow to caller
    throw error;
  }
}
