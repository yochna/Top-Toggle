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
import { rateLimit, getClientKey } from "@/lib/rateLimit";
import { headers } from "next/headers";
import { sendSms } from "@/lib/sms";

export interface ProAuthActionResult {
  success: boolean;
  pro?: {
    id: string;
    name: string;
    phone: string;
    service: string;
  };
  error?: string;
}

function cleanPhone(phone: string): string {
  return phone.replace(/[^0-9]/g, "").slice(-10);
}

function generatePin(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export async function resetOwnProPinAction(formData: FormData): Promise<ProAuthActionResult> {
  try {
    const ip = headers().get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const rawPhone = ((formData.get("phone") as string) || "").trim();
    const pin = ((formData.get("pin") as string) || "").trim();
    const cleanInputPhone = cleanPhone(rawPhone);
    const rl = rateLimit(getClientKey("pro_reset_self", ip, cleanInputPhone), 5, 30 * 60 * 1000);
    if (!rl.ok) {
      return { success: false, error: `Too many attempts. Try again in ${rl.retryAfterSec} seconds.` };
    }
    if (cleanInputPhone.length !== 10) return { success: false, error: "Enter a valid 10-digit mobile number." };
    if (!/^\d{4,6}$/.test(pin)) return { success: false, error: "PIN must be 4 to 6 digits." };

    const supabase = getAdminSupabaseClient();
    const { data, error } = await supabase.from("pro").select("*").eq("active", true);
    if (error) return { success: false, error: "Couldn't reset PIN right now. Please try again." };

    const matched = ((data || []) as any[]).find((p) => cleanPhone(p.phone) === cleanInputPhone) as Pro | undefined;
    if (!matched) {
      return { success: false, error: "Number not found. Please register first." };
    }

    const pinHash = hashProPin(pin);
    const { error: updateError } = await (supabase.from("pro") as any)
      .update({ pin_hash: pinHash, pin_updated_at: new Date().toISOString() })
      .eq("id", matched.id);
    if (updateError) return { success: false, error: "Couldn't reset PIN right now. Please try again." };

    await createProSession(matched);
    return { success: true, pro: { id: matched.id, name: matched.name, phone: matched.phone, service: matched.service } };
  } catch {
    return { success: false, error: "Couldn't reset PIN right now. Please try again." };
  }
}

export async function registerProAction(formData: FormData): Promise<ProAuthActionResult> {
  try {
    const ip = headers().get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const rawPhone = ((formData.get("phone") as string) || "").trim();
    const name = ((formData.get("name") as string) || "").trim();
    const service = ((formData.get("service") as string) || "").trim();
    const pin = ((formData.get("pin") as string) || "").trim();
    const cleanInputPhone = cleanPhone(rawPhone);
    const rl = rateLimit(getClientKey("pro_register", ip, cleanInputPhone), 5, 30 * 60 * 1000);
    if (!rl.ok) {
      return { success: false, error: `Too many attempts. Try again in ${rl.retryAfterSec} seconds.` };
    }

    if (name.length < 2) return { success: false, error: "Enter your full name." };
    if (cleanInputPhone.length !== 10) return { success: false, error: "Enter a valid 10-digit mobile number." };
    if (service !== "plumbing" && service !== "electrical") return { success: false, error: "Select plumbing or electrical." };
    if (!/^\d{4,6}$/.test(pin)) return { success: false, error: "PIN must be 4 to 6 digits." };

    const supabase = getAdminSupabaseClient();
    const { data: existing, error: existingError } = await supabase.from("pro").select("*");
    if (existingError) {
      return { success: false, error: "Couldn't register right now. Please try again." };
    }
    const found = ((existing || []) as any[]).find((p) => cleanPhone(p.phone) === cleanInputPhone) as Pro | undefined;
    if (found) {
      return { success: false, error: "This number is already registered. Please sign in with your PIN." };
    }

    const pinHash = hashProPin(pin);
    const { data, error } = await (supabase.from("pro") as any)
      .insert({
        name,
        phone: cleanInputPhone,
        service,
        base_rate: service === "plumbing" ? 349 : 299,
        pin_hash: pinHash,
        pin_updated_at: new Date().toISOString(),
        active: true,
        gate_list_status: "approved",
        health_score: 5.0,
        vetting_docs_ref: "Self-registered technician",
      })
      .select("*")
      .single();

    if (error || !data) {
      return { success: false, error: "Couldn't register right now. Please try again." };
    }

    const pro = data as Pro;
    await createProSession(pro);
    return {
      success: true,
      pro: { id: pro.id, name: pro.name, phone: pro.phone, service: pro.service },
    };
  } catch {
    return { success: false, error: "Couldn't register right now. Please try again." };
  }
}

export async function proLoginAction(
  prevState: ProAuthActionResult | null,
  formData: FormData
): Promise<ProAuthActionResult> {
  try {
    const rawPhone = (formData.get("phone") as string)?.trim();
    const pin = (formData.get("pin") as string)?.trim();
    const isDemo = formData.get("demo") === "true";
    const ip = headers().get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const rl = rateLimit(getClientKey("pro_login", ip, rawPhone), 10, 15 * 60 * 1000);
    if (!rl.ok) {
      return { success: false, error: `Too many login attempts. Try again in ${rl.retryAfterSec} seconds.` };
    }
    const allowDemo = process.env.ALLOW_DEMO_LOGIN === "true" || process.env.NODE_ENV !== "production";

    if (isDemo) {
      if (!allowDemo) return { success: false, error: "Demo mode is disabled." };
      try {
        const supabase = getAdminSupabaseClient();
        const { data: foundPros } = await supabase
          .from("pro")
          .select("*")
          .or(`name.ilike.%Ramesh Shinde%,phone.ilike.%9822011111%`);
        const demoPro = (foundPros?.[0]) as Pro | undefined;
        if (!demoPro) {
          return { success: false, error: "Demo technician is not configured in the database. Please contact operations dispatch." };
        }
        await createProSession(demoPro);
        return {
          success: true,
          pro: { id: demoPro.id, name: demoPro.name, phone: demoPro.phone, service: demoPro.service },
        };
      } catch {
        return { success: false, error: "Couldn't sign in right now. Please try again." };
      }
    }

    if (!rawPhone || !pin) {
      return { success: false, error: "Please enter your 10-digit mobile number and PIN." };
    }

    const cleanInputPhone = cleanPhone(rawPhone);
    if (cleanInputPhone.length !== 10) {
      return { success: false, error: "Please enter a valid 10-digit Indian phone number." };
    }

    if (pin.length < 4 || pin.length > 6) {
      return { success: false, error: "Security PIN must be 4 to 6 digits." };
    }

    let matchedPro: Pro | null = null;
    try {
      const supabase = getAdminSupabaseClient();
      const { data, error } = await supabase.from("pro").select("*").eq("active", true);
      if (error) {
        return { success: false, error: "Couldn't verify technician records right now. Please try again." };
      }
      const found = (data || []).find(
        (p: any) => cleanPhone(p.phone) === cleanInputPhone
      ) as Pro | undefined;
      matchedPro = found || null;
    } catch {
      return { success: false, error: "Couldn't verify technician records right now. Please try again." };
    }

    if (!matchedPro) {
      return { success: false, error: "Mobile number not recognized. Only verified technicians registered by Tap & Toggle dispatch can log in." };
    }

    if (!matchedPro.active) {
      return { success: false, error: "Your technician account is currently inactive. Contact operations dispatch." };
    }

    let pinValid = false;
    if (matchedPro.pin_hash) {
      pinValid = verifyProPin(pin, matchedPro.pin_hash);
    } else {
      const defaultPin = process.env.DEFAULT_PRO_PIN;
      pinValid = !!defaultPin && pin === defaultPin;
    }

    if (!pinValid) {
      return { success: false, error: "Incorrect PIN. Use 'Get PIN by SMS' to receive a new PIN." };
    }

    await createProSession(matchedPro);

    return {
      success: true,
      pro: { id: matchedPro.id, name: matchedPro.name, phone: matchedPro.phone, service: matchedPro.service },
    };
  } catch (err: any) {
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
