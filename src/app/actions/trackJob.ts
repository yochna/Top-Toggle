"use server";

import { getAdminSupabaseClient } from "@/lib/supabase/server";
import { JobStatus, ServiceType, JobPhoto } from "@/types/database";
import { getJobPhotos } from "@/lib/storage/jobPhotos";
import { isCancellable } from "@/lib/jobs/workflow";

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
}

export async function fetchCustomerTrackingAction(
  jobId: string
): Promise<{ success: boolean; data?: CustomerTrackingData; error?: string }> {
  try {
    const supabase = getAdminSupabaseClient();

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
        created_at,
        customer:customer_id (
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
        error: "Could not load tracking details right now. Please try again or message us on WhatsApp.",
      };
    }
    if (!job) {
      return {
        success: false,
        error: "Ticket not found. Please verify your tracking link or message us on WhatsApp.",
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

    const jobPhotos = await getJobPhotos(jobId);

    return {
      success: true,
      data: {
        id: jobData.id,
        status: jobData.status as JobStatus,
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
      error: "Unable to retrieve tracking data. Please reach out on WhatsApp.",
    };
  }
}

export async function approveCustomerEstimateAction(
  jobId: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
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
      message: "Estimate approved! Dispatching the nearest vetted pro to your society.",
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Failed to approve estimate. Please message us on WhatsApp.",
    };
  }
}

export async function cancelCustomerJobAction(
  jobId: string,
  reason?: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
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

    const { error } = await (supabase.from("job") as any)
      .update({
        status: "Cancelled",
        description: reason ? `[Cancelled by Customer: ${reason}]` : undefined,
      })
      .eq("id", jobId);

    if (error) {
      return { success: false, error: error.message };
    }

    return {
      success: true,
      message: "Your service request has been cancelled.",
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Failed to cancel request. Please message us on WhatsApp.",
    };
  }
}

export async function rescheduleCustomerJobAction(
  jobId: string,
  preferredSlot: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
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
        requested_slot: preferredSlot,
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
      error: err?.message || "Failed to reschedule. Please message us on WhatsApp.",
    };
  }
}

