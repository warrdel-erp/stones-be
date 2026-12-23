import { z } from "zod";
import { STOCK_TRANSFER_STATUS } from "../constants/tableTypes";

export const createStockTransferSchema = z
  .object({
    fromLocationId: z.coerce.number().int().positive("Source location is required"),
    toLocationId: z.coerce.number().int().positive("Destination location is required"),
    transferDate: z.string().min(1, "Transfer date is required"),
    expectedArrivalDate: z.string().optional().nullable(),
    reason: z.string().trim().min(1, "Reason is required").max(100, "Reason is too long"),
    remarks: z.string().trim().max(2000, "Remarks cannot exceed 2000 characters").optional().nullable(),
    status: z
      .enum([STOCK_TRANSFER_STATUS.DRAFT, STOCK_TRANSFER_STATUS.PENDING])
      .optional()
      .default(STOCK_TRANSFER_STATUS.DRAFT),
    inventoryProductIds: z
      .array(z.coerce.number().int().positive())
      .min(1, "At least one inventory item must be selected"),
  })
  .refine((data) => data.fromLocationId !== data.toLocationId, {
    message: "Source and destination locations must be different",
    path: ["toLocationId"],
  });

export const updateStockTransferSchema = z
  .object({
    fromLocationId: z.coerce.number().int().positive("Source location is required").optional(),
    toLocationId: z.coerce.number().int().positive("Destination location is required").optional(),
    transferDate: z.string().min(1, "Transfer date is required").optional(),
    expectedArrivalDate: z.string().optional().nullable(),
    reason: z.string().trim().min(1, "Reason is required").max(100, "Reason is too long").optional(),
    remarks: z.string().trim().max(2000, "Remarks cannot exceed 2000 characters").optional().nullable(),
    inventoryProductIds: z
      .array(z.coerce.number().int().positive())
      .min(1, "At least one inventory item must be selected")
      .optional(),
  })
  .refine(
    (data) => {
      if (data.fromLocationId && data.toLocationId) {
        return data.fromLocationId !== data.toLocationId;
      }
      return true;
    },
    {
      message: "Source and destination locations must be different",
      path: ["toLocationId"],
    }
  );

export const cancelStockTransferSchema = z.object({
  cancellationReason: z
    .string()
    .trim()
    .max(1000, "Cancellation reason cannot exceed 1000 characters")
    .optional()
    .nullable(),
});
