import { cookies } from "next/headers";
import { deriveKey, signPayload, verifyPayload, isUuid } from "@/lib/security/helpers";
import { verifyAdminSession } from "@/lib/auth/adminAuth";

/**
 * Customer access to a single job's tracking page / invoice / actions.
 *
 * A job UUID alone is NOT enough: links get forwarded, screenshotted and end
 * up in browser history. Access is granted by a signed, HttpOnly cookie that
 * is bound to one job id. It is issued either (a) right after the customer
 * books (same browser) or (b) after they prove the last 4 digits of the phone
 * number on the booking.
 *
 * The key is derived per purpose, so a customer cookie can never be replayed
 * as an admin or technician session (they share the same base secret).
 */
const MAX_AGE_SEC = 60 * 60 * 24 * 7;

function baseSecret(): string {
  const secret =
    process.env.CUSTOMER_SESSION_SECRET ||
    process.env.ADMIN_SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "";
  if (!secret || secret.includes("replace-with-a-long-random-secret")) {
    throw new Error("Session secret is not configured.");
  }
  return secret;
}

function cookieName(jobId: string): string {
  return `tt_c_${jobId.replace(/-/g, "").slice(0, 16)}`;
}

interface CustomerAccessPayload {
  jobId: string;
  exp: number;
}

export async function grantCustomerAccess(jobId: string): Promise<void> {
  if (!isUuid(jobId)) return;
  const key = deriveKey(baseSecret(), "customer-access");
  const token = signPayload({ jobId, exp: Date.now() + MAX_AGE_SEC * 1000 } satisfies CustomerAccessPayload, key);
  cookies().set(cookieName(jobId), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SEC,
  });
}

/** True if this browser holds a valid access cookie for the job, or the caller is a signed-in operator. */
export async function hasCustomerAccess(jobId: string): Promise<boolean> {
  if (!isUuid(jobId)) return false;
  try {
    const admin = await verifyAdminSession();
    if (admin.authenticated) return true;
  } catch {
    // fall through to the cookie check
  }
  try {
    const raw = cookies().get(cookieName(jobId))?.value;
    if (!raw) return false;
    const payload = verifyPayload<CustomerAccessPayload>(raw, deriveKey(baseSecret(), "customer-access"));
    return !!payload && payload.jobId === jobId;
  } catch {
    return false;
  }
}
