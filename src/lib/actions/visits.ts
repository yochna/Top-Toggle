"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/common";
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
