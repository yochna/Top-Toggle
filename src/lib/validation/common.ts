import { z } from "zod";

/** Accepts Indian 10-digit mobiles or full E.164; returns E.164. */
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/[^\d+]/g, "");
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  if (/^0[6-9]\d{9}$/.test(digits)) return `+91${digits.slice(1)}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  if (/^\+[1-9]\d{7,14}$/.test(digits)) return digits;
  return null;
}

export const phoneSchema = z
  .string()
  .trim()
  .min(1, "Enter a phone number")
  .transform((v, ctx) => {
    const p = normalizePhone(v);
    if (!p) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter a valid mobile number" });
      return z.NEVER;
    }
    return p;
  });

// Optional fields accept "", null or undefined so that values already
// transformed on the client validate again on the server.
export const optionalPhoneSchema = z
  .string()
  .trim()
  .nullish()
  .transform((v, ctx) => {
    if (!v) return null;
    const p = normalizePhone(v);
    if (!p) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter a valid mobile number" });
      return z.NEVER;
    }
    return p;
  });

export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address").max(254);
export const optionalEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .nullish()
  .transform((v) => (v ? v : null))
  .pipe(z.string().email("Enter a valid email address").nullable());

/** guid(), not uuid(): Postgres accepts any UUID version, and seeded rows use fixed ones. */
export const uuidSchema = z.guid();

/**
 * Only allow same-origin relative redirects. Browsers drop tabs and newlines and
 * read "\\" as "/", so "/\t/evil.com" would leave the site: resolve it the way
 * a browser does and check where it lands.
 */
export function safeNext(next: string | null | undefined, fallback = "/go"): string {
  if (!next || next.length > 2000 || !next.startsWith("/") || /[\u0000-\u001f\u007f\\]/.test(next)) return fallback;
  try {
    const url = new URL(next, "http://same.invalid");
    if (url.origin !== "http://same.invalid" || url.pathname.startsWith("//")) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
