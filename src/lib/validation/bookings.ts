import { z } from "zod";
import { uuidSchema } from "./common";
import { BOOKING_STATUSES } from "@/lib/bookings";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");
const slot = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Choose a time");

export const createBookingSchema = z
  .object({
    apartmentId: uuidSchema,
    categoryId: uuidSchema,
    subcategoryId: uuidSchema.nullish().transform((v) => v ?? null),
    description: z.string().trim().min(5, "Describe the problem in a few words").max(2000),
    priority: z.enum(["normal", "urgent", "emergency"]),
    date: date.nullish().transform((v) => v ?? null),
    slot: slot.nullish().transform((v) => v ?? null),
    forMemberId: uuidSchema.nullish().transform((v) => v ?? null),
  })
  .refine((v) => v.priority === "emergency" || (v.date && v.slot), { message: "Choose a date and time for the visit", path: ["slot"] });

export const transitionSchema = z.object({
  bookingId: uuidSchema,
  to: z.enum(BOOKING_STATUSES),
  note: z.string().trim().max(1000).nullish().transform((v) => v || null),
});

export const rescheduleSchema = z.object({ bookingId: uuidSchema, date, slot, note: z.string().trim().max(500).nullish() });

export const assignSchema = z.object({
  bookingId: uuidSchema,
  technicianId: uuidSchema,
  date,
  time: slot,
  durationMinutes: z.coerce.number().int().min(15).max(720),
  instructions: z.string().trim().max(500).nullish().transform((v) => v || null),
});

export const visitWindowSchema = z.object({ bookingId: uuidSchema, date, time: slot, durationMinutes: z.coerce.number().int().min(15).max(720) });
