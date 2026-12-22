"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { todayIn } from "@/lib/utils";
import {
  decideEstimateSchema, estimateSchema, payableSchema, recordPaymentSchema, refundSchema, reviewSchema, voidSchema,
} from "@/lib/validation/billing";

function refresh() {
  revalidatePath("/app", "layout");
  revalidatePath("/admin", "layout");
  revalidatePath("/pro", "layout");
}

export async function submitEstimate(input: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = estimateSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const items = p.data.items.map((i) => ({ kind: i.kind, description: i.description, quantity: i.quantity, unit_price: i.unitPrice }));
  const { error } = await (await createClient()).rpc("submit_estimate", { p_booking_id: p.data.bookingId, p_description: p.data.description, p_items: items });
  if (error) return fromDbError(error, "Could not send the estimate.");
  refresh();
  return { ok: true, message: "Estimate sent for approval." };
}

export async function decideEstimate(input: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = decideEstimateSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("decide_estimate", { p_estimate_id: p.data.estimateId, p_approve: p.data.approve, p_note: p.data.note });
  if (error) return fromDbError(error);
  refresh();
  return { ok: true, message: p.data.approve ? "Estimate approved." : "Estimate rejected." };
}

export async function recordPayment(input: unknown): Promise<ActionResult<{ receiptId: string; receiptNumber: string }>> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = recordPaymentSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const supabase = await createClient();
  let paidAt: string | null = null;
  if (p.data.paidOn && p.data.paidOn !== todayIn()) {
    const { data, error } = await supabase.rpc("tt_local_ts", { p_date: p.data.paidOn, p_time: "12:00" });
    if (error) return fromDbError(error);
    paidAt = data as string;
  }
  const { data, error } = await supabase.rpc("record_payment", {
    p_booking_id: p.data.bookingId, p_amount: p.data.amount, p_method: p.data.method,
    p_reference: p.data.reference, p_paid_at: paidAt, p_notes: p.data.notes,
  });
  if (error) return fromDbError(error, "Could not record the payment.");
  const r = data as { receipt_id: string; receipt_number: string };
  refresh();
  return { ok: true, data: { receiptId: r.receipt_id, receiptNumber: r.receipt_number }, message: `Payment recorded. Receipt ${r.receipt_number}.` };
}

export async function recordRefund(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["payments.refund"] });
  if (!a.ok) return fail(a.error);
  const p = refundSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("record_refund", { p_booking_id: p.data.bookingId, p_amount: p.data.amount, p_reason: p.data.reason, p_reference: p.data.reference });
  if (error) return fromDbError(error);
  refresh();
  return { ok: true, message: "Refund recorded." };
}

export async function voidPayment(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["payments.refund"] });
  if (!a.ok) return fail(a.error);
  const p = voidSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("void_payment", { p_transaction_id: p.data.transactionId, p_reason: p.data.reason });
  if (error) return fromDbError(error);
  refresh();
  return { ok: true, message: "Entry voided." };
}

export async function setAmountPayable(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["payments.record"] });
  if (!a.ok) return fail(a.error);
  const p = payableSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("set_amount_payable", { p_booking_id: p.data.bookingId, p_amount: p.data.amount, p_reason: p.data.reason });
  if (error) return fromDbError(error);
  refresh();
  return { ok: true, message: "Amount updated." };
}

export async function submitReview(input: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = reviewSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("submit_review", { p_booking_id: p.data.bookingId, p_rating: p.data.rating, p_comment: p.data.comment });
  if (error) return fromDbError(error);
  refresh();
  return { ok: true, message: "Thanks for your feedback." };
}
