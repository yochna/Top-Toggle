import { z } from "zod";
import { phoneSchema, uuidSchema } from "./common";
import { BOOKING_STATUSES, MAX_PHOTOS, MIN_DESCRIPTION } from "@/lib/bookings";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");
const slot = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Choose a time");
const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);

export const createBookingSchema = z
  .object({
    addressId: uuidSchema,
    categoryId: uuidSchema,
    subcategoryId: uuidSchema.nullish().transform((v) => v ?? null),
    description: z.string().trim().min(MIN_DESCRIPTION, `Describe the problem in at least ${MIN_DESCRIPTION} characters`).max(2000),
    /** "emergency" is the urgent visit. */
    priority: z.enum(["normal", "emergency"]),
    date: date.nullish().transform((v) => v ?? null),
    slot: slot.nullish().transform((v) => v ?? null),
    /** Same key on a retry returns the same job instead of a second one. */
    idempotencyKey: uuidSchema,
    /** The visit charge shown to the customer. The database compares it with its own amount and never uses it as a price. */
    acceptedVisitFee: z.number().min(0).max(100_000),
    /** Already uploaded to the booking's own folder. The database checks each one is there and is yours. */
    photos: z.array(z.string().max(300)).min(1, "Add at least one photo of the problem").max(MAX_PHOTOS),
    societyId: uuidSchema.nullish().transform((v) => v ?? null),
  })
  .refine((v) => v.priority === "emergency" || (v.date && v.slot), { message: "Choose a date and time for the visit", path: ["slot"] });

export const addressSchema = z
  .object({
    id: uuidSchema.nullish().transform((v) => v ?? null),
    label: z.string().trim().min(1, "Give it a name").max(30),
    contactName: z.string().trim().min(1, "Who should the Pro ask for?").max(120),
    contactPhone: phoneSchema,
    flatNo: z.string().trim().min(1, "Enter your flat or house number").max(40),
    building: z.string().trim().min(1, "Enter your building name or number").max(100),
    // The form sends "" for "My society isn't listed".
    societyId: z.union([uuidSchema, z.literal("")]).nullish().transform((v) => v || null),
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

export const completionCodeSchema = z.object({ bookingId: uuidSchema, code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") });

/** A UPI reference is always 12 digits; people paste it with spaces. */
export const visitPaymentSchema = z.object({
  bookingId: uuidSchema,
  reference: z.string().transform((v) => v.replace(/\s/g, "")).pipe(z.string().regex(/^\d{12}$/, "Enter the 12-digit UPI transaction number")),
  proofPath: opt(300),
});

/** A decision or request about a booking that has to say why. */
export const reasonSchema = (min = 5) => z.object({ bookingId: uuidSchema, reason: z.string().trim().min(min, `Write at least ${min} characters`).max(500) });
