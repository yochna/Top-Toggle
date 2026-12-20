"use server";

import {
  createProSession,
  destroyProSession,
  verifyProSession,
  verifyProPin,
  hashProPin,
} from "@/lib/auth/proAuth";
import { getAdminSupabaseClient } from "@/lib/supabase/server";
import { Pro } from "@/types/database";
import { rateLimit, getClientKey, getClientIp } from "@/lib/rateLimit";
import { cleanPhone, pinProblem, safeEqual } from "@/lib/security/helpers";

export interface ProAuthActionResult {
  success: boolean;
  pro?: {
    id: string;
    name: string;
    phone: string;
    service: string;
  };
  error?: string;
  /** Confirmation text for registration/reset outcomes. */
  message?: string;
  /** True when the account exists but an admin has not approved it yet (no session issued). */
  pending?: boolean;
}

const PRO_COLUMNS = "id, name, phone, service, active, pin_hash, gate_list_status";

async function findProByPhone(supabase: ReturnType<typeof getAdminSupabaseClient>, cleanInputPhone: string) {
  const { data, error } = await supabase.from("pro").select(PRO_COLUMNS);
  if (error) throw new Error("pro lookup failed");
  return ((data || []) as any[]).find((p) => cleanPhone(p.phone) === cleanInputPhone) as
    | (Pro & { gate_list_status?: string | null })
    | undefined;
}

/**
 * Self-service PIN reset. A registered technician proves ownership of the
 * mobile number on file, chooses a new PIN, and signs in immediately.
 * No verification code or operator approval is required.
 */
export async function resetProPinAction(formData: FormData): Promise<ProAuthActionResult> {
  try {
    const ip = getClientIp();
    const phone = cleanPhone(((formData.get("phone") as string) || "").trim());
    const pin = ((formData.get("pin") as string) || "").trim();
    const confirmPin = ((formData.get("confirm_pin") as string) || "").trim();

    const [a, b, c] = await Promise.all([
      rateLimit(getClientKey("pro_reset", ip, phone), 8, 30 * 60 * 1000),
      rateLimit(getClientKey("pro_reset_phone", phone), 12, 60 * 60 * 1000),
      rateLimit(getClientKey("pro_reset_ip", ip), 25, 60 * 60 * 1000),
    ]);
    if (!a.ok || !b.ok || !c.ok) {
      const wait = Math.max(a.retryAfterSec, b.retryAfterSec, c.retryAfterSec);
      return {
        success: false,
        error: `Too many reset attempts. Try again in ${Math.ceil(wait / 60)} minutes.`,
      };
    }

    if (phone.length !== 10) return { success: false, error: "Enter a valid 10-digit mobile number." };
    const weak = pinProblem(pin);
    if (weak) return { success: false, error: weak };
    if (pin !== confirmPin) return { success: false, error: "The PINs do not match." };

    const supabase = getAdminSupabaseClient();
    const pro = await findProByPhone(supabase, phone);
    if (!pro) {
      return {
        success: false,
        error: "No technician account is registered with this mobile number.",
      };
    }

    const { error: updateError } = await (supabase.from("pro") as any)
      .update({ pin_hash: hashProPin(pin), pin_updated_at: new Date().toISOString() })
      .eq("id", pro.id);
    if (updateError) {
      return { success: false, error: "Couldn't reset PIN right now. Please try again." };
    }

    if (!pro.active) {
      return {
        success: true,
        pending: true,
        message: "PIN updated. Your account is still awaiting approval from Tap & Toggle dispatch.",
      };
    }

    await createProSession(pro as Pro);
    return {
      success: true,
      pro: { id: pro.id, name: pro.name, phone: pro.phone, service: pro.service },
    };
  } catch (err: any) {
    console.error("resetProPinAction failed:", err?.message);
    return { success: false, error: "Couldn't reset PIN right now. Please try again." };
  }
}

/**
 * Self-registration. The account is created INACTIVE and 'pending': it cannot
 * log in to take jobs, and dispatch never offers it work, until an admin has
 * vetted the technician (ID, police check) and activated it.
 */
export async function registerProAction(formData: FormData): Promise<ProAuthActionResult> {
  try {
    const ip = getClientIp();
    const phone = cleanPhone(((formData.get("phone") as string) || "").trim());
    const name = ((formData.get("name") as string) || "").trim().slice(0, 80);
    const service = ((formData.get("service") as string) || "").trim();
    const pin = ((formData.get("pin") as string) || "").trim();

    const [a, b] = await Promise.all([
      rateLimit(getClientKey("pro_register", ip, phone), 5, 30 * 60 * 1000),
      rateLimit(getClientKey("pro_register_ip", ip), 10, 60 * 60 * 1000),
    ]);
    if (!a.ok || !b.ok) {
      return { success: false, error: `Too many attempts. Try again in ${Math.ceil(Math.max(a.retryAfterSec, b.retryAfterSec) / 60)} minutes.` };
    }

    if (name.length < 2) return { success: false, error: "Enter your full name." };
    if (phone.length !== 10) return { success: false, error: "Enter a valid 10-digit mobile number." };
    if (service !== "plumbing" && service !== "electrical") return { success: false, error: "Select plumbing or electrical." };
    const weak = pinProblem(pin);
    if (weak) return { success: false, error: weak };

    const supabase = getAdminSupabaseClient();
    const { data: existing, error: existingError } = await supabase.from("pro").select("id, phone");
    if (existingError) return { success: false, error: "Couldn't register right now. Please try again." };
    if (((existing || []) as any[]).some((p) => cleanPhone(p.phone) === phone)) {
      return { success: false, error: "This number is already registered. Please sign in, or use “Forgot PIN”." };
    }

    const { error } = await (supabase.from("pro") as any).insert({
      name,
      phone,
      service,
      base_rate: service === "plumbing" ? 349 : 299,
      pin_hash: hashProPin(pin),
      pin_updated_at: new Date().toISOString(),
      active: false,
      accepting_requests: false,
      gate_list_status: "pending",
      health_score: 5.0,
      vetting_docs_ref: "Self-registered — pending admin vetting",
    });
    if (error) return { success: false, error: "Couldn't register right now. Please try again." };

    return {
      success: true,
      pending: true,
      message: "Thanks! Your details are submitted. Tap & Toggle dispatch will verify your ID and contact you before you can take jobs.",
    };
  } catch {
    return { success: false, error: "Couldn't register right now. Please try again." };
  }
}

export async function proLoginAction(
  prevState: ProAuthActionResult | null,
  formData: FormData
): Promise<ProAuthActionResult> {
  const bad: ProAuthActionResult = { success: false, error: "Incorrect mobile number or PIN." };
  try {
    const ip = getClientIp();
    const phone = cleanPhone(((formData.get("phone") as string) || "").trim());
    const pin = ((formData.get("pin") as string) || "").trim();

    // Three layers: this IP+number, the number from anywhere (stops IP rotation), and the IP overall.
    const [a, b, c] = await Promise.all([
      rateLimit(getClientKey("pro_login", ip, phone), 10, 15 * 60 * 1000),
      rateLimit(getClientKey("pro_login_phone", phone), 15, 15 * 60 * 1000),
      rateLimit(getClientKey("pro_login_ip", ip), 60, 15 * 60 * 1000),
    ]);
    if (!a.ok || !b.ok || !c.ok) {
      const wait = Math.max(a.retryAfterSec, b.retryAfterSec, c.retryAfterSec);
      return { success: false, error: `Too many login attempts. Try again in ${Math.ceil(wait / 60)} minutes.` };
    }

    if (!phone || !pin) return { success: false, error: "Please enter your 10-digit mobile number and PIN." };
    if (phone.length !== 10) return { success: false, error: "Please enter a valid 10-digit Indian phone number." };
    if (!/^\d{4,6}$/.test(pin)) return { success: false, error: "Security PIN must be 4 to 6 digits." };

    let matched: (Pro & { gate_list_status?: string | null }) | undefined;
    try {
      matched = await findProByPhone(getAdminSupabaseClient(), phone);
    } catch {
      return { success: false, error: "Couldn't verify technician records right now. Please try again." };
    }
    if (!matched) return bad;

    let pinValid = false;
    if (matched.pin_hash) {
      pinValid = verifyProPin(pin, matched.pin_hash);
    } else {
      const defaultPin = process.env.DEFAULT_PRO_PIN;
      pinValid = !!defaultPin && safeEqual(pin, defaultPin);
    }
    if (!pinValid) return bad;

    // Only after the PIN is right do we say anything about account status.
    if (!matched.active) {
      return {
        success: false,
        pending: matched.gate_list_status === "pending",
        error:
          matched.gate_list_status === "pending"
            ? "Your account is awaiting approval from Tap & Toggle dispatch. We'll contact you once verification is complete."
            : "Your technician account is currently inactive. Contact operations dispatch.",
      };
    }

    await createProSession(matched as Pro);
    return {
      success: true,
      pro: { id: matched.id, name: matched.name, phone: matched.phone, service: matched.service },
    };
  } catch {
    return { success: false, error: "Couldn't sign in right now. Please try again." };
  }
}

export async function proSignOutAction(): Promise<{ success: boolean }> {
  try {
    await destroyProSession();
    return { success: true };
  } catch {
    return { success: true };
  }
}

export async function checkProSessionAction(): Promise<{
  authenticated: boolean;
  pro?: { id: string; name: string; phone: string; service: string };
}> {
  const res = await verifyProSession();
  if (res.authenticated && res.pro) {
    return {
      authenticated: true,
      pro: { id: res.pro.proId, name: res.pro.name, phone: res.pro.phone, service: res.pro.service },
    };
  }
  return { authenticated: false };
}
