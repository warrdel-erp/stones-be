import { AsyncLocalStorage } from "node:async_hooks";
import { Transaction } from "sequelize";

export interface AuditContextStore {
  eventId: number;
  eventType?: string;
  userId?: number;
  clientId?: number;
  companyId?: number;
  transaction?: Transaction;
  metadata?: any;
}

export const auditContextStorage = new AsyncLocalStorage<AuditContextStore>();

export const auditContext = {
  /**
   * Run a callback within an audit context.
   */
  run: <T>(store: AuditContextStore, callback: () => T): T => {
    return auditContextStorage.run(store, callback);
  },

  /**
   * Get the current store from AsyncLocalStorage.
   */
  getStore: (): AuditContextStore | undefined => {
    return auditContextStorage.getStore();
  },

  /**
   * Get the active eventId.
   */
  getEventId: (): number | undefined => {
    return auditContextStorage.getStore()?.eventId;
  },

  /**
   * Get the current eventType.
   */
  getEventType: (): string | undefined => {
    return auditContextStorage.getStore()?.eventType;
  },

  /**
   * Get the current active transaction, if any.
   */
  getTransaction: (): Transaction | undefined => {
    return auditContextStorage.getStore()?.transaction;
  },

  /**
   * Associate an active transaction with the current audit store.
   */
  setTransaction: (transaction: Transaction): void => {
    const store = auditContextStorage.getStore();
    if (store) {
      store.transaction = transaction;
    }
  },
};

export { withAuditEvent, AuditEventContext, AuditEventOptions, AuditEventCallback } from "./withAuditEvent";
