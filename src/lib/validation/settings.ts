import { z } from "zod";
import { emailSchema, optionalEmailSchema, optionalPhoneSchema } from "./common";

const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);

export const societyProfileSchema = z.object({
  name: z.string().trim().min(2, "Enter the society name").max(120),
  addressLine: opt(200),
  city: opt(80),
  state: opt(80),
  pincode: z.string().trim().nullish().transform((v) => v || null).pipe(z.string().regex(/^[1-9][0-9]{5}$/, "Enter a 6-digit PIN code").nullable()),
  contactEmail: optionalEmailSchema,
  contactPhone: optionalPhoneSchema,
});

const time = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Use HH:MM");
export const SLOT_OPTIONS = [30, 60, 90, 120, 180, 240] as const;

export const schedulingSchema = z
  .object({
    workingDays: z.array(z.coerce.number().int().min(1).max(7)).min(1, "Choose at least one working day"),
    workStart: time,
    workEnd: time,
    slotMinutes: z.coerce.number().refine((v) => (SLOT_OPTIONS as readonly number[]).includes(v), "Choose a slot length"),
    maxBookingsPerSlot: z.coerce.number().int().min(1).max(100),
    bookingHorizonDays: z.coerce.number().int().min(1).max(90),
    cancelCutoffHours: z.coerce.number().int().min(0).max(72),
    rescheduleCutoffHours: z.coerce.number().int().min(0).max(72),
    emergencyEnabled: z.boolean(),
    emergencyContactPhone: optionalPhoneSchema,
    shareBookingsWithHousehold: z.boolean(),
    techniciansSetOwnAvailability: z.boolean(),
  })
  .refine((v) => v.workEnd.slice(0, 5) > v.workStart.slice(0, 5), { message: "Closing time must be after opening time", path: ["workEnd"] });

export const holidaySchema = z.object({
  holidayOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"),
  name: z.string().trim().min(2, "Enter a name").max(80),
  allowsEmergency: z.boolean().default(true),
});

export const STAFF_ROLES = ["society_admin", "helpdesk"] as const;
export const inviteStaffSchema = z.object({
  email: emailSchema,
  fullName: opt(120),
  role: z.enum(STAFF_ROLES),
});
