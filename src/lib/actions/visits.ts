"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/common";
import { completionCodeSchema, reasonSchema, visitPaymentSchema } from "@/lib/validation/bookings";
import { rateLimit } from "@/lib/rate-limit";

function refresh() {
  for (const p of ["/app", "/pro", "/admin"]) revalidatePath(p, "layout");
}

const arrivalSchema = z.object({
  bookingId: uuidSchema,
  position: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(1_000_000) }).nullable(),
});

/** The Pro is at the door. The position is optional evidence; the amount is never sent from here. */
export async function markArrived(input: unknown): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  const p = arrivalSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const pos = p.data.position;
  const { data, error } = await (await createClient()).rpc("mark_arrived", {
    p_booking_id: p.data.bookingId, p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null, p_accuracy: pos ? Math.min(Math.round(pos.accuracy), 100_000) : null,
  });
  if (error) return fromDbError(error, "Could not mark your arrival.");
  refresh();
  const far = (data as { location_check?: string } | null)?.location_check === "far";
  return { ok: true, message: far ? "Marked arrived, but your phone looks far from the address. Ask the customer for their arrival code." : "Marked arrived. Ask the customer for their arrival code." };
}

export async function confirmArrivalCode(bookingId: string, code: string): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(bookingId).success || !/^\d{4}$/.test(String(code).trim())) return fail("Enter the 4-digit code.");
  if (!(await rateLimit(`arrival:${a.ctx.userId}`, 20, 10 * 60_000))) return fail("Too many attempts. Wait a few minutes.");
  const { data, error } = await (await createClient()).rpc("confirm_arrival_code", { p_booking_id: bookingId, p_code: String(code).trim() });
  if (error) return fromDbError(error, "Could not check the code.");
  const r = data as { ok: boolean; message: string };
  if (!r.ok) return fail(r.message);
  refresh();
  return { ok: true, message: r.message };
}

export async function confirmVisit(bookingId: string): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(bookingId).success) return fail("Unknown job.");
  const { error } = await (await createClient()).rpc("confirm_visit", { p_booking_id: bookingId });
  if (error) return fromDbError(error, "Could not confirm the visit.");
  refresh();
  return { ok: true, message: "Thanks. Arrival confirmed." };
}

export async function disputeVisit(input: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = z.object({ bookingId: uuidSchema, reason: z.string().trim().min(5, "Tell us what happened").max(500) }).safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("dispute_visit", { p_booking_id: p.data.bookingId, p_reason: p.data.reason });
  if (error) return fromDbError(error, "Could not send this.");
  refresh();
  return { ok: true, message: "Reported. The visit charge is on hold while our team checks." };
}

export async function resolveVisitFee(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["visit_fees.manage"] });
  if (!a.ok) return fail(a.error);
  const p = z.object({ feeId: uuidSchema, action: z.enum(["confirm", "waive", "refund"]), note: z.string().trim().min(3, "Give a reason").max(500), reopen: z.boolean().optional().default(false) }).safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("resolve_visit_fee", { p_fee_id: p.data.feeId, p_action: p.data.action, p_note: p.data.note, p_reopen: p.data.reopen });
  if (error) return fromDbError(error, "Could not settle the visit charge.");
  refresh();
  return { ok: true, message: { confirm: "Visit charge confirmed.", waive: "Visit charge removed.", refund: "Visit charge refund recorded." }[p.data.action] };
}

// ---------------------------------------------------------------------------
// The visit charge, paid by UPI before the Pro sets off
// ---------------------------------------------------------------------------
/** The customer says they paid. It counts as paid only once our team finds it in the account. */
export async function submitVisitPayment(input: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = visitPaymentSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  if (!(await rateLimit(`visitpay:${a.ctx.userId}`, 10, 10 * 60_000))) return fail("Too many attempts. Wait a few minutes.");
  const { error } = await (await createClient()).rpc("submit_visit_payment", { p_booking_id: p.data.bookingId, p_reference: p.data.reference, p_proof_path: p.data.proofPath });
  if (error) return fromDbError(error, "Could not save this payment.");
  refresh();
  return { ok: true, message: "Thanks. We're checking your payment." };
}

export async function reviewVisitPayment(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["visit_fees.manage"] });
  if (!a.ok) return fail(a.error);
  const p = z.object({ id: uuidSchema, received: z.boolean(), note: z.string().trim().max(500).nullish().transform((v) => v || null) })
    .refine((v) => v.received || v.note, { path: ["note"], message: "Tell the customer what is wrong" }).safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("review_visit_payment", { p_id: p.data.id, p_received: p.data.received, p_note: p.data.note });
  if (error) return fromDbError(error, "Could not save this.");
  refresh();
  return { ok: true, message: p.data.received ? "Payment confirmed. The Pro can set off." : "Marked as not received. The customer has been told." };
}

/** Staff decisions on the visit charge itself. Both need a reason and are audited. */
export async function settleVisitCharge(action: "waive" | "keep", input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["visit_fees.manage"] });
  if (!a.ok) return fail(a.error);
  const p = reasonSchema(3).safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc(action === "waive" ? "waive_visit_charge" : "keep_visit_charge", { p_booking_id: p.data.bookingId, p_note: p.data.reason });
  if (error) return fromDbError(error, "Could not save this.");
  refresh();
  return { ok: true, message: action === "waive" ? "Visit charge removed." : "Visit charge kept. No refund is due." };
}

/** For a customer who can't use their code. Staff say how they checked. */
export async function officeConfirmArrival(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["bookings.manage"] });
  if (!a.ok) return fail(a.error);
  const p = reasonSchema().safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("office_confirm_arrival", { p_booking_id: p.data.bookingId, p_note: p.data.reason });
  if (error) return fromDbError(error, "Could not confirm the arrival.");
  refresh();
  return { ok: true, message: "Arrival confirmed." };
}

/** Takes a job off a Pro who set off but can't finish it, so another Pro can be chosen. */
export async function takeBackBooking(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["bookings.assign"] });
  if (!a.ok) return fail(a.error);
  const p = reasonSchema().safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("take_back_booking", { p_booking_id: p.data.bookingId, p_reason: p.data.reason });
  if (error) return fromDbError(error, "Could not take the job back.");
  refresh();
  return { ok: true, message: "Taken back. Approve it again to give it to another approved Pro." };
}

/** The society of a waiting booking has closed: our team agrees that another society's Pro may take it. */
export async function approveSocietyChange(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["bookings.assign"] });
  if (!a.ok) return fail(a.error);
  const p = reasonSchema().safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("approve_society_change", { p_booking_id: p.data.bookingId, p_reason: p.data.reason });
  if (error) return fromDbError(error, "Could not save this.");
  refresh();
  return { ok: true, message: "Approved. The customer has been told. Now approve or reject the request." };
}

/** Whether a second Pro on the same booking is paid too. The customer is never charged again. */
export async function decideExtraShare(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["visit_fees.manage"] });
  if (!a.ok) return fail(a.error);
  const p = z.object({ id: uuidSchema, approve: z.boolean(), note: z.string().trim().max(500).nullish().transform((v) => v || null) })
    .refine((v) => v.approve || (v.note?.length ?? 0) >= 5, { path: ["note"], message: "Say why. The Pro will see it" }).safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("decide_extra_share", { p_id: p.data.id, p_approve: p.data.approve, p_note: p.data.note });
  if (error) return fromDbError(error, "Could not save this.");
  refresh();
  return { ok: true, message: p.data.approve ? "Added to what you owe this Pro." : "Declined. The Pro has been told." };
}

// ---------------------------------------------------------------------------
// The completion code
// ---------------------------------------------------------------------------
export async function confirmCompletion(input: unknown): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  const p = completionCodeSchema.safeParse(input);
  if (!p.success) return fail("Enter the 6-digit code.");
  if (!(await rateLimit(`completion:${a.ctx.userId}`, 20, 10 * 60_000))) return fail("Too many attempts. Wait a few minutes.");
  const { data, error } = await (await createClient()).rpc("confirm_completion", { p_booking_id: p.data.bookingId, p_code: p.data.code });
  if (error) return fromDbError(error, "Could not check the code.");
  const r = data as { ok: boolean; message: string };
  if (!r.ok) return fail(r.message);
  refresh();
  return { ok: true, message: r.message };
}

export async function resendCompletionCode(bookingId: string): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(bookingId).success) return fail("Unknown job.");
  if (!(await rateLimit(`resend:${a.ctx.userId}`, 10, 10 * 60_000))) return fail("Too many attempts. Wait a few minutes.");
  const { error } = await (await createClient()).rpc("resend_completion_code", { p_booking_id: bookingId });
  if (error) return fromDbError(error, "Could not send a new code.");
  refresh();
  return { ok: true, message: "New code sent to the customer." };
}
