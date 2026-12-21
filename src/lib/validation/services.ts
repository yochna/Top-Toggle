import { z } from "zod";
import { SERVICE_ICON_NAMES } from "@/components/icons";
import { uuidSchema } from "./common";

const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);

export const categorySchema = z.object({
  id: uuidSchema.nullish().transform((v) => v || null),
  name: z.string().trim().min(2, "Enter a name").max(60),
  description: opt(300),
  icon: z.enum(SERVICE_ICON_NAMES),
  displayOrder: z.coerce.number().int().min(0).max(999),
  estimatedDurationMinutes: z.coerce.number().int().min(15, "At least 15 minutes").max(600, "At most 10 hours"),
  allowEmergency: z.boolean(),
  isActive: z.boolean(),
});

export const subcategorySchema = z.object({
  id: uuidSchema.nullish().transform((v) => v || null),
  categoryId: uuidSchema,
  name: z.string().trim().min(2, "Enter a name").max(80),
  isOther: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const PRICING_TYPES = ["free", "fixed", "inspection", "labour", "quotation"] as const;
export type PricingType = (typeof PRICING_TYPES)[number];
export const PRICING_LABEL: Record<PricingType, string> = {
  free: "Free",
  fixed: "Fixed price",
  inspection: "Inspection charge",
  labour: "Labour charge",
  quotation: "Quote after visit",
};
export const PRICING_HELP: Record<PricingType, string> = {
  free: "No charge to the customer.",
  fixed: "A set price for the job.",
  inspection: "Charged for the visit; extra work is estimated by the Pro and approved by the customer.",
  labour: "Starting labour charge; extra work is estimated.",
  quotation: "The Pro quotes after inspecting. Amount is the visit charge (0 for none).",
};

/** One price per category, optionally overridden per issue (subcategory). */
export const pricingSchema = z
  .object({
    categoryId: uuidSchema,
    subcategoryId: uuidSchema.nullish().transform((v) => v || null),
    pricingType: z.enum(PRICING_TYPES),
    amount: z.coerce.number().min(0).max(1_000_000),
    notes: opt(200),
  })
  .superRefine((v, ctx) => {
    if (v.pricingType === "free" && v.amount !== 0) ctx.addIssue({ code: "custom", path: ["amount"], message: "Free services have no amount" });
    if (["fixed", "inspection", "labour"].includes(v.pricingType) && v.amount <= 0) ctx.addIssue({ code: "custom", path: ["amount"], message: "Enter an amount" });
  });

export const areaSchema = z.object({
  pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/, "Enter a 6-digit pincode"),
  areaName: z.string().trim().min(2, "Enter the area name").max(80),
  city: z.string().trim().min(2, "Enter the city").max(60),
  state: opt(60),
  isActive: z.boolean(),
});

export function slugify(name: string) {
  return name.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "service";
}
