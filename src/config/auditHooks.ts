import { Sequelize } from "sequelize-typescript";
import { auditContext } from "../utils/auditContext";
import { buildAuditUpdateDiff, sanitizeAuditData } from "../utils/auditDiff";
import { EVENT_ACTION } from "../constants/auditEvents";

const EXCLUDED_MODELS = new Set(["Event", "EventLog", "UserReadStatus"]);
const EXCLUDED_TABLES = new Set(["events", "event_logs", "user_read_status"]);

/**
 * Handles recording an event log entry for an audited Sequelize instance lifecycle event.
 */
async function processAuditHook(
  sequelize: Sequelize,
  action: "CREATE" | "UPDATE" | "DELETE",
  instance: any,
  options: any
) {
  // Step 11: auditContext se current eventId read karta hai
  const eventId = auditContext.getEventId();
  if (!eventId) {
    return; // No active audit event, skip
  }

  // Prevent auditing Event or EventLog models to avoid recursion
  const modelName =
    instance.constructor?.name ||
    instance._modelOptions?.name?.singular ||
    instance.name ||
    "";
  const tableName =
    instance.constructor?.tableName ||
    instance._modelOptions?.tableName ||
    "";

  if (
    EXCLUDED_MODELS.has(modelName) ||
    EXCLUDED_TABLES.has(tableName) ||
    options?.skipAudit
  ) {
    return;
  }

  try {
    const EventLogModel = sequelize.models.EventLog;
    if (!EventLogModel) {
      console.warn("[AuditHooks] EventLog model is not registered on Sequelize instance.");
      return;
    }

    // Determine the entity's primary key value
    const pkAttr =
      instance.constructor?.primaryKeyAttribute ||
      instance.primaryKeyAttribute ||
      "id";
    const entityId =
      instance.get?.(pkAttr) ??
      instance[pkAttr] ??
      instance.get?.("id") ??
      instance.id ??
      "unknown";

    let oldData: any = null;
    let newData: any = null;
    let diff: any = null;

    // Step 12: buildAuditUpdateDiff & sanitizeAuditData (passwords, tokens redact)
    if (action === EVENT_ACTION.CREATE) {
      const rawValues =
        typeof instance.toJSON === "function"
          ? instance.toJSON()
          : instance.dataValues || instance;
      newData = sanitizeAuditData(rawValues);
    } else if (action === EVENT_ACTION.UPDATE) {
      const { oldDiff, newDiff, diffSummary } = buildAuditUpdateDiff(instance);

      // If no fields actually changed, skip creating an empty log
      if (Object.keys(newDiff).length === 0) {
        return;
      }

      oldData = sanitizeAuditData(oldDiff);
      newData = sanitizeAuditData(newDiff);
      diff = sanitizeAuditData(diffSummary);
    } else if (action === EVENT_ACTION.DELETE) {
      const rawValues =
        typeof instance.toJSON === "function"
          ? instance.toJSON()
          : instance.dataValues || instance;
      oldData = sanitizeAuditData(rawValues);
    }

    // Step 13: INSERT INTO event_log (eventId, entity, entityId, oldData, newData)
    // Run inside the active business transaction so commits and rollbacks stay atomic!
    const activeTransaction = options?.transaction || auditContext.getTransaction();

    await EventLogModel.create(
      {
        eventId,
        action,
        entity: modelName || tableName || "UnknownEntity",
        entityId: String(entityId),
        oldData,
        newData,
        diff,
      },
      {
        transaction: activeTransaction,
        skipAudit: true, // Safeguard against self-triggering
      }
    );
  } catch (error) {
    console.error(`[AuditHooks] Error recording audit log for ${modelName} (${action}):`, error);
    // If inside a transaction, rethrowing ensures consistency
    throw error;
  }
}

/**
 * Registers global Sequelize audit hooks.
 */
export const applyAuditHooks = (sequelize: Sequelize) => {
  // Step 10: Triggers afterCreate / afterUpdate / afterDestroy
  sequelize.addHook("afterCreate", async (instance: any, options: any) => {
    await processAuditHook(sequelize, EVENT_ACTION.CREATE, instance, options);
  });

  sequelize.addHook("afterUpdate", async (instance: any, options: any) => {
    await processAuditHook(sequelize, EVENT_ACTION.UPDATE, instance, options);
  });

  sequelize.addHook("afterDestroy", async (instance: any, options: any) => {
    await processAuditHook(sequelize, EVENT_ACTION.DELETE, instance, options);
  });

  // Support bulkCreate if individualHooks wasn't explicitly set but instances exist
  sequelize.addHook("afterBulkCreate", async (instances: any[], options: any) => {
    if (options.individualHooks || !Array.isArray(instances)) {
      return; // Handled individually by afterCreate
    }
    for (const inst of instances) {
      await processAuditHook(sequelize, EVENT_ACTION.CREATE, inst, options);
    }
  });
};
