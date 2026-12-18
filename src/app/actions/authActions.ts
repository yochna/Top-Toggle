"use server";

import { createAdminSession, destroyAdminSession, verifyAdminSession } from "@/lib/auth/adminAuth";
import { createClient } from "@supabase/supabase-js";
import { rateLimit, getClientKey, getClientIp } from "@/lib/rateLimit";
import { isAdminEmailAllowed, parseAllowlist, safeEqual } from "@/lib/security/helpers";

/** True on a real production deployment (Vercel "production" env, or any prod build outside Vercel). */
function isProductionDeployment(): boolean {
  if (process.env.VERCEL_ENV) return process.env.VERCEL_ENV === "production";
  return process.env.NODE_ENV === "production";
}

export interface AuthActionResult {
  success: boolean;
  email?: string;
  role?: string;
  error?: string;
}

export async function adminLoginAction(
  prevState: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  try {
    const email = (formData.get("email") as string)?.trim().toLowerCase();
    const password = (formData.get("password") as string)?.trim();
    const isDemoMode = formData.get("demo") === "true";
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

    // Demo login never works on a production deployment, regardless of env vars.
    const allowDemo =
      !isProductionDeployment() &&
      (process.env.ALLOW_DEMO_LOGIN === "true" || process.env.NODE_ENV !== "production");

    if (isDemoMode) {
      if (!allowDemo) {
        return { success: false, error: "Demo mode is disabled." };
      }
      const demoEmail = email || "nibm_dispatcher@tapandtoggle.in";
      await createAdminSession(demoEmail, "dispatcher");
      return { success: true, email: demoEmail, role: "dispatcher" };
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
