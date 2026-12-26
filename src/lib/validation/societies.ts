import { z } from "zod";
import { emailSchema, phoneSchema, uuidSchema } from "./common.ts";
import { DOCUMENT_KINDS } from "../pro-status.ts";

const pin = z.string().trim().regex(/^[1-9][0-9]{5}$/, "Enter a 6-digit pincode");
const reason = z.string().trim().max(500, "Keep it under 500 characters").nullish().transform((v) => v || null);

export const societySchema = z.object({
  id: uuidSchema.nullable(),
  name: z.string().trim().min(2, "Enter the society's name").max(120),
  area: z.string().trim().min(2, "Enter the area").max(120),
  city: z.string().trim().min(2, "Enter the city").max(80),
  pincode: pin,
  address: z.string().trim().max(300).optional().default(""),
  active: z.boolean(),
});
export const societyAdminSchema = z.object({ societyId: uuidSchema, email: emailSchema, active: z.boolean() });
const NEW = "new";
/** `society` is one from the list, or "new" with its details. */
export const societyAccessSchema = z
  .object({ society: z.string().refine((x) => x === NEW || uuidSchema.safeParse(x).success, "Choose your society"), name: z.string().trim().max(120).default(""), area: z.string().trim().max(120).default(""), city: z.string().trim().max(80).default(""), pincode: z.string().trim().default(""),
    contactName: z.string().trim().min(2, "Enter your name").max(120), position: z.string().trim().min(2, "Enter your role, such as Secretary").max(80), phone: phoneSchema })
  .superRefine((v, ctx) => {
    if (v.society !== NEW) return;
    const r = societySchema.pick({ name: true, area: true, city: true, pincode: true }).safeParse(v);
    if (!r.success) for (const i of r.error.issues) ctx.addIssue({ code: "custom", path: i.path, message: i.message });
  });
export const societyDecisionSchema = z
  .object({ id: uuidSchema, approve: z.boolean(), reason: z.string().trim().max(300, "Keep it under 300 characters").default("") })
  .refine((v) => v.approve || v.reason.length >= 3, { path: ["reason"], message: "Give a reason. They will see it." });
export const checkItemSchema = z.object({
  key: z.string().regex(/^[a-z0-9_]{1,60}$/).nullable(),
  label: z.string().trim().min(3, "Give the check a name").max(80),
  help: z.string().trim().max(300).optional().default(""),
  required: z.boolean(),
  active: z.boolean(),
  critical: z.boolean().default(false),
  order: z.coerce.number().int().min(0).max(1000),
});
/** Everything a society admin fills in about a Pro they trust. Which checks are needed is decided in the database. */
export const addProSchema = z.object({
  societyId: uuidSchema,
  name: z.string().trim().min(2, "Enter their name").max(120),
  phone: phoneSchema,
  email: z.union([z.literal(""), emailSchema]).optional().transform((v) => v || null),
  skills: z.array(uuidSchema).min(1, "Choose what work they do").max(20),
  experienceYears: z.string().trim().regex(/^\d{1,2}$/, "Enter their years of work").transform(Number).refine((n) => n <= 60, "Enter 60 or less"),
  area: z.string().trim().min(2, "Enter the area they live in").max(120),
  pincode: pin,
  documents: z.array(z.object({ kind: z.enum(DOCUMENT_KINDS), path: z.string().max(200) })).max(5).refine((d) => d.some((x) => x.kind === "id_proof"), "Add their photo ID"),
  checks: z.record(z.string().max(60), z.string().trim().min(3, "Say what you checked").max(500, "Keep it under 500 characters")),
  agreed: z.literal(true, "Ask them first, then tick this"),
});
export const setCheckSchema = z
  .object({ membershipId: uuidSchema, item: z.string().min(1).max(60), state: z.enum(["pending", "verified", "rejected"]), note: reason })
  .refine((v) => v.state !== "rejected" || (v.note?.length ?? 0) >= 3, { path: ["note"], message: "Say what didn't match" });
export const decideSchema = z
  .object({ membershipId: uuidSchema, action: z.enum(["approve", "reject", "suspend", "reinstate", "revoke", "reopen"]), reason })
  .refine((v) => !["reject", "suspend", "revoke"].includes(v.action) || (v.reason?.length ?? 0) >= 3, { path: ["reason"], message: "Give a reason. The Pro will see it." });
