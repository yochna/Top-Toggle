import { z } from "zod";

export const FEEDBACK_KIND = { problem: "Something is wrong", suggestion: "A suggestion", experience: "My experience", support: "Support request" } as const;
export type FeedbackKind = keyof typeof FEEDBACK_KIND;
export const FEEDBACK_STATUS = { pending: ["Received", "amber"], in_progress: ["In progress", "blue"], resolved: ["Resolved", "green"] } as const;
/** A target, never a promise. */
export const FEEDBACK_PROMISE = "We appreciate your feedback. Our team will review your concern and aim to resolve it within 48–72 hours.";
export const MAX_SCREENSHOT = 4 * 1024 * 1024;
export const SCREENSHOT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export const feedbackSchema = z.object({
  kind: z.enum(["problem", "suggestion", "experience", "support"]),
  message: z.string().trim().min(10, "Tell us a little more (at least 10 characters)").max(2000, "Keep it under 2,000 characters"),
  name: z.string().trim().max(120).optional().default(""),
  contact: z.string().trim().max(160).optional().default("").refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || /^\+?[\d\s-]{10,16}$/.test(v), "Enter an email address or a phone number"),
  page: z.string().trim().max(200).optional().default(""),
});

/** The file's first bytes. A name or a declared type proves nothing. */
export function imageType(b: Uint8Array): (typeof SCREENSHOT_TYPES)[number] | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x)) return "image/png";
  const text = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  return b.length > 12 && text(0, 4) === "RIFF" && text(8, 12) === "WEBP" ? "image/webp" : null;
}
