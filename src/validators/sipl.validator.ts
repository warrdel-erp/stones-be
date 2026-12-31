import { z } from "zod";
import { RECEIVING_CONDITION, SIPL_FILE_TYPE } from "../constants";

const brokenSlabPieceSchema = z.object({
  receivingLength: z.number({
    required_error: "Piece receiving length is required",
    invalid_type_error: "Piece receiving length must be a number",
  }).positive("Piece receiving length must be greater than 0"),
  receivingWidth: z.number({
    required_error: "Piece receiving width is required",
    invalid_type_error: "Piece receiving width must be a number",
  }).positive("Piece receiving width must be greater than 0"),
  binId: z.number().int().positive().nullable().optional(),
});

const slabReceivingInfoSchema = z.object({
  id: z.number({
    required_error: "Slab id is required",
    invalid_type_error: "Slab id must be a number",
  }).int().positive("Slab id must be a positive integer"),
  condition: z.enum([
    RECEIVING_CONDITION.GOOD,
    RECEIVING_CONDITION.DAMAGED,
    RECEIVING_CONDITION.BROKEN,
    RECEIVING_CONDITION.REQUIRES_INSPECTION,
  ]).optional().default(RECEIVING_CONDITION.GOOD),
  receivingLength: z.number({
    invalid_type_error: "Receiving length must be a number",
  }).positive("Receiving length must be greater than 0").nullable().optional(),
  receivingWidth: z.number({
    invalid_type_error: "Receiving width must be a number",
  }).positive("Receiving width must be greater than 0").nullable().optional(),
  binId: z.number().int().positive().nullable().optional(),
  brokenPieces: z.array(brokenSlabPieceSchema).optional(),
}).superRefine((data, ctx) => {
  if (data.condition === RECEIVING_CONDITION.BROKEN) {
    if (!data.brokenPieces || data.brokenPieces.length < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "At least one descending slab piece is required when slab condition is Broken.",
        path: ["brokenPieces"],
      });
    }
  } else {
    if (!data.receivingLength || data.receivingLength <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Receiving length is required and must be greater than 0.",
        path: ["receivingLength"],
      });
    }
    if (!data.receivingWidth || data.receivingWidth <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Receiving width is required and must be greater than 0.",
        path: ["receivingWidth"],
      });
    }
  }
});

const genericProductReceivingInfoSchema = z.object({
  id: z.number({
    required_error: "Generic product id is required",
    invalid_type_error: "Generic product id must be a number",
  }).int().positive("Generic product id must be a positive integer"),
  condition: z.enum([
    RECEIVING_CONDITION.GOOD,
    RECEIVING_CONDITION.DAMAGED,
    RECEIVING_CONDITION.REQUIRES_INSPECTION,
  ]).optional().default(RECEIVING_CONDITION.GOOD),
  binId: z.number().int().positive().nullable().optional(),
});

export const submitSiplReceivingInfoSchema = z.object({
  slabs: z.array(slabReceivingInfoSchema).optional().default([]),
  genericProducts: z.array(genericProductReceivingInfoSchema).optional().default([]),
});

export type SubmitSiplReceivingInfoInput = z.infer<typeof submitSiplReceivingInfoSchema>;

export const attachSiplFilesSchema = z.object({
  s3FileIds: z
    .array(
      z.number({
        invalid_type_error: "File ID must be a number",
      }).int().positive("File ID must be a positive integer")
    )
    .min(1, "At least one uploaded file is required."),
  fileType: z.enum([
    SIPL_FILE_TYPE.SIPL_DOCUMENT,
    SIPL_FILE_TYPE.PACKAGING_DATA,
    SIPL_FILE_TYPE.VENDOR_BILL,
  ]),
  billId: z.number().int().positive().nullable().optional(),
});

export type AttachSiplFilesInput = z.infer<typeof attachSiplFilesSchema>;
