/**
 * Client-safe WhatsApp helpers (no secrets, no server imports).
 * Level 1 integration: wa.me click-to-chat links that open WhatsApp with a
 * ready-typed message. No API, no cost, no approval needed.
 */

/** Normalises an Indian mobile number to WhatsApp's format: 91XXXXXXXXXX (digits only). Returns "" if unusable. */
export function toWhatsAppNumber(phone: string | null | undefined): string {
  const digits = (phone || "").replace(/[^0-9]/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return digits;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return "";
}

export function waMeLink(phone: string | null | undefined, text?: string): string {
  const n = toWhatsAppNumber(phone);
  if (!n) return "";
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

/** "Share on WhatsApp" with no recipient: the user picks the contact. */
export function waShareLink(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** Dispatch WhatsApp number, set NEXT_PUBLIC_DISPATCH_WHATSAPP (10 digits or with 91). Empty if unset. */
export function dispatchWhatsAppNumber(): string {
  return toWhatsAppNumber(process.env.NEXT_PUBLIC_DISPATCH_WHATSAPP);
}
