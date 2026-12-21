import { z } from "zod";
import { SERVICE_ICON_NAMES } from "@/components/icons";

export const categorySchema = z.object({
  name: z.string().trim().min(2, "Enter a name").max(60),
  description: z.string().trim().max(240).nullish().transform((v) => v || null),
  icon: z.enum(SERVICE_ICON_NAMES),
  estimatedDurationMinutes: z.coerce.number().int().min(15, "At least 15 minutes").max(720, "At most 12 hours"),
  allowUrgent: z.boolean(),
  allowEmergency: z.boolean(),
  requiresPhoto: z.boolean(),
  residentVisible: z.boolean(),
});

export const subcategorySchema = z.object({
  name: z.string().trim().min(2, "Enter a name").max(80),
  description: z.string().trim().max(240).nullish().transform((v) => v || null),
});

export const PRICING_TYPES = ["free", "fixed", "inspection", "labour", "quotation"] as const;
export type PricingType = (typeof PRICING_TYPES)[number];
export const PRICING_LABEL: Record<PricingType, string> = {
  free: "Free",
  fixed: "Fixed price",
  inspection: "Inspection charge",
  labour: "Labour charge",
  quotation: "Quotation after visit",
};
export const PRICING_HELP: Record<PricingType, string> = {
  free: "No charge to the resident.",
  fixed: "A set price for the job.",
  inspection: "Charged for the visit; work is estimated after inspection.",
  labour: "Charged per unit of work, e.g. per hour.",
  quotation: "Price is agreed after the technician inspects. Amount is the minimum visit charge.",
};

export const pricingSchema = z
  .object({
    pricingType: z.enum(PRICING_TYPES),
    amount: z.coerce.number().min(0).max(1_000_000),
    unitLabel: z.string().trim().max(30).nullish().transform((v) => v || null),
    notes: z.string().trim().max(200).nullish().transform((v) => v || null),
  })
  .superRefine((v, ctx) => {
    if (v.pricingType === "free" && v.amount !== 0) ctx.addIssue({ code: "custom", path: ["amount"], message: "Free services have no amount" });
    if (["fixed", "inspection", "labour"].includes(v.pricingType) && v.amount <= 0) ctx.addIssue({ code: "custom", path: ["amount"], message: "Enter an amount" });
    if (v.pricingType === "quotation" && v.amount <= 0) ctx.addIssue({ code: "custom", path: ["amount"], message: "Enter the visit charge (minimum ₹1)" });
  });

export function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || "service"
  );
}
