"use server";

import { createAdminSession, destroyAdminSession, verifyAdminSession } from "@/lib/auth/adminAuth";
import { createClient } from "@supabase/supabase-js";
import { createHash } from "crypto";
import { rateLimit, getClientKey, getClientIp } from "@/lib/rateLimit";
import { isAdminEmailAllowed, parseAllowlist, safeEqual } from "@/lib/security/helpers";
import { SITE_CONFIG } from "@/config/site";

export interface AuthActionResult {
  success: boolean;
  email?: string;
  role?: string;
  error?: string;
  message?: string;
}

function getSupabaseAuthClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (
    !supabaseUrl ||
    !anonKey ||
    supabaseUrl.includes("placeholder") ||
    supabaseUrl.includes("your-project")
  ) {
    return null;
  }

  return createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** Sends a Supabase Auth recovery link to an allow-listed operator email. */
export async function adminForgotPasswordAction(
  _prevState: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  try {
    const email = (formData.get("email") as string)?.trim().toLowerCase();
    if (!email) return { success: false, error: "Enter your operator email address." };

    const ip = getClientIp();
    const rlIp = await rateLimit(getClientKey("admin_forgot_ip", ip), 8, 60 * 60 * 1000);
    const rlEmail = await rateLimit(
      getClientKey("admin_forgot_email", email),
      3,
      15 * 60 * 1000
    );
    if (!rlIp.ok || !rlEmail.ok) {
      return {
        success: false,
        error: `Too many requests. Try again in ${Math.ceil(
          Math.max(rlIp.retryAfterSec, rlEmail.retryAfterSec) / 60
        )} minutes.`,
      };
    }

    const authClient = getSupabaseAuthClient();
    if (!authClient) {
      return {
        success: false,
        error:
          "This deployment uses a single owner-managed operator password. Ask the project owner to rotate ADMIN_PASSWORD in Vercel, then sign in with the new password.",
      };
    }

    const allowlist = parseAllowlist(process.env.ADMIN_EMAILS);
    if (allowlist.length === 0) {
      return {
        success: false,
        error: "Operator access is not configured. Set ADMIN_EMAILS in environment variables.",
      };
    }

    // Always give the same neutral answer, whether or not the email is an operator.
    if (!isAdminEmailAllowed(email, allowlist)) {
      return {
        success: true,
        message: "If this email belongs to an operator account, a reset link has been sent.",
      };
    }

    const redirectTo = `${SITE_CONFIG.APP_URL.replace(/\/+$/, "")}/admin/reset-password`;
    const { error } = await authClient.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) {
      console.error("adminForgotPasswordAction failed:", error.message);
      return {
        success: false,
        error: "Couldn't send the reset email right now. Please try again shortly.",
      };
    }

    return {
      success: true,
      message: "If this email belongs to an operator account, a reset link has been sent. Check your inbox.",
    };
  } catch {
    return { success: false, error: "Couldn't request a reset right now. Please try again." };
  }
}

/** Completes a Supabase Auth recovery link by setting a new operator password. */
export async function adminSetPasswordAction(
  _prevState: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  try {
    const accessToken = (formData.get("access_token") as string) || "";
    const refreshToken = (formData.get("refresh_token") as string) || "";
    const password = (formData.get("password") as string) || "";
    const confirmPassword = (formData.get("confirm_password") as string) || "";

    if (!accessToken || !refreshToken) {
      return { success: false, error: "This reset link is invalid or has expired. Request a new one." };
    }
    if (password.length < 8) {
      return { success: false, error: "Use at least 8 characters for the new password." };
    }
    if (password !== confirmPassword) {
      return { success: false, error: "The passwords do not match." };
    }

    const tokenKey = createHash("sha256").update(accessToken).digest("hex").slice(0, 24);
    const rl = await rateLimit(getClientKey("admin_reset", tokenKey), 6, 60 * 60 * 1000);
    if (!rl.ok) {
      return {
        success: false,
        error: `Too many attempts. Try again in ${Math.ceil(rl.retryAfterSec / 60)} minutes.`,
      };
    }

    const authClient = getSupabaseAuthClient();
    if (!authClient) {
      return {
        success: false,
        error: "Password reset is not configured for this deployment.",
      };
    }

    const allowlist = parseAllowlist(process.env.ADMIN_EMAILS);
    if (allowlist.length === 0) {
      return {
        success: false,
        error: "Operator access is not configured. Set ADMIN_EMAILS in environment variables.",
      };
    }

    const { data, error: sessionError } = await authClient.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (sessionError || !data?.user?.email) {
      return { success: false, error: "This reset link is invalid or has expired. Request a new one." };
    }
    if (!isAdminEmailAllowed(data.user.email, allowlist)) {
      return { success: false, error: "This account is not an operator account." };
    }

    const { error } = await authClient.auth.updateUser({ password });
    if (error) {
      console.error("adminSetPasswordAction failed:", error.message);
      return { success: false, error: "Couldn't update the password. Request a new reset link." };
    }

    await authClient.auth.signOut();
    return { success: true, message: "Password updated. Sign in with your new password." };
  } catch {
    return { success: false, error: "Couldn't update the password right now. Please try again." };
  }
}

export async function adminLoginAction(
  prevState: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  try {
    const email = (formData.get("email") as string)?.trim().toLowerCase();
    const password = (formData.get("password") as string)?.trim();
    const ip = getClientIp();
    const rl = await rateLimit(getClientKey("admin_login", ip, email), 8, 15 * 60 * 1000);
    // Per-account cap as well, so rotating IPs does not allow unlimited guesses.
    const rlAccount = await rateLimit(getClientKey("admin_login_acct", email), 15, 60 * 60 * 1000);
    if (!rl.ok || !rlAccount.ok) {
      return {
        success: false,
        error: `Too many login attempts. Try again in ${Math.max(rl.retryAfterSec, rlAccount.retryAfterSec)} seconds.`,
      };
    }

    if (!email || !password) {
      return {
        success: false,
        error: "Please enter both operator email and password.",
      };
    }

    // 1. If live Supabase credentials configured, authenticate via Supabase Auth,
    //    then require the email to be on the ADMIN_EMAILS allow-list. Without the
    //    allow-list, ANY Supabase Auth user (e.g. from open sign-up) could become admin.
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (supabaseUrl && anonKey && !supabaseUrl.includes("placeholder") && !supabaseUrl.includes("your-project")) {
      const allowlist = parseAllowlist(process.env.ADMIN_EMAILS);
      if (allowlist.length === 0) {
        return {
          success: false,
          error: "Operator access is not configured. Set ADMIN_EMAILS in environment variables.",
        };
      }

      const authClient = createClient(supabaseUrl, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { data, error: authError } = await authClient.auth.signInWithPassword({ email, password });

      const signedInEmail = data?.user?.email || "";
      if (authError || !data?.user || !isAdminEmailAllowed(signedInEmail, allowlist)) {
        // Same message for bad credentials and for "valid user but not an operator".
        return { success: false, error: "Invalid operator credentials." };
      }

      await createAdminSession(signedInEmail, "admin");
      return { success: true, email: signedInEmail, role: "admin" };
    }

    // 2. Operator password verification via environment variable
    const adminPassword = process.env.ADMIN_PASSWORD;
    if (!adminPassword) {
      return {
        success: false,
        error: "Admin password is not configured. Set ADMIN_PASSWORD in environment variables.",
      };
    }
    if (safeEqual(password, adminPassword)) {
      await createAdminSession(email, "dispatcher");
      return { success: true, email, role: "dispatcher" };
    }

    return {
      success: false,
      error: "Invalid email or password. Please verify operator credentials.",
    };
  } catch (err: any) {
    return {
      success: false,
      error: "Couldn't sign in right now. Please try again.",
    };
  }
}

export async function adminSignOutAction(): Promise<{ success: boolean }> {
  try {
    await destroyAdminSession();
    return { success: true };
  } catch {
    return { success: true };
  }
}

export async function checkAdminSessionAction(): Promise<{
  authenticated: boolean;
  email?: string;
  role?: string;
}> {
  const res = await verifyAdminSession();
  if (res.authenticated && res.user) {
    return {
      authenticated: true,
      email: res.user.email,
      role: res.user.role,
    };
  }
  return { authenticated: false };
}
