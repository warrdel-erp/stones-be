import { z } from "zod";
import { requiredPhoneSchema } from "./phone.validator";

export const vendorContactSchema = z.object({
  phone: requiredPhoneSchema("Phone"),
  email: z.string().email("Invalid email format"),
  isPrimary: z.boolean().default(false),
  vendorId: z.number({ required_error: "Vendor ID is required" }),
});

export const updateVendorContactSchema = vendorContactSchema.partial().omit({ vendorId: true });

export type VendorContactInput = z.infer<typeof vendorContactSchema>;
export type UpdateVendorContactInput = z.infer<typeof updateVendorContactSchema>;
