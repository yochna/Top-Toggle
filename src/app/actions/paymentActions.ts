"use server";

import { getAdminSupabaseClient } from "@/lib/supabase/server";
import { verifyAdminSession } from "@/lib/auth/adminAuth";
import { verifyProSession } from "@/lib/auth/proAuth";
import { PaymentMethod, PaymentStatus, JobStatus } from "@/types/database";
import { getStepIndex } from "@/lib/jobs/workflow";
import { makeInvoiceNo } from "@/lib/security/helpers";
import { notifyCustomerReviewRequest } from "@/lib/jobs/dispatch";

export interface RecordPaymentInput {
  jobId: string;
  amount: number;
  method: PaymentMethod;
  upi_ref_no?: string;
  notes?: string;
  settled_to_pro_amount?: number;
  parts_amount?: number;
  handling_fee?: number;
  estimate_amount?: number;
  platform_fee_amount?: number;
}

type PaymentResult = {
  success: boolean;
  paymentId?: string;
  invoiceNo?: string;
  error?: string;
};

async function recordSettlement(
  input: RecordPaymentInput,
  note: string,
  supabase: NonNullable<ReturnType<typeof getAdminSupabaseClient>>
): Promise<PaymentResult> {
  const invoiceNo = makeInvoiceNo();
  // The ₹50 booking fee is paid upfront to Tap & Toggle and tracked separately. The repair bill
  // is collected by the technician directly, so the technician keeps all of it.
  const settledToPro =
    input.settled_to_pro_amount !== undefined ? input.settled_to_pro_amount : Number(input.amount);

  const { data: payment, error: paymentError } = await (supabase
    .from("payment") as any)
    .insert({
      job_id: input.jobId,
      amount: input.amount,
      method: input.method,
      status: "completed" as PaymentStatus,
      upi_ref_no: input.upi_ref_no || null,
      invoice_no: invoiceNo,
      notes: input.notes || note,
      settled_to_pro_amount: settledToPro,
      settled_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (paymentError) {
    console.error("Error recording payment:", paymentError);
    return { success: false, error: paymentError.message };
  }

  const jobUpdatePayload: any = {
    status: "Paid",
    final_amount: input.amount,
  };
  if (input.parts_amount !== undefined) jobUpdatePayload.parts_amount = input.parts_amount;
  if (input.handling_fee !== undefined) jobUpdatePayload.handling_fee = input.handling_fee;
  if (input.estimate_amount !== undefined) jobUpdatePayload.estimate_amount = input.estimate_amount;

  const { error: jobUpdateError } = await (supabase
    .from("job") as any)
    .update(jobUpdatePayload)
    .eq("id", input.jobId);

  if (jobUpdateError) {
    console.error("Error updating job status to Paid:", jobUpdateError);
  } else {
    // Invite the customer to rate the visit (WhatsApp/SMS/in-app; never blocks payment).
    await notifyCustomerReviewRequest(supabase, input.jobId);
  }

  return { success: true, paymentId: payment.id, invoiceNo };
}

export async function recordPaymentAction(
  input: RecordPaymentInput
): Promise<PaymentResult> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) {
      return { success: false, error: auth.error || "Unauthorized: Operator login required." };
    }

    let supabase;
    try {
      supabase = getAdminSupabaseClient();
    } catch {
      return {
        success: true,
        paymentId: `demo-pay-${Date.now()}`,
        invoiceNo: makeInvoiceNo(),
      };
    }

    return await recordSettlement(input, "Doorstep Direct Settlement", supabase);
  } catch (err: any) {
    console.error("Unexpected error recording payment:", err);
    return { success: false, error: err.message || "Failed to process payment settlement." };
  }
}

/**
 * Technician-side settlement. The pro can only settle jobs assigned to them,
 * and only after work has started. No admin login needed.
 */
export async function recordProPaymentAction(
  input: RecordPaymentInput
): Promise<PaymentResult> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro) {
      return { success: false, error: "Technician login required." };
    }

    const supabase = getAdminSupabaseClient();
    const ownIds = new Set<string>([auth.pro.proId]);
    const clean = (auth.pro.phone || "").replace(/[^0-9]/g, "").slice(-10);
    if (clean.length === 10) {
      const { data: pros } = await supabase.from("pro").select("id, phone").eq("active", true);
      (pros || []).forEach((p: any) => {
        if ((p.phone || "").replace(/[^0-9]/g, "").slice(-10) === clean) ownIds.add(p.id);
      });
    }

    const { data: job, error: jobError } = await supabase
      .from("job")
      .select("pro_id, status, completion_pin_confirmed")
      .eq("id", input.jobId)
      .maybeSingle();

    if (jobError || !job) {
      return { success: false, error: "This job no longer exists." };
    }
    const rawJob = job as any;
    if (!rawJob.pro_id || !ownIds.has(rawJob.pro_id)) {
      return { success: false, error: "This job is not assigned to you." };
    }
    if (getStepIndex(rawJob.status as JobStatus) < 4) {
      return { success: false, error: "Mark the work as Done first." };
    }
    if (!rawJob.completion_pin_confirmed) {
      return { success: false, error: "Ask the customer for the completion PIN before settling payment." };
    }

    const amount = Math.max(0, Number(input.amount) || 0);
    const settledToPro = amount;

    return await recordSettlement(
      {
        ...input,
        amount,
        settled_to_pro_amount: settledToPro,
        platform_fee_amount: 0,
      },
      "Doorstep settlement confirmed by technician",
      supabase
    );
  } catch (err: any) {
    console.error("Unexpected error recording technician payment:", err);
    return { success: false, error: err.message || "Failed to process payment settlement." };
  }
}

export async function fetchJobPaymentAction(jobId: string) {
  try {
    let supabase;
    try {
      supabase = getAdminSupabaseClient();
    } catch {
      return { success: true, payment: null };
    }

    const { data: payment, error } = await supabase
      .from("payment")
      .select("*")
      .eq("job_id", jobId)
      .order("created_at", { ascending: false })
      .maybeSingle();

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, payment };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}
