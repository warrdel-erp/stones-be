const SENSITIVE_KEY_REGEX =
  /^(password|oldpassword|newpassword|confirmpassword|passwd|pwd|token|resettoken|tokenhash|accesstoken|refreshtoken|authtoken|secret|secretkey|apikey|privatekey|cvv|creditcard|cardnumber|ssn|authorization)$/i;

/**
 * Recursively sanitizes data to redact passwords, tokens, secrets, and sensitive credentials.
 */
export const sanitizeAuditData = (data: any, visited = new WeakSet()): any => {
  if (data === null || data === undefined) {
    return data;
  }

  // Handle primitives
  if (typeof data !== "object") {
    return data;
  }

  // Handle Dates
  if (data instanceof Date) {
    return data.toISOString();
  }

  // Prevent infinite loops on circular references
  if (visited.has(data)) {
    return "[Circular]";
  }
  visited.add(data);

  // Handle Arrays
  if (Array.isArray(data)) {
    return data.map((item) => sanitizeAuditData(item, visited));
  }

  // Handle Buffer
  if (Buffer.isBuffer(data)) {
    return "[Buffer]";
  }

  // Handle Decimal or objects with toString that are value types
  if (typeof data.toDecimal === "function" || (data.constructor && data.constructor.name === "Decimal")) {
    return data.toString();
  }

  // Handle Sequelize Instances or custom objects with toJSON
  const rawObj = typeof data.toJSON === "function" && !(data instanceof Date)
    ? data.toJSON()
    : data;

  if (typeof rawObj !== "object" || rawObj === null) {
    return rawObj;
  }

  const sanitized: Record<string, any> = {};

  for (const [key, value] of Object.entries(rawObj)) {
    if (SENSITIVE_KEY_REGEX.test(key)) {
      sanitized[key] = "[REDACTED]";
    } else {
      sanitized[key] = sanitizeAuditData(value, visited);
    }
  }

  return sanitized;
};

export interface AuditDiffResult {
  oldDiff: Record<string, any>;
  newDiff: Record<string, any>;
  diffSummary: Record<string, { from: any; to: any }>;
}

/**
 * Builds the diff between previous state and current state for a Sequelize update hook.
 */
export const buildAuditUpdateDiff = (instance: any): AuditDiffResult => {
  const oldDiff: Record<string, any> = {};
  const newDiff: Record<string, any> = {};
  const diffSummary: Record<string, { from: any; to: any }> = {};

  if (!instance) {
    return { oldDiff, newDiff, diffSummary };
  }

  const changedFields =
    typeof instance.changed === "function" ? instance.changed() : null;

  if (Array.isArray(changedFields) && changedFields.length > 0) {
    for (const field of changedFields) {
      // Skip pure updatedAt changes if desired, or include them
      const prevVal =
        typeof instance.previous === "function"
          ? instance.previous(field)
          : instance._previousDataValues?.[field];

      const newVal =
        typeof instance.get === "function"
          ? instance.get(field)
          : instance.dataValues?.[field];

      oldDiff[field] = prevVal;
      newDiff[field] = newVal;
      diffSummary[field] = { from: prevVal, to: newVal };
    }
  } else if (instance._previousDataValues && instance.dataValues) {
    // Fallback comparison across keys
    const allKeys = new Set([
      ...Object.keys(instance._previousDataValues || {}),
      ...Object.keys(instance.dataValues || {}),
    ]);

    for (const key of allKeys) {
      const prevVal = instance._previousDataValues[key];
      const newVal = instance.dataValues[key];

      if (prevVal !== newVal) {
        oldDiff[key] = prevVal;
        newDiff[key] = newVal;
        diffSummary[key] = { from: prevVal, to: newVal };
      }
    }
  }

  return { oldDiff, newDiff, diffSummary };
};
