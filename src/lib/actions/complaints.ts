"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { rateLimit } from "@/lib/rate-limit";
import { raiseComplaintSchema, revisitSchema, updateComplaintSchema } from "@/lib/validation/complaints";

function refresh() {
  revalidatePath("/app", "layout");
  revalidatePath("/admin", "layout");
}

export async function raiseComplaint(input: unknown): Promise<ActionResult<{ id: string; reference: string }>> {
  const a = await authorize("bookings.create");
  if (!a.ok) return fail(a.error);
  const p = raiseComplaintSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  if (!(await rateLimit(`complaint:${a.auth.ctx.userId}`, 10, 60 * 60_000))) return fail("Too many complaints in a short time. Please try again later.");
  const { data, error } = await createClient().rpc("raise_complaint", {
    p_society_id: a.auth.societyId, p_booking_id: p.data.bookingId, p_subject: p.data.subject,
    p_description: p.data.description, p_wants_revisit: p.data.wantsRevisit,
  });
  if (error) return fromDbError(error, "Could not submit the complaint.");
  const r = data as { id: string; reference: string };
  refresh();
  return { ok: true, data: r, message: `Complaint ${r.reference} submitted.` };
}

export async function updateComplaint(input: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = updateComplaintSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await createClient().rpc("update_complaint", { p_complaint_id: p.data.complaintId, p_to: p.data.to, p_note: p.data.note, p_internal: p.data.internal });
  if (error) return fromDbError(error);
  refresh();
  return { ok: true, message: "Complaint updated." };
}

export async function createRevisit(input: unknown): Promise<ActionResult<{ id: string; reference: string }>> {
  const a = await authorize("complaints.manage");
  if (!a.ok) return fail(a.error);
  const p = revisitSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { data, error } = await createClient().rpc("create_revisit", { p_complaint_id: p.data.complaintId, p_date: p.data.date, p_slot: p.data.slot });
  if (error) return fromDbError(error, "Could not book the revisit.");
  const r = data as { id: string; reference: string };
  refresh();
  return { ok: true, data: r, message: `Revisit ${r.reference} booked.` };
}
