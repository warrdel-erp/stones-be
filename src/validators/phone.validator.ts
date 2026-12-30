import { z } from "zod";
import {
  normalizePhoneWithDefaultCountry,
  validatePhoneNumberByCountry,
} from "../utils/phone.util";

export const requiredPhoneSchema = (fieldLabel: string = "Phone number") =>
  z.preprocess(
    (val) => (typeof val === "number" ? String(val) : typeof val === "string" ? val.trim() : val),
    z
      .string({
        required_error: `${fieldLabel} is required`,
        invalid_type_error: `${fieldLabel} must be a string`,
      })
      .min(1, `${fieldLabel} is required`)
      .superRefine((val, ctx) => {
        const result = validatePhoneNumberByCountry(val, fieldLabel);
        if (!result.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: result.error || `Invalid ${fieldLabel}`,
          });
        }
      })
      .transform((val) => validatePhoneNumberByCountry(val, fieldLabel).normalized || val)
  );

export const optionalPhoneSchema = (fieldLabel: string = "Phone number") =>
  z.preprocess(
    (val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      const str = typeof val === "number" ? String(val) : typeof val === "string" ? val.trim() : val;
      return str === "" ? null : str;
    },
    z
      .string({
        invalid_type_error: `${fieldLabel} must be a string`,
      })
      .superRefine((val, ctx) => {
        const result = validatePhoneNumberByCountry(val, fieldLabel);
        if (!result.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: result.error || `Invalid ${fieldLabel}`,
          });
        }
      })
      .transform((val) => validatePhoneNumberByCountry(val, fieldLabel).normalized || val)
      .nullable()
      .optional()
  );

/**
 * Bulk-upload phone schema: if the spreadsheet omits the leading '+', prepends the default dial code
 * before validating by country code.
 */
export const bulkPhoneSchema = (
  fieldLabel: string = "Phone number",
  options: { required?: boolean } = {}
) => {
  const { required = false } = options;

  if (required) {
    return z.preprocess(
      (val) => {
        if (val === undefined || val === null) return "";
        return normalizePhoneWithDefaultCountry(String(val));
      },
      requiredPhoneSchema(fieldLabel)
    );
  }

  return z.preprocess(
    (val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      const str = String(val).trim();
      if (!str) return null;
      return normalizePhoneWithDefaultCountry(str);
    },
    optionalPhoneSchema(fieldLabel)
  );
};
