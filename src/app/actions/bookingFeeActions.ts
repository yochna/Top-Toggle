"use server";

import { getAdminSupabaseClient } from "@/lib/supabase/server";
import { verifyAdminSession } from "@/lib/auth/adminAuth";
import { verifyProSession } from "@/lib/auth/proAuth";
import { hasCustomerAccess } from "@/lib/auth/customerAccess";
import { rateLimit, getClientKey, getClientIp } from "@/lib/rateLimit";
import { isUuid } from "@/lib/security/helpers";
import { UPI_ID_PATTERN, UPI_REF_PATTERN, PLATFORM_FEE } from "@/lib/jobs/fees";
import { SITE_CONFIG } from "@/config/site";

export type BookingFeeStatus = "recorded" | "submitted" | "paid" | "waived";

export interface CustomerBookingFee {
  status: BookingFeeStatus;
  amount: number;
  upiId: string;
  merchantName: string;
  upiRef?: string | null;
}

/** What the customer needs to pay the ₹50 booking fee. No split details are exposed. */
export async function fetchCustomerBookingFeeAction(
  jobId: string
): Promise<{ success: boolean; fee?: CustomerBookingFee | null; error?: string }> {
  try {
    if (!isUuid(jobId) || !(await hasCustomerAccess(jobId))) {
      return { success: false, error: "Verify your booking first." };
    }
    const supabase = getAdminSupabaseClient();
    const { data, error } = await (supabase.from("platform_fee") as any)
      .select("status, amount, upi_ref_no")
      .eq("job_id", jobId)
      .maybeSingle();
    if (error) return { success: true, fee: null };
    if (!data) return { success: true, fee: null };
    const row = data as any;
    return {
      success: true,
      fee: {
        status: row.status,
        amount: Number(row.amount) || PLATFORM_FEE,
        upiId: SITE_CONFIG.payments.upiId,
        merchantName: SITE_CONFIG.payments.merchantName,
        upiRef: row.upi_ref_no || null,
      },
    };
  } catch {
    return { success: true, fee: null };
  }
}

/** Customer says they paid the booking fee and gives the 12-digit UPI reference. */
export async function submitBookingFeePaymentAction(
  jobId: string,
  upiRef: string
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!isUuid(jobId) || !(await hasCustomerAccess(jobId))) {
      return { success: false, error: "Verify your booking first." };
    }
    const ref = (upiRef || "").replace(/\s/g, "");
    if (!UPI_REF_PATTERN.test(ref)) {
      return { success: false, error: "Enter the 12-digit UPI reference (UTR) shown in your payment app." };
    }

    const rl = await rateLimit(getClientKey("fee_submit", getClientIp(), jobId), 6, 30 * 60 * 1000);
    if (!rl.ok) return { success: false, error: "Too many attempts. Please try again in a few minutes." };

    const supabase = getAdminSupabaseClient();
    const { data: fee } = await (supabase.from("platform_fee") as any)
      .select("id, status")
      .eq("job_id", jobId)
      .maybeSingle();
    if (!fee) return { success: false, error: "No booking fee is due yet. A technician has not accepted this request." };
    const row = fee as any;
    if (row.status === "paid" || row.status === "waived") return { success: true };

    const { error } = await (supabase.from("platform_fee") as any)
      .update({ status: "submitted", upi_ref_no: ref, submitted_at: new Date().toISOString() })
      .eq("id", row.id)
      .in("status", ["recorded", "submitted"]);

    if (error) {
      if ((error as any).code === "23505") {
        return { success: false, error: "That UPI reference has already been used for another booking." };
      }
      return { success: false, error: "Couldn't save your payment details. Please try again." };
    }
    return { success: true };
  } catch {
    return { success: false, error: "Couldn't save your payment details. Please try again." };
  }
}

// ---------------------------------------------------------------------------
// Operator: verify the fee arrived, then pay the technician's share by hand
// ---------------------------------------------------------------------------

export interface AdminFeeRow {
  id: string;
  job_id: string;
  status: BookingFeeStatus;
  amount: number;
  pro_amount: number;
  platform_amount: number;
  upi_ref_no: string | null;
  submitted_at: string | null;
  paid_at: string | null;
  pro_payout_status: "pending" | "paid";
  pro_payout_ref: string | null;
  pro_payout_at: string | null;
  created_at: string;
  service?: string;
  customer_name?: string;
  customer_phone?: string;
  pro_name?: string;
  pro_phone?: string;
  pro_upi_id?: string | null;
}

async function requireAdmin() {
  const auth = await verifyAdminSession();
  if (!auth.authenticated) return { ok: false as const, error: auth.error || "Operator login required." };
  return { ok: true as const };
}

export async function fetchAdminBookingFeesAction(): Promise<{ success: boolean; rows: AdminFeeRow[]; error?: string }> {
  try {
    const a = await requireAdmin();
    if (!a.ok) return { success: false, rows: [], error: a.error };
    const supabase = getAdminSupabaseClient();
    const { data, error } = await (supabase.from("platform_fee") as any)
      .select(`
        id, job_id, status, amount, pro_amount, platform_amount, upi_ref_no, submitted_at, paid_at,
        pro_payout_status, pro_payout_ref, pro_payout_at, created_at,
        job:job_id ( service, customer:customer_id ( name, phone ) ),
        pro:pro_id ( name, phone, bank_upi_id )
      `)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) return { success: false, rows: [], error: "Could not load booking fees. Has the latest migration been run?" };
    const rows: AdminFeeRow[] = ((data || []) as any[]).map((r) => ({
      id: r.id,
      job_id: r.job_id,
      status: r.status,
      amount: Number(r.amount),
      pro_amount: Number(r.pro_amount),
      platform_amount: Number(r.platform_amount),
      upi_ref_no: r.upi_ref_no,
      submitted_at: r.submitted_at,
      paid_at: r.paid_at,
      pro_payout_status: r.pro_payout_status || "pending",
      pro_payout_ref: r.pro_payout_ref,
      pro_payout_at: r.pro_payout_at,
      created_at: r.created_at,
      service: r.job?.service,
      customer_name: r.job?.customer?.name,
      customer_phone: r.job?.customer?.phone,
      pro_name: r.pro?.name,
      pro_phone: r.pro?.phone,
      pro_upi_id: r.pro?.bank_upi_id || null,
    }));
    return { success: true, rows };
  } catch {
    return { success: false, rows: [], error: "Could not load booking fees." };
  }
}

/** The ₹50 has arrived in the business account. */
export async function verifyBookingFeeAction(feeId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const a = await requireAdmin();
    if (!a.ok) return { success: false, error: a.error };
    if (!isUuid(feeId)) return { success: false, error: "Invalid fee." };
    const supabase = getAdminSupabaseClient();
    const { error } = await (supabase.from("platform_fee") as any)
      .update({ status: "paid", paid_at: new Date().toISOString(), verified_at: new Date().toISOString() })
      .eq("id", feeId)
      .in("status", ["recorded", "submitted"]);
    return error ? { success: false, error: "Could not confirm this payment." } : { success: true };
  } catch {
    return { success: false, error: "Could not confirm this payment." };
  }
}

/** Records that the technician's share was paid out manually. */
export async function markProPayoutAction(feeId: string, reference: string): Promise<{ success: boolean; error?: string }> {
  try {
    const a = await requireAdmin();
    if (!a.ok) return { success: false, error: a.error };
    if (!isUuid(feeId)) return { success: false, error: "Invalid fee." };
    const supabase = getAdminSupabaseClient();
    const { data: fee } = await (supabase.from("platform_fee") as any).select("status").eq("id", feeId).maybeSingle();
    if (!fee || (fee as any).status !== "paid") {
      return { success: false, error: "Confirm the customer's ₹50 has arrived before paying the technician." };
    }
    const { error } = await (supabase.from("platform_fee") as any)
      .update({
        pro_payout_status: "paid",
        pro_payout_ref: (reference || "").trim().slice(0, 60) || null,
        pro_payout_at: new Date().toISOString(),
      })
      .eq("id", feeId);
    return error ? { success: false, error: "Could not record the payout." } : { success: true };
  } catch {
    return { success: false, error: "Could not record the payout." };
  }
}

export async function waiveBookingFeeAction(feeId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const a = await requireAdmin();
    if (!a.ok) return { success: false, error: a.error };
    if (!isUuid(feeId)) return { success: false, error: "Invalid fee." };
    const supabase = getAdminSupabaseClient();
    const { error } = await (supabase.from("platform_fee") as any)
      .update({ status: "waived", pro_payout_status: "paid", pro_payout_ref: "waived" })
      .eq("id", feeId)
      .in("status", ["recorded", "submitted"]);
    return error ? { success: false, error: "Could not waive this fee." } : { success: true };
  } catch {
    return { success: false, error: "Could not waive this fee." };
  }
}

// ---------------------------------------------------------------------------
// Technician: own UPI ID (used for the repair-bill QR) and fee status
// ---------------------------------------------------------------------------

export async function fetchProUpiIdAction(): Promise<{ success: boolean; upiId?: string | null }> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro) return { success: false };
    const supabase = getAdminSupabaseClient();
    const { data } = await (supabase.from("pro") as any).select("bank_upi_id").eq("id", auth.pro.proId).maybeSingle();
    return { success: true, upiId: (data as any)?.bank_upi_id || null };
  } catch {
    return { success: false };
  }
}

export async function saveProUpiIdAction(upiId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro) return { success: false, error: "Technician login required." };
    const id = (upiId || "").trim();
    if (!UPI_ID_PATTERN.test(id)) return { success: false, error: "Enter a valid UPI ID, like name@okhdfcbank." };
    const supabase = getAdminSupabaseClient();
    const { error } = await (supabase.from("pro") as any).update({ bank_upi_id: id }).eq("id", auth.pro.proId);
    return error ? { success: false, error: "Could not save your UPI ID." } : { success: true };
  } catch {
    return { success: false, error: "Could not save your UPI ID." };
  }
}

/** Fee state for a technician's own job, with no customer payment details. */
export async function fetchProJobFeeStatusAction(
  jobId: string
): Promise<{ success: boolean; status?: BookingFeeStatus | null }> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro || !isUuid(jobId)) return { success: false };
    const supabase = getAdminSupabaseClient();
    const { data: job } = await (supabase.from("job") as any).select("pro_id").eq("id", jobId).maybeSingle();
    if (!job || (job as any).pro_id !== auth.pro.proId) return { success: false };
    const { data } = await (supabase.from("platform_fee") as any).select("status").eq("job_id", jobId).maybeSingle();
    return { success: true, status: ((data as any)?.status as BookingFeeStatus) || null };
  } catch {
    return { success: false };
  }
}
