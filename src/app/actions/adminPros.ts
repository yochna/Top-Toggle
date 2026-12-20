"use server";

import { getAdminSupabaseClient } from "@/lib/supabase/server";
import { verifyAdminSession } from "@/lib/auth/adminAuth";
import { hashProPin } from "@/lib/auth/proAuth";
import { generateStrongPin, pinProblem } from "@/lib/security/helpers";
import { Pro, ServiceType } from "@/types/database";

export async function fetchAdminProsAction(): Promise<{
  success: boolean;
  pros: Pro[];
  error?: string;
}> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) {
      return { success: false, pros: [], error: auth.error || "Unauthorized" };
    }

    const supabase = getAdminSupabaseClient();

    const { data: dbPros, error } = await supabase
      .from("pro")
      .select("*")
      .order("name", { ascending: true });

    if (error) {
      console.error("fetchAdminProsAction query failed:", error);
      return { success: false, pros: [], error: "Could not load technicians from the database. Please try again." };
    }

    return { success: true, pros: (dbPros || []) as Pro[] };
  } catch (err: any) {
    console.error("fetchAdminProsAction failed:", err);
    return { success: false, pros: [], error: "Could not load technicians from the database. Please try again." };
  }
}

export async function toggleProStatusAction(
  proId: string,
  active: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) {
      return { success: false, error: auth.error || "Unauthorized" };
    }

    const supabase = getAdminSupabaseClient();

    const update: Record<string, unknown> = { active };
    if (active) {
      // Activating a self-registered (pending) technician is the vetting sign-off.
      const { data: current } = await (supabase.from("pro") as any)
        .select("gate_list_status")
        .eq("id", proId)
        .maybeSingle();
      if ((current as any)?.gate_list_status === "pending") {
        update.gate_list_status = "approved";
        update.accepting_requests = true;
      }
    }
    const { error } = await (supabase.from("pro") as any)
      .update(update)
      .eq("id", proId);

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function addProAction(proData: {
  name: string;
  phone: string;
  service: ServiceType;
  base_rate: number;
  pin?: string;
  bank_upi_id?: string;
  vetting_docs_ref?: string;
}): Promise<{ success: boolean; pro?: Pro; error?: string }> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) {
      return { success: false, error: auth.error || "Unauthorized" };
    }

    const pinToSet = (proData.pin || "").trim();
    const weak = pinProblem(pinToSet);
    if (weak) return { success: false, error: weak };
    const pinHash = hashProPin(pinToSet);

    const supabase = getAdminSupabaseClient();

    const { data, error } = await (supabase.from("pro") as any)
      .insert({
        name: proData.name,
        phone: proData.phone,
        service: proData.service,
        base_rate: proData.base_rate,
        pin_hash: pinHash,
        pin_updated_at: new Date().toISOString(),
        bank_upi_id: proData.bank_upi_id || null,
        active: true,
        gate_list_status: "approved",
        health_score: 5.0,
        vetting_docs_ref: proData.vetting_docs_ref?.trim() || "Added by admin (vetting details not recorded)",
      })
      .select("*")
      .single();

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, pro: data as Pro };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function resetProPinAction(
  proId: string,
  newPin: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) {
      return { success: false, error: "Unauthorized" };
    }

    const weak = pinProblem((newPin || "").trim());
    if (weak) return { success: false, error: weak };

    const pinHash = hashProPin(newPin.trim());

    const supabase = getAdminSupabaseClient();

    const { error } = await (supabase.from("pro") as any)
      .update({
        pin_hash: pinHash,
        pin_updated_at: new Date().toISOString(),
      })
      .eq("id", proId);

    if (error) {
      return { success: false, error: error.message };
    }

    await (supabase.from("pro_reset_request") as any)
      .update({ status: "done", handled_at: new Date().toISOString() })
      .eq("pro_id", proId)
      .eq("status", "pending");

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}



/** Technicians who asked dispatch to reset their PIN (not yet handled). */
export async function fetchPinResetRequestsAction(): Promise<{
  success: boolean;
  proIds: string[];
  error?: string;
}> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) return { success: false, proIds: [], error: "Unauthorized" };
    const supabase = getAdminSupabaseClient();
    const { data, error } = await (supabase.from("pro_reset_request") as any)
      .select("pro_id")
      .eq("status", "pending");
    if (error) return { success: true, proIds: [] }; // table not created yet
    return { success: true, proIds: Array.from(new Set(((data || []) as any[]).map((r) => r.pro_id))) };
  } catch {
    return { success: true, proIds: [] };
  }
}

/**
 * Sets a random strong PIN, closes any pending reset request for the technician
 * and returns the PIN once so the operator can pass it on by phone or WhatsApp.
 */
export async function issueTemporaryPinAction(
  proId: string
): Promise<{ success: boolean; pin?: string; name?: string; phone?: string; error?: string }> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) return { success: false, error: "Unauthorized" };
    const supabase = getAdminSupabaseClient();

    const { data: pro } = await (supabase.from("pro") as any).select("id, name, phone").eq("id", proId).maybeSingle();
    if (!pro) return { success: false, error: "Technician not found." };

    const pin = generateStrongPin();
    const { error } = await (supabase.from("pro") as any)
      .update({ pin_hash: hashProPin(pin), pin_updated_at: new Date().toISOString() })
      .eq("id", proId);
    if (error) return { success: false, error: "Could not set the temporary PIN." };

    await (supabase.from("pro_reset_request") as any)
      .update({ status: "done", handled_at: new Date().toISOString() })
      .eq("pro_id", proId)
      .eq("status", "pending");

    return { success: true, pin, name: (pro as any).name, phone: (pro as any).phone };
  } catch {
    return { success: false, error: "Could not set the temporary PIN." };
  }
}
