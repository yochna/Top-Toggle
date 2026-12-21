import { z } from "zod";
import { optionalEmailSchema, optionalPhoneSchema, uuidSchema } from "./common";

export const OCCUPANCY = ["owner", "tenant", "family_member", "other"] as const;
export type Occupancy = (typeof OCCUPANCY)[number];
export const OCCUPANCY_LABEL: Record<Occupancy, string> = {
  owner: "Owner",
  tenant: "Tenant",
  family_member: "Family member",
  other: "Other",
};

const optionalDate = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null))
  .pipe(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date").nullable());

export const residentSchema = z
  .object({
    apartmentId: uuidSchema.or(z.literal("")).refine((v) => v !== "", "Choose a flat"),
    fullName: z.string().trim().min(2, "Enter the resident's name").max(120),
    email: optionalEmailSchema,
    phone: optionalPhoneSchema,
    occupancy: z.enum(OCCUPANCY),
    isPrimary: z.boolean().default(false),
    movedInOn: optionalDate,
  })
  .refine((v) => v.email || v.phone, { message: "Add an email or a mobile number so they can sign in", path: ["email"] });

/** Maps the many ways people write occupancy in spreadsheets. */
export function parseOccupancy(raw: string | null | undefined): Occupancy | null {
  const v = (raw ?? "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
  if (!v) return "owner";
  if (["owner", "own", "o", "landlord", "self"].includes(v)) return "owner";
  if (["tenant", "renter", "rented", "t", "lessee"].includes(v)) return "tenant";
  if (["family", "family member", "f", "spouse", "child", "parent", "dependent"].includes(v)) return "family_member";
  if (["other", "staff", "caretaker"].includes(v)) return "other";
  return null;
}

export const RESIDENT_IMPORT_COLUMNS = [
  { key: "tower", label: "Tower", required: true, aliases: ["tower", "building", "wing", "block", "tower name"] },
  { key: "flat", label: "Flat", required: true, aliases: ["flat", "flat no", "flat number", "apartment", "unit", "unit no", "door no"] },
  { key: "name", label: "Name", required: true, aliases: ["name", "full name", "resident", "resident name"] },
  { key: "email", label: "Email", required: false, aliases: ["email", "email id", "e-mail", "mail"] },
  { key: "phone", label: "Mobile", required: false, aliases: ["mobile", "phone", "mobile no", "phone number", "contact", "whatsapp"] },
  { key: "occupancy", label: "Occupancy", required: false, aliases: ["occupancy", "type", "owner/tenant", "resident type"] },
  { key: "primary", label: "Primary", required: false, aliases: ["primary", "primary contact", "is primary"] },
] as const;

export type ResidentImportRow = Partial<Record<(typeof RESIDENT_IMPORT_COLUMNS)[number]["key"], string>>;

export const MAX_IMPORT_ROWS = 5000;
