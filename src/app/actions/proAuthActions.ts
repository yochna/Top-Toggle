"use server";

import {
  createProSession,
  destroyProSession,
  verifyProSession,
  verifyProPin,
  hashProPin,
  getSigningSecret,
} from "@/lib/auth/proAuth";
import { getAdminSupabaseClient } from "@/lib/supabase/server";
import { Pro } from "@/types/database";
import { rateLimit, getClientKey, getClientIp } from "@/lib/rateLimit";
import { sendSms, isSmsConfigured } from "@/lib/sms";
import { sendWhatsAppTemplate, isWhatsAppConfigured } from "@/lib/whatsapp";
import { cleanPhone, generateOtp, hashOtp, pinProblem, safeEqual } from "@/lib/security/helpers";

export interface ProAuthActionResult {
  success: boolean;
  pro?: {
    id: string;
    name: string;
    phone: string;
    service: string;
  };
  error?: string;
  /** Neutral confirmation text (e.g. "code sent"). */
  message?: string;
  /** True when the account exists but an admin has not approved it yet (no session issued). */
  pending?: boolean;
  /** True when self-service reset is unavailable and dispatch must reset the PIN by hand. */
  manual?: boolean;
}

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const PRO_COLUMNS = "id, name, phone, service, active, pin_hash, gate_list_status";

function isProductionDeployment(): boolean {
  if (process.env.VERCEL_ENV) return process.env.VERCEL_ENV === "production";
  return process.env.NODE_ENV === "production";
}

async function findProByPhone(supabase: ReturnType<typeof getAdminSupabaseClient>, cleanInputPhone: string) {
  const { data, error } = await supabase.from("pro").select(PRO_COLUMNS);
  if (error) throw new Error("pro lookup failed");
  return ((data || []) as any[]).find((p) => cleanPhone(p.phone) === cleanInputPhone) as
    | (Pro & { gate_list_status?: string | null })
    | undefined;
}

/**
 * Step 1 of "Forgot PIN": send a one-time code by SMS to the number on file.
 * Always returns the same neutral message so numbers cannot be enumerated.
 */
export async function requestProPinResetAction(formData: FormData): Promise<ProAuthActionResult> {
  const neutral: ProAuthActionResult = {
    success: true,
    message: "If this number is registered, a 6-digit code has been sent by WhatsApp or SMS. It is valid for 10 minutes.",
  };
  try {
    const ip = getClientIp();
    const phone = cleanPhone(((formData.get("phone") as string) || "").trim());
    if (phone.length !== 10) return { success: false, error: "Enter a valid 10-digit mobile number." };

    // No code-sending channel (WhatsApp/SMS) is configured: send a request to dispatch instead.
    // The answer is identical for every number, so it reveals nothing about who is registered.
    if (!isSmsConfigured() && !isWhatsAppConfigured()) {
      const manual: ProAuthActionResult = {
        success: true,
        manual: true,
        message:
          "Your reset request has been sent to Tap & Toggle dispatch. They will contact you on your registered number with a temporary PIN.",
      };
      const [a, b] = await Promise.all([
        rateLimit(getClientKey("pro_reset_req", ip, phone), 3, 60 * 60 * 1000),
        rateLimit(getClientKey("pro_reset_req_ip", ip), 20, 60 * 60 * 1000),
      ]);
      if (!a.ok || !b.ok) {
        return { success: false, error: "Too many requests. Please wait a while, or call dispatch." };
      }
      const supabase = getAdminSupabaseClient();
      const pro = await findProByPhone(supabase, phone);
      if (pro) {
        const { data: open } = await (supabase.from("pro_reset_request") as any)
          .select("id")
          .eq("pro_id", pro.id)
          .eq("status", "pending")
          .limit(1);
        if (!open || (open as any[]).length === 0) {
          const { error } = await (supabase.from("pro_reset_request") as any).insert({ pro_id: pro.id });
          if (error) console.error("pro_reset_request insert failed:", error.message);
        }
      }
      return manual;
    }

    const [a, b, c] = await Promise.all([
      rateLimit(getClientKey("pro_otp_req", ip, phone), 3, 30 * 60 * 1000),
      rateLimit(getClientKey("pro_otp_req_phone", phone), 5, 60 * 60 * 1000),
      rateLimit(getClientKey("pro_otp_req_ip", ip), 15, 60 * 60 * 1000),
    ]);
    if (!a.ok || !b.ok || !c.ok) {
      const wait = Math.max(a.retryAfterSec, b.retryAfterSec, c.retryAfterSec);
      return { success: false, error: `Too many requests. Try again in ${Math.ceil(wait / 60)} minutes.` };
    }

    const supabase = getAdminSupabaseClient();
    const pro = await findProByPhone(supabase, phone);
    if (!pro) return neutral;

    const code = generateOtp();
    const codeHash = hashOtp(code, getSigningSecret(), pro.id);

    // Only the newest code is valid.
    await (supabase.from("pro_pin_reset") as any)
      .update({ consumed_at: new Date().toISOString() })
      .eq("pro_id", pro.id)
      .is("consumed_at", null);

    const { error: insertError } = await (supabase.from("pro_pin_reset") as any).insert({
      pro_id: pro.id,
      code_hash: codeHash,
      expires_at: new Date(Date.now() + OTP_TTL_MS).toISOString(),
    });
    if (insertError) {
      console.error("pro_pin_reset insert failed:", insertError.message);
      return { success: false, error: "Couldn't send a code right now. Please try again." };
    }

    // WhatsApp first (cheap, and technicians already use it), SMS as the fallback.
    let sms: { ok: boolean; error?: string } = { ok: false, error: "no channel configured" };
    if (isWhatsAppConfigured()) {
      sms = await sendWhatsAppTemplate({ toPhone: pro.phone, template: "tt_pin_code", params: [code] });
    }
    if (!sms.ok) {
      sms = await sendSms({
        toPhone: pro.phone,
        body: `Tap & Toggle: your PIN reset code is ${code}. Valid for 10 minutes. Never share it with anyone.`,
      });
    }

    if (!sms.ok) {
      if (!isProductionDeployment()) {
        // Local development only: surface the code in the server log.
        console.warn(`[dev only] PIN reset code for ${phone}: ${code} (SMS: ${sms.error || "not sent"})`);
        return neutral;
      }
      console.error("PIN reset SMS failed:", sms.error);
      return {
        success: false,
        error: "We couldn't send the code right now. Please contact Tap & Toggle dispatch to reset your PIN.",
      };
    }
    return neutral;
  } catch (err: any) {
    console.error("requestProPinResetAction failed:", err?.message);
    return { success: false, error: "Couldn't send a code right now. Please try again." };
  }
}

/** Step 2 of "Forgot PIN": verify the SMS code, then set the new PIN. */
export async function resetOwnProPinAction(formData: FormData): Promise<ProAuthActionResult> {
  const invalid: ProAuthActionResult = { success: false, error: "That code is invalid or has expired. Request a new one." };
  try {
    const ip = getClientIp();
    const phone = cleanPhone(((formData.get("phone") as string) || "").trim());
    const otp = ((formData.get("otp") as string) || "").trim();
    const pin = ((formData.get("pin") as string) || "").trim();

    const [a, b] = await Promise.all([
      rateLimit(getClientKey("pro_reset", ip, phone), 8, 30 * 60 * 1000),
      rateLimit(getClientKey("pro_reset_phone", phone), 12, 60 * 60 * 1000),
    ]);
    if (!a.ok || !b.ok) {
      return { success: false, error: `Too many attempts. Try again in ${Math.ceil(Math.max(a.retryAfterSec, b.retryAfterSec) / 60)} minutes.` };
    }

    if (phone.length !== 10) return { success: false, error: "Enter a valid 10-digit mobile number." };
    if (!/^\d{6}$/.test(otp)) return { success: false, error: "Enter the 6-digit code from the SMS." };
    const weak = pinProblem(pin);
    if (weak) return { success: false, error: weak };

    const supabase = getAdminSupabaseClient();
    const pro = await findProByPhone(supabase, phone);
    if (!pro) return invalid;

    const { data: rows } = await (supabase.from("pro_pin_reset") as any)
      .select("id, code_hash, expires_at, attempts")
      .eq("pro_id", pro.id)
      .is("consumed_at", null)
      .order("created_at", { ascending: false })
      .limit(1);
    const row = (rows || [])[0] as { id: string; code_hash: string; expires_at: string; attempts: number } | undefined;
    if (!row || new Date(row.expires_at).getTime() < Date.now() || row.attempts >= OTP_MAX_ATTEMPTS) {
      return invalid;
    }

    // Burn an attempt before comparing (optimistic lock stops parallel guesses sharing one attempt).
    const { data: bumped } = await (supabase.from("pro_pin_reset") as any)
      .update({ attempts: row.attempts + 1 })
      .eq("id", row.id)
      .eq("attempts", row.attempts)
      .select("id");
    if (!bumped || bumped.length === 0) return invalid;

    const expected = hashOtp(otp, getSigningSecret(), pro.id);
    if (!safeEqual(expected, row.code_hash)) return invalid;

    await (supabase.from("pro_pin_reset") as any)
      .update({ consumed_at: new Date().toISOString() })
      .eq("id", row.id);

    const { error: updateError } = await (supabase.from("pro") as any)
      .update({ pin_hash: hashProPin(pin), pin_updated_at: new Date().toISOString() })
      .eq("id", pro.id);
    if (updateError) return { success: false, error: "Couldn't reset PIN right now. Please try again." };

    if (!pro.active) {
      return {
        success: true,
        pending: true,
        message: "PIN updated. Your account is still awaiting approval from Tap & Toggle dispatch.",
      };
    }

    await createProSession(pro as Pro);
    return { success: true, pro: { id: pro.id, name: pro.name, phone: pro.phone, service: pro.service } };
  } catch (err: any) {
    console.error("resetOwnProPinAction failed:", err?.message);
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
