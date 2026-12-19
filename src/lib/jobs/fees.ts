/** Shared, client-safe constants for the dispatch and fee flow. */
export const OFFER_WINDOW_MINUTES = 5;
export const OFFER_WINDOW_MS = OFFER_WINDOW_MINUTES * 60 * 1000;

export const PLATFORM_FEE = 50;
export const PRO_FEE_SHARE = 30;
export const PLATFORM_FEE_SHARE = 20;

/** UPI reference numbers (UTR) are 12 digits. */
export const UPI_REF_PATTERN = /^\d{12}$/;

/** Builds a standard NPCI UPI deep link / QR payload. */
export function buildUpiUri(opts: { upiId: string; name: string; amount: number; note: string }): string {
  return `upi://pay?pa=${encodeURIComponent(opts.upiId)}&pn=${encodeURIComponent(opts.name)}&am=${opts.amount.toFixed(2)}&tn=${encodeURIComponent(opts.note)}&cu=INR`;
}

export function upiQrImageUrl(uri: string, size = 220): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(uri)}`;
}

export const UPI_ID_PATTERN = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;
