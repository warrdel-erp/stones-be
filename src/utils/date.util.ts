import { AppError } from "../helper/appError";

/**
 * Returns today's date in YYYY-MM-DD format (server local date).
 */
export const getTodayDateString = (): string => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

/**
 * Normalizes a Date or ISO/YYYY-MM-DD date string to YYYY-MM-DD.
 * Returns null if empty or unparseable.
 */
export const normalizeDateString = (value: string | Date | null | undefined): string | null => {
  if (!value) return null;

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  const str = String(value).trim();
  if (!str) return null;

  const isoPrefix = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoPrefix) {
    return isoPrefix[1];
  }

  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

/**
 * Returns true if the provided date is strictly earlier than today (YYYY-MM-DD).
 */
export const isDateInPast = (value: string | Date | null | undefined): boolean => {
  const normalized = normalizeDateString(value);
  if (!normalized) return false;
  return normalized < getTodayDateString();
};

/**
 * Throws a 400 AppError if the provided date is earlier than today.
 */
export const assertNotPastDate = (
  value: string | Date | null | undefined,
  fieldLabel: string
): void => {
  if (isDateInPast(value)) {
    throw new AppError(`${fieldLabel} cannot be older than today.`, 400);
  }
};
