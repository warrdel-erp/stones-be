import { z } from "zod";
import { DELIVERY_TYPES } from "../constants/tableTypes";
import { isDateInPast } from "../utils/date.util";

export const convertGuestSelectionToSalesOrderSchema = z.object({
  customerId: z.coerce.number({ required_error: "Customer is required" }).int().positive("Customer is required"),
  shippingAddressId: z.coerce.number({ required_error: "Delivery Location is required" }).int().positive("Delivery Location is required"),
  soLocationId: z.coerce.number().int().positive().optional().nullable(),
  deliveryType: z
    .enum(Object.values(DELIVERY_TYPES) as [string, ...string[]])
    .default(DELIVERY_TYPES.DELIVERY),
  soDate: z.string().optional(),
  customerPo: z.string().optional().nullable(),
  customerPoDate: z.string().optional().nullable(),
  expDeliveryDate: z
    .string()
    .optional()
    .nullable()
    .refine((val) => !val || !isDateInPast(val), {
      message: "Expected Delivery Date cannot be older than today.",
    }),
  paymentTermId: z.coerce.number().int().positive().optional().nullable(),
  deliveryNotes: z.string().optional().nullable(),
  internalNotes: z.string().optional().nullable(),
  products: z
    .array(
      z.object({
        inventoryProductId: z.coerce.number().int().positive(),
        unitPrice: z.coerce.number().positive("Unit price must be greater than 0"),
      })
    )
    .optional()
    .default([]),
  requirements: z
    .array(
      z.object({
        productId: z.coerce.number().int().positive(),
        requiredCount: z.coerce.number().int().positive("Quantity must be at least 1"),
        unitPrice: z.coerce.number().positive("Unit price must be greater than 0"),
      })
    )
    .optional()
    .default([]),
});

export const convertGuestSelectionToQuotationSchema = z.object({
  customerId: z.coerce.number({ required_error: "Customer is required" }).int().positive("Customer is required"),
  opportunityName: z.string().trim().min(1, "Opportunity name cannot be empty").optional(),
  validityDays: z.coerce.number().int().positive("Validity days must be positive").optional().nullable(),
  notes: z.string().optional().nullable(),
  products: z
    .array(
      z.object({
        inventoryProductId: z.coerce.number().int().positive(),
        unitPrice: z.coerce.number().min(0, "Unit price cannot be negative"),
      })
    )
    .optional()
    .default([]),
  requirements: z
    .array(
      z.object({
        productId: z.coerce.number().int().positive(),
        requiredCount: z.coerce.number().int().positive("Quantity must be at least 1"),
        unitPrice: z.coerce.number().min(0, "Unit price cannot be negative"),
      })
    )
    .optional()
    .default([]),
});

export type ConvertGuestSelectionToSalesOrderInput = z.infer<
  typeof convertGuestSelectionToSalesOrderSchema
>;
export type ConvertGuestSelectionToQuotationInput = z.infer<
  typeof convertGuestSelectionToQuotationSchema
>;
