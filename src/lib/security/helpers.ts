/**
 * Pure security helpers (no framework or alias imports) so they can be unit
 * tested directly by scripts/run-tests.mjs.
 */
import crypto from "crypto";

/** Derive a purpose-specific key so a token minted for one purpose can never validate for another. */
export function deriveKey(secret: string, purpose: string): string {
  return crypto.createHmac("sha256", secret).update(`tt-key:${purpose}`).digest("hex");
}

export function signPayload(payload: object, key: string): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", key).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyPayload<T extends { exp?: number }>(token: string, key: string): T | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expected = crypto.createHmac("sha256", key).update(body).digest("base64url");
    if (expected.length !== sig.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
    if (typeof payload.exp !== "number" || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) {
    // Still do a comparison so timing does not reveal the length mismatch.
    crypto.timingSafeEqual(ab, ab);
    return false;
  }
  return crypto.timingSafeEqual(ab, bb);
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/** Six-digit one-time code from a CSPRNG. */
export function generateOtp(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

export function hashOtp(code: string, secret: string, proId: string): string {
  return crypto
    .createHmac("sha256", deriveKey(secret, "pro-pin-reset"))
    .update(`${proId}:${code.trim()}`)
    .digest("hex");
}

/** Admin allow-list: comma-separated ADMIN_EMAILS. An empty list denies everyone. */
export function parseAllowlist(raw: string | undefined | null): string[] {
  return (raw || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}
export function isAdminEmailAllowed(email: string, allowlist: string[]): boolean {
  const e = (email || "").trim().toLowerCase();
  return !!e && allowlist.includes(e);
}

export function cleanPhone(phone: string): string {
  return (phone || "").replace(/[^0-9]/g, "").slice(-10);
}

/** Compares the last four digits a customer typed against the phone on file. */
export function last4Matches(phoneOnFile: string, typed: string): boolean {
  const onFile = cleanPhone(phoneOnFile);
  const t = (typed || "").replace(/[^0-9]/g, "");
  if (onFile.length !== 10 || t.length !== 4) return false;
  return safeEqual(onFile.slice(-4), t);
}

/** Paid amount must match what the job expects (within ₹1 for rounding). */
export function amountMatches(paidRupees: number, expectedRupees: number | null | undefined): boolean {
  if (expectedRupees === null || expectedRupees === undefined || !Number.isFinite(Number(expectedRupees))) {
    return false;
  }
  return Math.abs(Number(paidRupees) - Number(expectedRupees)) <= 1;
}

export function makeInvoiceNo(): string {
  return `TT-INV-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

/** New PINs must be 6 digits and not trivially guessable (000000, 123456, 654321, 121212...). */
export function pinProblem(pin: string): string | null {
  if (!/^\d{6}$/.test(pin)) return "PIN must be exactly 6 digits.";
  if (/^(\d)\1+$/.test(pin)) return "Choose a PIN that isn't the same digit repeated.";
  const d = pin.split("").map(Number);
  const asc = d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  const desc = d.every((x, i) => i === 0 || x === d[i - 1] - 1);
  if (asc || desc) return "Choose a PIN that isn't a simple sequence.";
  if (/^(\d\d)\1\1$/.test(pin) || /^(\d\d\d)\1$/.test(pin)) return "Choose a PIN without an obvious repeating pattern.";
  return null;
}

/** Operator passwords: at least 12 characters with a letter and a digit, not a single repeated character. */
export function passwordProblem(pw: string): string | null {
  const p = pw || "";
  if (p.length < 12) return "Use at least 12 characters.";
  if (p.length > 72) return "Use at most 72 characters.";
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return "Include both letters and numbers.";
  if (/^(.)\1+$/.test(p)) return "Choose a less repetitive password.";
  return null;
}

/** A random 6-digit PIN that passes pinProblem (used for temporary PINs issued by an operator). */
export function generateStrongPin(): string {
  for (let i = 0; i < 50; i++) {
    const pin = String(crypto.randomInt(100000, 1000000));
    if (pinProblem(pin) === null) return pin;
  }
  return "482915";
}
