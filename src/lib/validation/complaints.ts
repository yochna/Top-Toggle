import { z } from "zod";
import { uuidSchema } from "./common";

export const COMPLAINT_STATUSES = ["open", "in_review", "escalated", "resolved", "rejected"] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];
export const COMPLAINT_STATUS_LABEL: Record<ComplaintStatus, string> = {
  open: "Open", in_review: "In review", escalated: "Escalated", resolved: "Resolved", rejected: "Not upheld",
};
export const COMPLAINT_TONE: Record<ComplaintStatus, "amber" | "blue" | "red" | "green" | "neutral"> = {
  open: "amber", in_review: "blue", escalated: "red", resolved: "green", rejected: "neutral",
};

export const raiseComplaintSchema = z.object({
  bookingId: uuidSchema.nullish().transform((v) => v ?? null),
  subject: z.string().trim().min(3, "Add a short subject").max(160),
  description: z.string().trim().min(5, "Describe the problem").max(2000),
  wantsRevisit: z.boolean().default(false),
});

export const updateComplaintSchema = z.object({
  complaintId: uuidSchema,
  to: z.enum(COMPLAINT_STATUSES),
  note: z.string().trim().max(1000).nullish().transform((v) => v || null),
  internal: z.boolean().default(false),
});

export const revisitSchema = z.object({
  complaintId: uuidSchema,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"),
  slot: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Choose a time"),
});
