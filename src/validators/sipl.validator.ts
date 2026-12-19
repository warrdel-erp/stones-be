import { z } from "zod";

const slabReceivingInfoSchema = z.object({
  id: z.number({
    required_error: "Slab id is required",
    invalid_type_error: "Slab id must be a number",
  }).int().positive("Slab id must be a positive integer"),
  receivingLength: z.number({
    required_error: "Receiving length is required",
    invalid_type_error: "Receiving length must be a number",
  }).positive("Receiving length must be greater than 0"),
  receivingWidth: z.number({
    required_error: "Receiving width is required",
    invalid_type_error: "Receiving width must be a number",
  }).positive("Receiving width must be greater than 0"),
  binId: z.number().int().positive().nullable().optional(),
});

const genericProductReceivingInfoSchema = z.object({
  id: z.number({
    required_error: "Generic product id is required",
    invalid_type_error: "Generic product id must be a number",
  }).int().positive("Generic product id must be a positive integer"),
  binId: z.number().int().positive().nullable().optional(),
});

export const submitSiplReceivingInfoSchema = z.object({
  slabs: z.array(slabReceivingInfoSchema).optional().default([]),
  genericProducts: z.array(genericProductReceivingInfoSchema).optional().default([]),
});

export type SubmitSiplReceivingInfoInput = z.infer<typeof submitSiplReceivingInfoSchema>;
