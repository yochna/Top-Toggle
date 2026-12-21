"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { fail, fromZod, type ActionResult } from "@/lib/actions";
import { safeNext } from "@/lib/validation/common";
import {
  forgotSchema,
  magicLinkSchema,
  phoneOtpSchema,
  resetSchema,
  signInSchema,
  signUpSchema,
  verifyOtpSchema,
} from "@/lib/validation/auth";
import { ACTIVE_SOCIETY_COOKIE, getContext } from "@/lib/auth/context";

const TOO_MANY = "Too many attempts. Please wait a few minutes and try again.";
const MINUTE = 60_000;

function callbackUrl(next: string) {
  return `${publicEnv.appUrl()}/auth/callback?next=${encodeURIComponent(safeNext(next))}`;
}

export async function signInWithPassword(input: unknown, next?: string): Promise<ActionResult> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) return fromZod(parsed.error);
  const { email, password } = parsed.data;
  if (!(await rateLimit(`login:${clientIp()}:${email}`, 8, 10 * MINUTE))) return fail(TOO_MANY);

  const { error } = await createClient().auth.signInWithPassword({ email, password });
  if (error) {
    if (/confirm/i.test(error.message)) return fail("Please confirm your email first — check your inbox for the link.");
    return fail("That email and password don't match.");
  }
  redirect(safeNext(next));
}

export async function sendMagicLink(input: unknown, next?: string): Promise<ActionResult> {
  const parsed = magicLinkSchema.safeParse(input);
  if (!parsed.success) return fromZod(parsed.error);
  const { email } = parsed.data;
  if (!(await rateLimit(`magic:${clientIp()}:${email}`, 4, 10 * MINUTE))) return fail(TOO_MANY);

  const { error } = await createClient().auth.signInWithOtp({
    email,
    options: { emailRedirectTo: callbackUrl(next ?? "/go"), shouldCreateUser: true },
  });
  if (error) {
    console.error("[auth] magic link", error.message);
    return fail(/rate/i.test(error.message) ? TOO_MANY : "We couldn't send the link. Please try again.");
  }
  return { ok: true, message: `We've sent a sign-in link to ${email}. Open it on this device.` };
}

export async function sendPhoneOtp(input: unknown): Promise<ActionResult> {
  const parsed = phoneOtpSchema.safeParse(input);
  if (!parsed.success) return fromZod(parsed.error);
  const { phone } = parsed.data;
  if (!(await rateLimit(`otp:${clientIp()}:${phone}`, 3, 10 * MINUTE))) return fail(TOO_MANY);

  const { error } = await createClient().auth.signInWithOtp({ phone, options: { shouldCreateUser: true } });
  if (error) {
    console.error("[auth] phone otp", error.message);
    if (/provider|sms|unsupported|disabled/i.test(error.message)) {
      return fail("Phone sign-in isn't switched on yet. Please use email for now.");
    }
    return fail(/rate/i.test(error.message) ? TOO_MANY : "We couldn't send the code. Please try again.");
  }
  return { ok: true, message: `Code sent to ${phone}.` };
}

export async function verifyPhoneOtp(input: unknown, next?: string): Promise<ActionResult> {
  const parsed = verifyOtpSchema.safeParse(input);
  if (!parsed.success) return fromZod(parsed.error);
  const { phone, token } = parsed.data;
  if (!(await rateLimit(`otp-verify:${clientIp()}:${phone}`, 6, 10 * MINUTE))) return fail(TOO_MANY);

  const { error } = await createClient().auth.verifyOtp({ phone, token, type: "sms" });
  if (error) return fail("That code is incorrect or has expired.");
  redirect(safeNext(next));
}

export async function signUp(input: unknown): Promise<ActionResult> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return fromZod(parsed.error);
  const { email, password, fullName } = parsed.data;
  if (!(await rateLimit(`signup:${clientIp()}`, 5, 60 * MINUTE))) return fail(TOO_MANY);

  const { data, error } = await createClient().auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName }, emailRedirectTo: callbackUrl("/go") },
  });
  if (error) {
    console.error("[auth] signup", error.message);
    return fail(/password/i.test(error.message) ? error.message : "We couldn't create your account. Please try again.");
  }
  if (data.session) redirect("/go");
  // Same response whether or not the email already exists (avoids account enumeration).
  return { ok: true, message: `Check ${email} for a link to confirm your account.` };
}

export async function requestPasswordReset(input: unknown): Promise<ActionResult> {
  const parsed = forgotSchema.safeParse(input);
  if (!parsed.success) return fromZod(parsed.error);
  const { email } = parsed.data;
  if (!(await rateLimit(`reset:${clientIp()}:${email}`, 3, 30 * MINUTE))) return fail(TOO_MANY);

  const { error } = await createClient().auth.resetPasswordForEmail(email, { redirectTo: callbackUrl("/reset-password") });
  if (error) console.error("[auth] reset", error.message);
  return { ok: true, message: "If an account exists for that email, a reset link is on its way." };
}

export async function updatePassword(input: unknown): Promise<ActionResult> {
  const parsed = resetSchema.safeParse(input);
  if (!parsed.success) return fromZod(parsed.error);
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("Your reset link has expired. Request a new one.");
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return fail(error.message);
  redirect("/go");
}

export async function signOut() {
  await createClient().auth.signOut();
  cookies().delete(ACTIVE_SOCIETY_COOKIE);
  redirect("/login");
}

export async function switchSociety(societyId: string, next?: string): Promise<void> {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  if (!ctx.memberships.some((m) => m.society_id === societyId)) redirect("/select-society");
  cookies().set(ACTIVE_SOCIETY_COOKIE, societyId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  });
  revalidatePath("/", "layout");
  redirect(safeNext(next));
}

/** Picks up roster entries (resident / technician) added after the user signed up. */
export async function claimMemberships(): Promise<ActionResult<number>> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("claim_my_memberships");
  if (error) return fail("We couldn't check your society listing right now.");
  revalidatePath("/", "layout");
  const n = Number(data ?? 0);
  return n > 0 ? { ok: true, data: n } : { ok: true, data: 0, message: "We couldn't find you on a society roster yet." };
}
