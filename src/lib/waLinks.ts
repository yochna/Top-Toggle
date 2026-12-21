/**
 * Client-safe WhatsApp helpers. These are plain wa.me deep links: no paid API,
 * no approval, and no message is sent without the user tapping the link.
 *
 * The destination is always a configured business number. Never fall back to
 * a personal number.
 */

/** Normalise an Indian mobile number to WhatsApp's `91XXXXXXXXXX` format. */
export function toWhatsAppNumber(phone: string | null | undefined): string {
  const digits = (phone || "").replace(/[^0-9]/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return digits;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return "";
}

/** Click-to-chat link to a business number, or "" when unset/invalid. */
export function waMeLink(phone: string | null | undefined, text?: string): string {
  const n = toWhatsAppNumber(phone);
  if (!n) return "";
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

/** "Share on WhatsApp" with no recipient: the user picks the contact. */
export function waShareLink(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/**
 * Support chat destination. Set NEXT_PUBLIC_DISPATCH_WHATSAPP to the dedicated
 * business number (10 digits or with a 91 prefix). Empty when unconfigured, so
 * no number is exposed by default.
 */
export function dispatchWhatsAppNumber(): string {
  return process.env.NEXT_PUBLIC_DISPATCH_WHATSAPP || "";
}
