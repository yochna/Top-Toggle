import { z } from "zod";
import { phoneSchema, uuidSchema } from "./common";

const pin = z.string().trim().regex(/^[1-9][0-9]{5}$/, "Enter a 6-digit pincode");

export const proProfileSchema = z
  .object({
    fullName: z.string().trim().min(2, "Enter your full name").max(120),
    phone: phoneSchema,
    bio: z.string().trim().max(600, "Keep it under 600 characters").optional().default(""),
    experienceYears: z.coerce.number().int().min(0).max(60),
    skills: z.array(uuidSchema).min(1, "Choose at least one skill"),
    baseArea: z.string().trim().max(120).optional().default(""),
    basePincode: pin,
    baseLat: z.coerce.number().min(-90).max(90).nullable(),
    baseLng: z.coerce.number().min(-180).max(180).nullable(),
    radiusKm: z.coerce.number().min(1, "At least 1 km").max(100),
    servicePincodes: z
      .string()
      .optional()
      .default("")
      .transform((s, ctx) => {
        const list = Array.from(new Set(s.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean)));
        const bad = list.find((x) => !/^[1-9][0-9]{5}$/.test(x));
        if (bad) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${bad} is not a 6-digit pincode` });
          return z.NEVER;
        }
        if (list.length > 50) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "List up to 50 pincodes" });
          return z.NEVER;
        }
        return list;
      }),
    bankUpiId: z.string().trim().max(120, "UPI ID is too long").optional().default(""),
    bankAccountHolder: z.string().trim().max(120, "Name is too long").optional().default(""),
    bankAccountNumber: z.string().trim().regex(/^[0-9]{9,18}$/, "Enter a valid account number").optional().default(""),
    bankIfsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Enter a valid IFSC").optional().default(""),
  })
  .refine((v) => (v.baseLat === null) === (v.baseLng === null), { message: "Location is incomplete", path: ["baseLat"] })
  .refine(
    (v) => !!v.bankUpiId || (!!v.bankAccountHolder && !!v.bankAccountNumber && !!v.bankIfsc),
    { message: "Add a UPI ID, or your account holder name, account number and IFSC", path: ["bankUpiId"] },
  );

export type ProProfileInput = z.input<typeof proProfileSchema>;

export const leaveSchema = z
  .object({
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a start date"),
    endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick an end date"),
    reason: z.string().trim().max(200).optional().default(""),
  })
  .refine((v) => v.endsOn >= v.startsOn, { message: "End date is before the start date", path: ["endsOn"] });
