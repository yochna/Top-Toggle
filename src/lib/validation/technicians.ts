import { z } from "zod";
import { optionalEmailSchema, optionalPhoneSchema, phoneSchema, uuidSchema } from "./common";

export const AVAILABILITY = ["available", "busy", "on_leave", "off_duty"] as const;
export type Availability = (typeof AVAILABILITY)[number];
export const AVAILABILITY_LABEL: Record<Availability, string> = { available: "Available", busy: "Busy", on_leave: "On leave", off_duty: "Off duty" };

export const technicianSchema = z
  .object({
    fullName: z.string().trim().min(2, "Enter the technician's name").max(120),
    phone: phoneSchema,
    email: optionalEmailSchema,
    kind: z.enum(["staff", "vendor"]),
    vendorId: z.string().nullish().transform((v) => v || null).pipe(uuidSchema.nullable()),
    maxJobsPerDay: z.coerce.number().int().min(1, "At least 1").max(50, "At most 50"),
    skills: z.array(uuidSchema).default([]),
  })
  .refine((v) => v.kind === "staff" || v.vendorId, { message: "Choose the vendor this technician works for", path: ["vendorId"] });

const time = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Use HH:MM");
export const weeklyHoursSchema = z
  .array(z.object({ day: z.number().int().min(1).max(7), start: time, end: time }))
  .max(14)
  .refine((rows) => rows.every((r) => r.end.slice(0, 5) > r.start.slice(0, 5)), "Each day must end after it starts");

export const leaveSchema = z
  .object({
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a start date"),
    endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose an end date"),
    reason: z.string().trim().max(200).nullish().transform((v) => v || null),
  })
  .refine((v) => v.endsOn >= v.startsOn, { message: "Leave must end on or after it starts", path: ["endsOn"] });

export const vendorSchema = z.object({
  name: z.string().trim().min(2, "Enter the vendor's name").max(120),
  contactPerson: z.string().trim().max(120).nullish().transform((v) => v || null),
  phone: optionalPhoneSchema,
  email: optionalEmailSchema,
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .nullish()
    .transform((v) => v || null)
    .pipe(z.string().regex(/^[0-9]{2}[A-Z0-9]{13}$/, "GSTIN is 15 characters, e.g. 27ABCDE1234F1Z5").nullable()),
  notes: z.string().trim().max(500).nullish().transform((v) => v || null),
});

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const; // ISO day 1..7

export const TECHNICIAN_IMPORT_COLUMNS = [
  { key: "name", label: "Name", required: true, aliases: ["name", "full name", "technician", "technician name"] },
  { key: "phone", label: "Mobile", required: true, aliases: ["mobile", "phone", "mobile no", "phone number", "contact"] },
  { key: "email", label: "Email", required: false, aliases: ["email", "email id", "e-mail"] },
  { key: "skills", label: "Skills", required: false, aliases: ["skills", "services", "trade", "category", "categories"] },
  { key: "vendor", label: "Vendor", required: false, aliases: ["vendor", "agency", "company"] },
  { key: "maxJobs", label: "Max jobs per day", required: false, aliases: ["max jobs", "jobs per day", "capacity"] },
] as const;
