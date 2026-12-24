import { z } from "zod";
import { uuidSchema } from "./common";
import { LOW_RATING } from "@/lib/bookings";

const money = (max = 1_000_000) => z.coerce.number({ error: "Enter an amount" }).min(0).max(max).transform((v) => Math.round(v * 100) / 100);

export const ESTIMATE_KINDS = ["labour", "material", "additional"] as const;
export const ESTIMATE_KIND_LABEL: Record<(typeof ESTIMATE_KINDS)[number], string> = { labour: "Labour", material: "Material", additional: "Other" };

export const estimateLineSchema = z.object({
  kind: z.enum(ESTIMATE_KINDS),
  description: z.string().trim().min(2, "Describe the line").max(200),
  quantity: z.coerce.number().gt(0, "Above 0").max(1000),
  unitPrice: money(),
});
export const estimateSchema = z.object({
  bookingId: uuidSchema,
  description: z.string().trim().min(3, "Summarise the work").max(2000),
  items: z.array(estimateLineSchema).min(1, "Add at least one line").max(30),
});

export const decideEstimateSchema = z.object({
  estimateId: uuidSchema,
  approve: z.boolean(),
  note: z.string().trim().max(500).nullish().transform((v) => v || null),
});

/** Methods staff can record (Pros: cash and UPI only). Gateway entries come only from verified Razorpay results. */
export const PAYMENT_METHODS = ["cash", "upi", "bank_transfer", "card", "other"] as const;
export const PRO_PAYMENT_METHODS = ["cash", "upi"] as const;
export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  cash: "Cash", upi: "UPI", bank_transfer: "Bank transfer", card: "Card (terminal)", other: "Other", gateway: "Online (gateway)",
};
export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  pending: "Due", paid: "Paid", partially_paid: "Part paid", failed: "Failed", refunded: "Refunded",
};

export const recordPaymentSchema = z
  .object({
    bookingId: uuidSchema,
    amount: money(10_000_000).refine((v) => v > 0, "Enter the amount received"),
    method: z.enum(PAYMENT_METHODS),
    reference: z.string().trim().max(80).nullish().transform((v) => v || null),
    paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().transform((v) => v || null),
    notes: z.string().trim().max(300).nullish().transform((v) => v || null),
  })
  .refine((v) => !["upi", "bank_transfer", "card"].includes(v.method) || v.reference, { path: ["reference"], message: "Enter the transaction reference" });

export const refundSchema = z.object({
  bookingId: uuidSchema,
  amount: money(10_000_000).refine((v) => v > 0, "Enter the amount"),
  reason: z.string().trim().min(3, "Give a reason").max(300),
  reference: z.string().trim().max(80).nullish().transform((v) => v || null),
});

export const voidSchema = z.object({ transactionId: uuidSchema, reason: z.string().trim().min(3, "Give a reason").max(300) });

export const payableSchema = z.object({
  bookingId: uuidSchema,
  amount: money(10_000_000),
  reason: z.string().trim().min(3, "Give a reason").max(300),
});

export const reviewSchema = z.object({
  bookingId: uuidSchema,
  rating: z.coerce.number().int().min(1, "Choose a rating").max(5),
  comment: z.string().trim().max(1000).nullish().transform((v) => v || null),
}).refine((v) => v.rating > LOW_RATING || (v.comment?.length ?? 0) >= 10, { path: ["comment"], message: "Tell us what went wrong (at least 10 characters)" });
