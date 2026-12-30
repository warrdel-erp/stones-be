import { COUNTRIES, CountryItem, DEFAULT_PHONE_COUNTRY_ISO } from "../constants/countries";
import { AppError } from "../helper/appError";

interface DialCodeRule {
  dialCode: string;
  minLength: number;
  maxLength: number;
  defaultCountry: CountryItem;
  countries: CountryItem[];
}

const PREFERRED_ISO_BY_DIAL_CODE: Record<string, string> = {
  "+1": "US",
  "+7": "RU",
  "+44": "GB",
  "+61": "AU",
};

const DIAL_CODE_RULES: DialCodeRule[] = (() => {
  const grouped = new Map<string, CountryItem[]>();
  for (const country of COUNTRIES) {
    const list = grouped.get(country.dialCode) || [];
    list.push(country);
    grouped.set(country.dialCode, list);
  }

  const rules: DialCodeRule[] = [];
  for (const [dialCode, countries] of grouped.entries()) {
    const preferredIso = PREFERRED_ISO_BY_DIAL_CODE[dialCode];
    const defaultCountry =
      (preferredIso ? countries.find((c) => c.iso === preferredIso) : undefined) || countries[0];
    const minLength = Math.min(...countries.map((c) => c.minLength));
    const maxLength = Math.max(...countries.map((c) => c.maxLength));

    rules.push({
      dialCode,
      minLength,
      maxLength,
      defaultCountry,
      countries,
    });
  }

  // Match longest dial codes first (e.g. +971 before +97, +1 last)
  rules.sort((a, b) => b.dialCode.length - a.dialCode.length);
  return rules;
})();

const DEFAULT_COUNTRY: CountryItem =
  COUNTRIES.find((c) => c.iso === DEFAULT_PHONE_COUNTRY_ISO) || COUNTRIES[0];

/**
 * Strips whitespace, hyphens, parentheses, and dots while preserving a single leading '+'.
 */
export const normalizePhoneNumber = (raw: string): string => {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  return hasPlus ? `+${digits}` : digits;
};

export interface PhoneValidationResult {
  valid: boolean;
  normalized?: string;
  dialCode?: string;
  nationalNumber?: string;
  country?: CountryItem;
  error?: string;
}

/**
 * Validates an E.164 phone number (`+<dialCode><nationalNumber>`) using
 * the country dial code rules in COUNTRIES.
 */
export const validatePhoneNumberByCountry = (
  raw: string,
  fieldLabel: string = "Phone number"
): PhoneValidationResult => {
  const normalized = normalizePhoneNumber(raw);
  if (!normalized) {
    return { valid: false, error: `${fieldLabel} is required` };
  }

  if (!normalized.startsWith("+")) {
    return {
      valid: false,
      error: `${fieldLabel} must include a valid country code (e.g. ${DEFAULT_COUNTRY.dialCode}...)`,
    };
  }

  const rule = DIAL_CODE_RULES.find((r) => normalized.startsWith(r.dialCode));
  if (!rule) {
    return {
      valid: false,
      error: `${fieldLabel} has an invalid or unsupported country code`,
    };
  }

  const nationalNumber = normalized.slice(rule.dialCode.length);
  if (!/^\d+$/.test(nationalNumber)) {
    return {
      valid: false,
      error: `${fieldLabel} must contain only digits after the country code`,
    };
  }

  if (nationalNumber.length < rule.minLength || nationalNumber.length > rule.maxLength) {
    const lengthMsg =
      rule.minLength === rule.maxLength
        ? `${rule.minLength} digits`
        : `${rule.minLength} to ${rule.maxLength} digits`;
    return {
      valid: false,
      error: `${fieldLabel} for ${rule.dialCode} must be ${lengthMsg}`,
    };
  }

  return {
    valid: true,
    normalized,
    dialCode: rule.dialCode,
    nationalNumber,
    country: rule.defaultCountry,
  };
};

/**
 * Normalizes a phone number for CSV / bulk uploads: if no leading '+' is present,
 * prepends the default dial code before validating.
 */
export const normalizePhoneWithDefaultCountry = (
  raw: string,
  defaultDialCode: string = DEFAULT_COUNTRY.dialCode
): string => {
  const normalized = normalizePhoneNumber(raw);
  if (!normalized) return "";
  if (normalized.startsWith("+")) return normalized;
  return `${defaultDialCode}${normalized}`;
};

/**
 * Service-layer helper to validate and normalize a phone string to E.164.
 */
export const validateAndNormalizePhone = (
  raw: unknown,
  fieldLabel: string = "Phone number",
  options: { required?: boolean } = {}
): string | null => {
  const { required = false } = options;

  if (raw === undefined || raw === null || String(raw).trim() === "") {
    if (required) {
      throw new AppError(`${fieldLabel} is required`, 400);
    }
    return null;
  }

  const result = validatePhoneNumberByCountry(String(raw), fieldLabel);
  if (!result.valid || !result.normalized) {
    throw new AppError(result.error || `Invalid ${fieldLabel}`, 400);
  }

  return result.normalized;
};
