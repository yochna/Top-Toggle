"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { fail, fromZod, type ActionResult } from "@/lib/actions";
import { safeNext } from "@/lib/validation/common";
import { authHref, forSociety } from "@/lib/auth/society-entry";
import { PASSWORD_CHANGE_WINDOW, secondsSinceSignIn } from "@/lib/auth/recent";
import {
  forgotSchema,
  magicLinkSchema,
  phoneOtpSchema,
  resetSchema,
  signInSchema,
  signUpSchema,
  verifyOtpSchema,
} from "@/lib/validation/auth";

const TOO_MANY = "Too many attempts. Please wait a few minutes and try again.";
const MINUTE = 60_000;

/** Every limit must hold: one for this person on this network, one for each alone. */
async function allowed(...limits: [key: string, limit: number, minutes: number][]) {
  const results = await Promise.all(limits.map(([key, limit, minutes]) => rateLimit(key, limit, minutes * MINUTE)));
  return results.every(Boolean);
}

function callbackUrl(next: string) {
  return `${publicEnv.appUrl()}/auth/callback?next=${encodeURIComponent(safeNext(next))}`;
}

export async function signInWithPassword(input: unknown, next?: string): Promise<ActionResult> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) return fromZod(parsed.error);
  const { email, password } = parsed.data;
  const ip = await clientIp();
  // The per-email limit is high so that a stranger can't easily lock someone out.
  if (!(await allowed([`login:${ip}:${email}`, 8, 10], [`login-ip:${ip}`, 60, 10], [`login-email:${email}`, 50, 60]))) return fail(TOO_MANY);

  const { error } = await (await createClient()).auth.signInWithPassword({ email, password });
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
  const ip = await clientIp();
  if (!(await allowed([`magic:${ip}:${email}`, 4, 10], [`mail-ip:${ip}`, 20, 60], [`mail-to:${email}`, 8, 60]))) return fail(TOO_MANY);

  const { error } = await (await createClient()).auth.signInWithOtp({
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
  const ip = await clientIp();
  // Every SMS costs money: cap the network and the number as well.
  if (!(await allowed([`otp:${ip}:${phone}`, 3, 10], [`otp-ip:${ip}`, 10, 60], [`otp-to:${phone}`, 6, 60]))) return fail(TOO_MANY);

  const { error } = await (await createClient()).auth.signInWithOtp({ phone, options: { shouldCreateUser: true } });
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
  if (!(await allowed([`otp-verify:${await clientIp()}:${phone}`, 6, 10], [`otp-verify-to:${phone}`, 15, 60]))) return fail(TOO_MANY);

  const { error } = await (await createClient()).auth.verifyOtp({ phone, token, type: "sms" });
  if (error) return fail("That code is incorrect or has expired.");
  redirect(safeNext(next));
}

export async function signUp(input: unknown, next?: string): Promise<ActionResult> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return fromZod(parsed.error);
  const { email, password, fullName } = parsed.data;
  const home = forSociety(next) ? safeNext(next) : "/go";
  const ip = await clientIp();
  if (!(await allowed([`signup:${ip}`, 5, 60], [`mail-to:${email}`, 8, 60]))) return fail(TOO_MANY);

  const { data, error } = await (await createClient()).auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName }, emailRedirectTo: callbackUrl(home) },
  });
  if (error) {
    console.error("[auth] signup", error.message);
    // With email confirmation off, Supabase reports existing accounts directly.
    if (/already (registered|exists)/i.test(error.message) || error.code === "user_already_exists") {
      return fail("An account with this email already exists. Sign in instead, or use “Forgot password” to set a new one.");
    }
    return fail(/password/i.test(error.message) ? error.message : "We couldn't create your account. Please try again.");
  }
  if (data.session) redirect(home);
  // Same response whether or not the email already exists (avoids account enumeration).
  return { ok: true, message: `Check ${email} for a link to confirm your account.` };
}

export async function requestPasswordReset(input: unknown, next?: string): Promise<ActionResult> {
  const parsed = forgotSchema.safeParse(input);
  if (!parsed.success) return fromZod(parsed.error);
  const { email } = parsed.data;
  const ip = await clientIp();
  if (!(await allowed([`reset:${ip}:${email}`, 3, 30], [`mail-ip:${ip}`, 20, 60], [`mail-to:${email}`, 8, 60]))) return fail(TOO_MANY);

  const { error } = await (await createClient()).auth.resetPasswordForEmail(email, { redirectTo: callbackUrl(authHref("/reset-password", next)) });
  if (error) console.error("[auth] reset", error.message);
  return { ok: true, message: "If an account exists for that email, a reset link is on its way." };
}

export async function updatePassword(input: unknown, next?: string): Promise<ActionResult> {
  const parsed = resetSchema.safeParse(input);
  if (!parsed.success) return fromZod(parsed.error);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: { session } } = await supabase.auth.getSession();
  // Someone who finds a phone unlocked must not be able to take the account.
  if (!user || !session || secondsSinceSignIn(session.access_token) > PASSWORD_CHANGE_WINDOW) {
    return fail("Your reset link has expired. Request a new one from “Forgot password”.");
  }
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    console.error("[auth] update password", error.code ?? error.message);
    return fail(/password/i.test(error.message) ? error.message : "We couldn't change your password. Please try again.");
  }
  // Anyone else signed in with the old password is signed out.
  await supabase.auth.signOut({ scope: "others" });
  redirect(forSociety(next) ? safeNext(next) : "/go");
}

/** From the "not a staff account" page: sign out, then come back to the console after signing in. */
export async function switchAccount() {
  await (await createClient()).auth.signOut();
  redirect("/login?next=/admin");
}

/** The same for Society Admin Login. */
export async function switchToSocietyAccount() {
  await (await createClient()).auth.signOut();
  redirect("/login?next=/society");
}

export async function signOut() {
  await (await createClient()).auth.signOut();
  redirect("/login");
}
