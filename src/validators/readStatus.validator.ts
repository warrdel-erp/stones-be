import { z } from "zod";
import {
  MAX_READ_STATUS_BATCH_SIZE,
  READ_ENTITY_TYPE_VALUES,
} from "../constants/readStatus";

export const markReadSchema = z.object({
  entityType: z.enum(READ_ENTITY_TYPE_VALUES),
  entityId: z.coerce.number().int().positive("Entity ID must be a positive integer"),
});

export const batchReadStatusSchema = z.object({
  entityType: z.enum(READ_ENTITY_TYPE_VALUES),
  entityIds: z
    .array(z.coerce.number().int().positive())
    .max(
      MAX_READ_STATUS_BATCH_SIZE,
      `At most ${MAX_READ_STATUS_BATCH_SIZE} entity IDs can be queried at once`
    ),
});
