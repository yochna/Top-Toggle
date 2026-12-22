import { z } from "zod";
import { phoneSchema, uuidSchema } from "./common";
import { BOOKING_STATUSES } from "@/lib/bookings";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");
const slot = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Choose a time");
const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);

export const createBookingSchema = z
  .object({
    addressId: uuidSchema,
    categoryId: uuidSchema,
    subcategoryId: uuidSchema.nullish().transform((v) => v ?? null),
    description: z.string().trim().min(5, "Describe the problem in a few words").max(2000),
    priority: z.enum(["normal", "urgent", "emergency"]),
    date: date.nullish().transform((v) => v ?? null),
    slot: slot.nullish().transform((v) => v ?? null),
    /** Same key on a retry returns the same job instead of a second one. */
    idempotencyKey: uuidSchema,
    /** The visit charge shown to the customer. The database compares it with its own amount and never uses it as a price. */
    acceptedVisitFee: z.number().min(0).max(100_000),
  })
  .refine((v) => v.priority === "emergency" || (v.date && v.slot), { message: "Choose a date and time for the visit", path: ["slot"] });

export const addressSchema = z
  .object({
    id: uuidSchema.nullish().transform((v) => v ?? null),
    label: z.string().trim().min(1, "Give it a name").max(30),
    contactName: z.string().trim().min(1, "Who should the Pro ask for?").max(120),
    contactPhone: phoneSchema,
    line1: z.string().trim().min(3, "House / flat and street").max(200),
    line2: opt(200),
    landmark: opt(120),
    area: z.string().trim().min(2, "Area or locality").max(80),
    city: z.string().trim().min(2, "City").max(60),
    state: opt(60),
    pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/, "Enter a 6-digit pincode"),
    lat: z.coerce.number().min(-90).max(90).nullish().transform((v) => (v === undefined ? null : v)),
    lng: z.coerce.number().min(-180).max(180).nullish().transform((v) => (v === undefined ? null : v)),
    source: z.enum(["gps", "map", "none"]),
    makeDefault: z.boolean().optional().default(false),
  })
  .refine((v) => (v.lat === null) === (v.lng === null), { message: "Location is incomplete", path: ["lat"] });

export const transitionSchema = z.object({
  bookingId: uuidSchema,
  to: z.enum(BOOKING_STATUSES),
  note: opt(1000),
});

export const rescheduleSchema = z.object({ bookingId: uuidSchema, date, slot, note: opt(500) });

export const assignSchema = z.object({ bookingId: uuidSchema, proId: uuidSchema, note: opt(500) });

export const releaseSchema = z.object({ bookingId: uuidSchema, reason: z.string().trim().min(3, "Tell the customer and our team why").max(500) });

export const locationSchema = z.object({
  bookingId: uuidSchema,
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().int().min(0).max(100000).nullish(),
});
