"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/common";
import { assignSchema, createBookingSchema, rescheduleSchema, transitionSchema, visitWindowSchema } from "@/lib/validation/bookings";
import { rateLimit } from "@/lib/rate-limit";

function refresh(bookingId?: string) {
  revalidatePath("/app", "layout");
  revalidatePath("/admin", "layout");
  revalidatePath("/technician", "layout");
  if (bookingId) revalidatePath(`/app/requests/${bookingId}`);
}

export async function createBooking(input: unknown): Promise<ActionResult<{ id: string; reference: string; societyId: string }>> {
  const a = await authorize("bookings.create", "bookings.create_for_others");
  if (!a.ok) return fail(a.error);
  const p = createBookingSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  if (!(await rateLimit(`booking:${a.auth.ctx.userId}`, 20, 60 * 60_000))) return fail("Too many requests in a short time. Please try again later.");
  const v = p.data;
  const { data, error } = await createClient().rpc("create_booking", {
    p_society_id: a.auth.societyId,
    p_apartment_id: v.apartmentId,
    p_category_id: v.categoryId,
    p_subcategory_id: v.subcategoryId,
    p_description: v.description,
    p_priority: v.priority,
    p_date: v.priority === "emergency" ? null : v.date,
    p_slot: v.priority === "emergency" ? null : v.slot,
    p_for_member_id: v.forMemberId,
  });
  if (error) return fromDbError(error, "Could not submit the request.");
  const r = data as { id: string; reference: string };
  refresh();
  return { ok: true, data: { ...r, societyId: a.auth.societyId }, message: `Request ${r.reference} submitted.` };
}

const pathsSchema = z.array(z.string().max(300)).max(10);
export async function registerAttachments(bookingId: string, kind: "issue" | "before" | "after", paths: string[]): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(bookingId).success || !["issue", "before", "after"].includes(kind) || !pathsSchema.safeParse(paths).success) return fail("Invalid upload.");
  if (!paths.length) return { ok: true };
  const { error } = await createClient().rpc("add_booking_attachments", { p_booking_id: bookingId, p_kind: kind, p_paths: paths });
  if (error) return fromDbError(error, "Could not attach the photos.");
  refresh(bookingId);
  return { ok: true };
}

export async function transitionBooking(input: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = transitionSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await createClient().rpc("transition_booking", { p_booking_id: p.data.bookingId, p_to: p.data.to, p_note: p.data.note });
  if (error) return fromDbError(error, "Could not update the request.");
  refresh(p.data.bookingId);
  return { ok: true, message: "Updated." };
}

export async function rescheduleBooking(input: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = rescheduleSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await createClient().rpc("reschedule_booking", { p_booking_id: p.data.bookingId, p_date: p.data.date, p_slot: p.data.slot, p_note: p.data.note ?? null });
  if (error) return fromDbError(error, "Could not reschedule.");
  refresh(p.data.bookingId);
  return { ok: true, message: "Visit rescheduled." };
}

/** Society-local date + time -> [start, end) timestamps (timezone from the society). */
async function visitWindow(societyId: string, date: string, time: string, minutes: number) {
  const { data, error } = await createClient().rpc("tt_local_ts", { p_society_id: societyId, p_date: date, p_time: time });
  if (error || !data) return null;
  const start = new Date(data as string);
  return { start: start.toISOString(), end: new Date(start.getTime() + minutes * 60_000).toISOString() };
}

export async function assignBooking(input: unknown): Promise<ActionResult> {
  const a = await authorize("bookings.assign");
  if (!a.ok) return fail(a.error);
  const p = assignSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const w = await visitWindow(a.auth.societyId, v.date, v.time, v.durationMinutes);
  if (!w) return fail("Choose a valid visit time.");
  const { error } = await createClient().rpc("assign_booking", {
    p_booking_id: v.bookingId,
    p_technician_id: v.technicianId,
    p_start: w.start,
    p_end: w.end,
    p_instructions: v.instructions,
  });
  if (error) return fromDbError(error, "Could not assign the technician.");
  refresh(v.bookingId);
  return { ok: true, message: "Technician assigned. They'll be asked to confirm." };
}

export type Suggestion = {
  technician_id: string;
  full_name: string;
  score: number;
  has_skill: boolean;
  on_leave: boolean;
  conflict: boolean;
  outside_hours: boolean;
  availability: string;
  jobs_that_day: number;
  max_jobs: number;
};

export async function suggestTechnicians(input: unknown): Promise<ActionResult<Suggestion[]>> {
  const a = await authorize("bookings.assign");
  if (!a.ok) return fail(a.error);
  const p = visitWindowSchema.safeParse(input);
  if (!p.success) return fail("Choose a valid visit time.");
  const w = await visitWindow(a.auth.societyId, p.data.date, p.data.time, p.data.durationMinutes);
  if (!w) return fail("Choose a valid visit time.");
  const { data, error } = await createClient().rpc("suggest_technicians", { p_booking_id: p.data.bookingId, p_start: w.start, p_end: w.end });
  if (error) return fromDbError(error);
  return { ok: true, data: (data ?? []) as Suggestion[] };
}

export async function respondAssignment(bookingId: string, accept: boolean, reason?: string): Promise<ActionResult> {
  const a = await authorize("jobs.work");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(bookingId).success) return fail("Unknown job.");
  const { error } = await createClient().rpc("respond_assignment", { p_booking_id: bookingId, p_accept: accept, p_reason: reason ?? null });
  if (error) return fromDbError(error);
  refresh(bookingId);
  return { ok: true, message: accept ? "Job accepted." : "Job declined. The office has been told." };
}

export async function addInternalNote(bookingId: string, body: string): Promise<ActionResult> {
  const a = await authorize("notes.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(bookingId).success) return fail("Unknown request.");
  const text = String(body ?? "").trim();
  if (!text || text.length > 2000) return fail("Write a note (up to 2,000 characters).", { body: "Write a note" });
  const { error } = await createClient().rpc("add_internal_note", { p_booking_id: bookingId, p_body: text });
  if (error) return fromDbError(error);
  revalidatePath(`/admin/bookings/${bookingId}`);
  return { ok: true, message: "Note added." };
}

export async function getSlots(from: string, days = 14): Promise<ActionResult<{ day: string; slot: string | null; available: boolean; reason: string | null }[]>> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return fail("Invalid date.");
  const { data, error } = await createClient().rpc("booking_slots", { p_society_id: a.auth.societyId, p_from: from, p_days: Math.min(31, Math.max(1, days)) });
  if (error) return fromDbError(error);
  return { ok: true, data: data ?? [] };
}

const SELF_AVAILABILITY = ["available", "busy", "off_duty"] as const;

export async function setMyAvailability(status: unknown): Promise<ActionResult> {
  const a = await authorize("jobs.work");
  if (!a.ok) return fail(a.error);
  const p = z.enum(SELF_AVAILABILITY).safeParse(status);
  if (!p.success) return fail("Choose a valid status.");
  const { error } = await createClient().rpc("set_my_availability", { p_society_id: a.auth.societyId, p_status: p.data });
  if (error) return fromDbError(error);
  revalidatePath("/technician", "layout");
  return { ok: true, message: "Status updated." };
}
