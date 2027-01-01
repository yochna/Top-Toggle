import { z } from "zod";
import { optionalEmailSchema, optionalPhoneSchema } from "./common.ts";

const time = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Use HH:MM");
export const SLOT_OPTIONS = [30, 60, 90, 120, 180, 240] as const;

export const settingsSchema = z
  .object({
    businessName: z.string().trim().min(2, "Enter a name").max(80),
    supportPhone: optionalPhoneSchema,
    supportEmail: optionalEmailSchema,
    businessUpiId: z.string().trim().max(160).regex(/^([A-Za-z0-9._-]{2,100}@[A-Za-z][A-Za-z0-9]{1,63})?$/, "Enter a valid UPI ID, like name@bank").transform((v) => v || null).optional(),
    workingDays: z.array(z.coerce.number().int().min(1).max(7)).min(1, "Choose at least one working day"),
    workStart: time,
    workEnd: time,
    slotMinutes: z.coerce.number().refine((v) => (SLOT_OPTIONS as readonly number[]).includes(v), "Choose a slot length"),
    maxBookingsPerSlot: z.coerce.number().int().min(1).max(1000),
    bookingHorizonDays: z.coerce.number().int().min(1).max(90),
    travelBufferMinutes: z.coerce.number().int().min(0).max(240),
    slotLeadMinutes: z.coerce.number().int().min(0).max(1440),
    emergencyEnabled: z.boolean(),
    unclaimedAlertMinutes: z.coerce.number().int().min(1).max(1440),
    lateAlertMinutes: z.coerce.number().int().min(5).max(1440),
    overrunAlertMinutes: z.coerce.number().int().min(15).max(2880),
    paymentAlertMinutes: z.coerce.number().int().min(5).max(2880),
    unsettledAlertHours: z.coerce.number().int().min(1).max(336),
    defaultRadiusKm: z.coerce.number().min(1).max(100),
    maxRadiusKm: z.coerce.number().min(1).max(100),
  })
  .refine((v) => v.workEnd.slice(0, 5) > v.workStart.slice(0, 5), { message: "Closing time must be after opening time", path: ["workEnd"] })
  .refine((v) => v.defaultRadiusKm <= v.maxRadiusKm, { message: "Default can't be more than the maximum", path: ["defaultRadiusKm"] });

export const autoApproveSchema = z.object({
  on: z.boolean(),
  max: z.coerce.number().min(1, "Enter a price of at least ₹1").max(100000, "Enter a lower price"),
  knownOnly: z.boolean(),
  issues: z.array(z.string().uuid()).max(300),
}).refine((v) => !v.on || v.issues.length > 0, { message: "Choose at least one problem", path: ["issues"] });

export const holidaySchema = z.object({
  holidayOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"),
  name: z.string().trim().min(2, "Enter a name").max(80),
});
