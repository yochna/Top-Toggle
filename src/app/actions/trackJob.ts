"use server";

import { getAdminSupabaseClient } from "@/lib/supabase/server";
import { JobStatus, ServiceType, JobPhoto, JobNotification, PlatformFee } from "@/types/database";
import { getJobPhotos } from "@/lib/storage/jobPhotos";
import { isCancellable, getStepIndex } from "@/lib/jobs/workflow";
import { ensureActiveOffer, getCompletionPin, PLATFORM_FEE } from "@/lib/jobs/dispatch";
import { grantCustomerAccess, hasCustomerAccess } from "@/lib/auth/customerAccess";
import { rateLimit, getClientKey, getClientIp } from "@/lib/rateLimit";
import { isUuid, last4Matches } from "@/lib/security/helpers";

const NO_ACCESS = "Please verify the mobile number on this booking to continue.";

export interface CustomerTrackingData {
  id: string;
  status: JobStatus;
  service: ServiceType;
  description: string;
  is_emergency: boolean;
  society_name: string;
  flat_no: string;
  requested_slot?: string | null;
  created_at: string;
  estimate_amount?: number | null;
  final_amount?: number | null;
  parts_amount?: number | null;
  handling_fee?: number | null;
  photos?: JobPhoto[];
  expenses?: {
    id: string;
    item_name: string;
    quantity: number;
    unit_price: number;
    total_price: number;
    receipt_photo_url?: string | null;
  }[];
  pro?: {
    name: string;
    phone: string;
    service: ServiceType;
    health_score?: number | null;
    gate_list_status?: string | null;
  } | null;
  notifications?: JobNotification[];
  platform_fee?: PlatformFee | null;
  completion_pin?: string | null;
  completion_pin_confirmed?: boolean;
}

export async function fetchCustomerTrackingAction(
  jobId: string
): Promise<{ success: boolean; data?: CustomerTrackingData; error?: string; needsVerification?: boolean }> {
  try {
    if (!isUuid(jobId)) {
      return { success: false, error: "Ticket not found. Please verify your tracking link." };
    }
    if (!(await hasCustomerAccess(jobId))) {
      return { success: false, needsVerification: true, error: NO_ACCESS };
    }
    const supabase = getAdminSupabaseClient();

    // Customer tracking also advances the queue if a technician's window expired.
    try {
      await ensureActiveOffer(supabase, jobId);
    } catch {
      // Tracking still works even if dispatch is not configured.
    }

    const { data: job, error } = await supabase
      .from("job")
      .select(`
        id,
        service,
        description,
        status,
        requested_slot,
        is_emergency,
        estimate_amount,
        final_amount,
        parts_amount,
        handling_fee,
        completion_pin_confirmed,
        created_at,
        customer:customer_id (
          id,
          flat_no,
          society:society_id (
            name
          )
        ),
        pro:pro_id (
          name,
          phone,
          service,
          health_score,
          gate_list_status
        )
      `)
      .eq("id", jobId)
      .maybeSingle();

    if (error) {
      console.error("fetchCustomerTrackingAction query failed:", error);
      return {
        success: false,
        error: "Could not load tracking details right now. Please try again shortly.",
      };
    }
    if (!job) {
      return {
        success: false,
        error: "Ticket not found. Please verify your tracking link or try again shortly.",
      };
    }

    const jobData = job as any;
    const cust = jobData.customer || {};
    const soc = cust.society || {};
    const pro = jobData.pro || null;

    let expensesList: any[] = [];
    try {
      const { data: dbExpenses } = await supabase
        .from("job_expense")
        .select("id, item_name, quantity, unit_price, total_price, receipt_photo_url")
        .eq("job_id", jobId);
      if (dbExpenses) expensesList = dbExpenses;
    } catch {
      // Ignored if table empty
    }

    let notificationsList: JobNotification[] = [];
    try {
      const { data } = await (supabase.from("job_notification") as any)
        .select("*")
        .eq("job_id", jobId)
        .eq("recipient_role", "customer")
        .order("created_at", { ascending: false })
        .limit(20);
      if (data) notificationsList = data as JobNotification[];
    } catch {
      // Messages are optional until the dispatch migration is applied.
    }

    let platformFee: PlatformFee | null = null;
    try {
      const { data } = await (supabase.from("platform_fee") as any)
        .select("id, job_id, amount, status, created_at, paid_at")
        .eq("job_id", jobId)
        .maybeSingle();
      // The internal split between technician and platform is never sent to customers.
      platformFee = data ? ({ ...(data as any), pro_amount: 0, platform_amount: 0 } as PlatformFee) : null;
    } catch {
      // Fee ledger is optional until the dispatch migration is applied.
    }

    const status = jobData.status as JobStatus;
    let completionPin: string | null = null;
    if (getStepIndex(status) >= 4 && jobData.pro_id) {
      try {
        completionPin = getCompletionPin(jobId);
      } catch {
        completionPin = null;
      }
    }

    const jobPhotos = await getJobPhotos(jobId);

    return {
      success: true,
      data: {
        id: jobData.id,
        status,
        service: jobData.service as ServiceType,
        description: jobData.description,
        is_emergency: jobData.is_emergency ?? false,
        society_name: soc.name || "NIBM",
        flat_no: cust.flat_no || "Unit",
        requested_slot: jobData.requested_slot,
        created_at: jobData.created_at,
        estimate_amount: jobData.estimate_amount,
        final_amount: jobData.final_amount,
        parts_amount: jobData.parts_amount,
        handling_fee: jobData.handling_fee,
        photos: jobPhotos,
        expenses: expensesList,
        notifications: notificationsList,
        platform_fee: platformFee,
        completion_pin: completionPin,
        completion_pin_confirmed: !!jobData.completion_pin_confirmed,
        pro: pro
          ? {
              name: pro.name,
              phone: pro.phone,
              service: pro.service,
              health_score: pro.health_score,
              gate_list_status: pro.gate_list_status,
            }
          : null,
      },
    };
  } catch (err: any) {
    return {
      success: false,
      error: "Unable to retrieve tracking data. Please try again shortly.",
    };
  }
}

export async function approveCustomerEstimateAction(
  jobId: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    if (!(await hasCustomerAccess(jobId))) return { success: false, error: NO_ACCESS };
    const supabase = getAdminSupabaseClient();
    const { data: current, error: readError } = await (supabase.from("job") as any)
      .select("status")
      .eq("id", jobId)
      .maybeSingle();

    if (readError || !current) {
      return { success: false, error: "We couldn't find this ticket. Please try again." };
    }
    if ((current as any).status !== "Estimated") {
      return { success: false, error: "This estimate is not awaiting your approval." };
    }

    const { error } = await (supabase.from("job") as any)
      .update({ status: "Approved" })
      .eq("id", jobId);

    if (error) {
      return { success: false, error: error.message };
    }

    return {
      success: true,
      message: "Estimate approved! We're matching you with the highest-rated available technician.",
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Failed to approve estimate. Please try again shortly.",
    };
  }
}

export async function cancelCustomerJobAction(
  jobId: string,
  reason?: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    if (!(await hasCustomerAccess(jobId))) return { success: false, error: NO_ACCESS };
    const supabase = getAdminSupabaseClient();
    const { data: current, error: readError } = await (supabase.from("job") as any)
      .select("status")
      .eq("id", jobId)
      .maybeSingle();

    if (readError || !current) {
      return { success: false, error: "We couldn't find this ticket. Please try again." };
    }
    if (!isCancellable((current as any).status as JobStatus)) {
      return { success: false, error: "This request can no longer be cancelled." };
    }

    let hasFee = false;
    try {
      const { data: fee } = await (supabase.from("platform_fee") as any)
        .select("id")
        .eq("job_id", jobId)
        .maybeSingle();
      hasFee = !!fee;
    } catch {
      hasFee = false;
    }

    const { error } = await (supabase.from("job") as any)
      .update({
        status: "Cancelled",
        description: reason ? `[Cancelled by Customer: ${String(reason).slice(0, 200)}]` : undefined,
      })
      .eq("id", jobId);

    if (error) {
      return { success: false, error: error.message };
    }

    return {
      success: true,
      message: hasFee
        ? `Request cancelled. The ₹${PLATFORM_FEE} platform booking fee is non-refundable once a technician has accepted.`
        : "Your service request has been cancelled.",
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Failed to cancel request. Please try again shortly.",
    };
  }
}

export async function rescheduleCustomerJobAction(
  jobId: string,
  preferredSlot: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    if (!(await hasCustomerAccess(jobId))) return { success: false, error: NO_ACCESS };
    const supabase = getAdminSupabaseClient();
    const { data: current, error: readError } = await (supabase.from("job") as any)
      .select("status")
      .eq("id", jobId)
      .maybeSingle();

    if (readError || !current) {
      return { success: false, error: "We couldn't find this ticket. Please try again." };
    }
    if (!isCancellable((current as any).status as JobStatus)) {
      return { success: false, error: "This request can no longer be rescheduled." };
    }

    const { error } = await (supabase.from("job") as any)
      .update({
        status: "Rescheduled",
        requested_slot: String(preferredSlot || "").slice(0, 100),
      })
      .eq("id", jobId);

    if (error) {
      return { success: false, error: error.message };
    }

    return {
      success: true,
      message: `Reschedule request for ${preferredSlot} received! Dispatch team will confirm.`,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Failed to reschedule. Please try again shortly.",
    };
  }
}



/**
 * Proves the caller knows the phone number on the booking (last 4 digits) and,
 * if so, sets a signed access cookie for this job only.
 */
export async function verifyCustomerAccessAction(
  jobId: string,
  last4: string
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!isUuid(jobId)) return { success: false, error: "Ticket not found." };

    const ip = getClientIp();
    // Per job (any IP) caps total guesses against the 10,000 possible values;
    // per IP slows one attacker hopping across many jobs.
    const perJob = await rateLimit(getClientKey("cust_verify_job", jobId), 8, 60 * 60 * 1000);
    const perIp = await rateLimit(getClientKey("cust_verify_ip", ip), 30, 60 * 60 * 1000);
    if (!perJob.ok || !perIp.ok) {
      const wait = Math.max(perJob.retryAfterSec, perIp.retryAfterSec);
      return { success: false, error: `Too many attempts. Try again in ${Math.ceil(wait / 60)} minutes.` };
    }

    const supabase = getAdminSupabaseClient();
    const { data: job } = await (supabase.from("job") as any)
      .select("id, customer:customer_id ( phone )")
      .eq("id", jobId)
      .maybeSingle();

    const phone = (job as any)?.customer?.phone as string | undefined;
    // Same message whether the job exists or not, so IDs cannot be probed.
    if (!phone || !last4Matches(phone, last4)) {
      return { success: false, error: "Those digits don't match this booking." };
    }

    await grantCustomerAccess(jobId);
    return { success: true };
  } catch {
    return { success: false, error: "Couldn't verify right now. Please try again shortly." };
  }
}
