import { z } from "zod";
import { emailSchema, optionalEmailSchema, optionalPhoneSchema } from "./common";

export const createSocietySchema = z.object({
  name: z.string().trim().min(2, "Enter the society name").max(120),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,8}$/, "2–8 letters or digits, e.g. GVR"),
  city: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  pincode: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^[1-9]\d{5}$/.test(v), "Enter a 6-digit PIN code"),
  addressLine: z.string().trim().max(200).optional(),
  contactEmail: optionalEmailSchema,
  contactPhone: optionalPhoneSchema,
  plan: z.enum(["starter", "growth", "enterprise"]).default("starter"),
  adminEmail: optionalEmailSchema,
  adminName: z.string().trim().max(120).optional(),
});
export type CreateSocietyInput = z.input<typeof createSocietySchema>;

export const inviteAdminSchema = z.object({
  email: emailSchema,
  fullName: z.string().trim().max(120).optional(),
});

export const societyStatusSchema = z.object({
  status: z.enum(["onboarding", "active", "suspended", "deactivated"]),
  reason: z.string().trim().max(300).optional(),
});
