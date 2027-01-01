"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/common";
import {
  addressSchema,
  approveSchema,
  createBookingSchema,
  locationSchema,
  reasonSchema,
  releaseSchema,
  rescheduleSchema,
  transitionSchema,
} from "@/lib/validation/bookings";
import { rateLimit } from "@/lib/rate-limit";

function refresh(bookingId?: string) {
  revalidatePath("/app", "layout");
  revalidatePath("/pro", "layout");
  revalidatePath("/admin", "layout");
  if (bookingId) {
    revalidatePath(`/app/jobs/${bookingId}`);
    revalidatePath(`/pro/jobs/${bookingId}`);
    revalidatePath(`/admin/jobs/${bookingId}`);
  }
}

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------
export async function saveAddress(input: unknown): Promise<ActionResult<{ id: string }>> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = addressSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const { data, error } = await (await createClient()).rpc("save_address", {
    p_id: v.id,
    p_label: v.label,
    p_contact_name: v.contactName,
    p_contact_phone: v.contactPhone,
    p_line1: null,
    p_line2: v.line2,
    p_landmark: v.landmark,
    p_area: v.area,
    p_city: v.city,
    p_state: v.state,
    p_pincode: v.pincode,
    p_lat: v.lat,
    p_lng: v.lng,
    p_source: v.lat === null ? "none" : v.source,
    p_make_default: v.makeDefault,
    p_flat_no: v.flatNo,
    p_building: v.building,
    p_society_id: v.societyId,
  });
  if (error) return fromDbError(error, "Could not save the address.");
  revalidatePath("/app", "layout");
  return { ok: true, data: { id: data as string }, message: v.id ? "Address updated." : "Address saved." };
}

export async function deleteAddress(id: string): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown address.");
  const { error } = await (await createClient()).rpc("delete_address", { p_id: id });
  if (error) return fromDbError(error, "Could not remove the address.");
  revalidatePath("/app", "layout");
  return { ok: true, message: "Address removed." };
}

export async function checkPincode(pin: string): Promise<ActionResult<{ valid: boolean; served: boolean; area?: string; city?: string }>> {
  const { data, error } = await (await createClient()).rpc("check_pincode", { p_pincode: String(pin ?? "").trim() });
  if (error) return fromDbError(error);
  return { ok: true, data: data as { valid: boolean; served: boolean; area?: string; city?: string } };
}

/** Societies at a pincode, for the address form. Names only. */
export async function societiesAt(pin: string): Promise<{ id: string; name: string }[]> {
  if (!/^[1-9][0-9]{5}$/.test(String(pin))) return [];
  const { data } = await (await createClient()).from("society").select("id, name").eq("is_active", true).eq("pincode", pin).order("name").limit(100);
  return data ?? [];
}

// ---------------------------------------------------------------------------
// Posting and managing a job (customer)
// ---------------------------------------------------------------------------
export async function createBooking(input: unknown): Promise<ActionResult<{ id: string; reference: string }>> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = createBookingSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  if (!(await rateLimit(`booking:${a.ctx.userId}`, 20, 60 * 60_000))) return fail("Too many jobs in a short time. Please try again later.");
  const v = p.data;
  const { data, error } = await (await createClient()).rpc("create_booking", {
    p_address_id: v.addressId,
    p_category_id: v.categoryId,
    p_subcategory_id: v.subcategoryId,
    p_description: v.description,
    p_priority: v.priority,
    p_date: v.priority === "emergency" ? null : v.date,
    p_slot: v.priority === "emergency" ? null : v.slot,
    p_idempotency_key: v.idempotencyKey,
    p_accepted_visit_fee: v.acceptedVisitFee,
    p_photos: v.photos,
    p_society_id: v.societyId,
  });
  if (error) return fromDbError(error, "Could not send your request.");
  const r = data as { id: string; reference: string; repeat?: boolean; approved?: boolean };
  refresh();
  return { ok: true, data: { id: r.id, reference: r.reference }, message: r.repeat ? `Request ${r.reference} was already sent.` : r.approved ? `Booking ${r.reference} is approved.` : `Request ${r.reference} sent.` };
}

const pathsSchema = z.array(z.string().max(300)).max(10);
export async function registerAttachments(bookingId: string, kind: "issue" | "before" | "after", paths: string[]): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(bookingId).success || !["issue", "before", "after"].includes(kind) || !pathsSchema.safeParse(paths).success) return fail("Invalid upload.");
  if (!paths.length) return { ok: true };
  const { error } = await (await createClient()).rpc("add_booking_attachments", { p_booking_id: bookingId, p_kind: kind, p_paths: paths });
  if (error) return fromDbError(error, "Could not attach the photos.");
  refresh(bookingId);
  return { ok: true };
}

const TRANSITION_DONE: Record<string, string> = {
  on_the_way: "Marked on the way.",
  arrived: "Marked arrived.",
  in_progress: "Work started.",
  work_completed: "Marked done. Now ask the customer for their completion code.",
  closed: "Job closed. Thanks for confirming.",
  cancelled: "Job cancelled.",
};

export async function transitionBooking(input: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = transitionSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("transition_booking", { p_booking_id: p.data.bookingId, p_to: p.data.to, p_note: p.data.note });
  if (error) return fromDbError(error, "Could not update the job.");
  refresh(p.data.bookingId);
  return { ok: true, message: TRANSITION_DONE[p.data.to] ?? "Updated." };
}

export async function rescheduleBooking(input: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = rescheduleSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("reschedule_booking", { p_booking_id: p.data.bookingId, p_date: p.data.date, p_slot: p.data.slot, p_note: p.data.note });
  if (error) return fromDbError(error, "Could not reschedule.");
  refresh(p.data.bookingId);
  return { ok: true, message: "New time saved. We'll confirm your Pro for it." };
}

export type SlotRow = { day: string; slot: string | null; available: boolean; reason: string | null };

const slotScope = z.object({ categoryId: uuidSchema.nullish(), addressId: uuidSchema.nullish(), societyId: uuidSchema.nullish(), bookingId: uuidSchema.nullish() });
/** Free visit times. With a service and address, or a booking, only times a Pro there could make. */
export async function getSlots(from: string, days = 14, scope: z.input<typeof slotScope> = {}): Promise<ActionResult<SlotRow[]>> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = slotScope.safeParse(scope);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !p.success) return fail("Invalid date.");
  const { data, error } = await (await createClient()).rpc("booking_slots", {
    p_from: from, p_days: Math.min(31, Math.max(1, days)), p_category_id: p.data.categoryId ?? null, p_address_id: p.data.addressId ?? null,
    p_society_id: p.data.societyId ?? null, p_booking_id: p.data.bookingId ?? null,
  });
  if (error) return fromDbError(error);
  return { ok: true, data: (data ?? []) as SlotRow[] };
}

/** Whether this request would be approved without waiting for our team. Only wording depends on it: the database decides again when it is sent. */
export async function mayAutoApprove(issueId: string, description: string): Promise<boolean> {
  if (!(await authorize()).ok || !uuidSchema.safeParse(issueId).success || description.length > 2000) return false;
  const { data } = await (await createClient()).rpc("may_auto_approve", { p_issue: issueId, p_text: description });
  return data === true;
}

// ---------------------------------------------------------------------------
// Pros
// ---------------------------------------------------------------------------
export async function releaseBooking(input: unknown): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  const p = releaseSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("release_booking", { p_booking_id: p.data.bookingId, p_reason: p.data.reason });
  if (error) return fromDbError(error, "Could not release the job.");
  refresh(p.data.bookingId);
  return { ok: true, message: "Given back. Our team will find another Pro." };
}

export async function setAvailability(value: unknown): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  const p = z.enum(["available", "off_duty"]).safeParse(value);
  if (!p.success) return fail("Choose on duty or off duty.");
  const { error } = await (await createClient()).rpc("set_my_availability", { p_availability: p.data });
  if (error) return fromDbError(error);
  revalidatePath("/pro", "layout");
  return { ok: true, message: p.data === "available" ? "You're on duty. Our team can give you jobs." : "You're off duty." };
}

/** Called from the Pro's phone while on the way. Silent on success. */
export async function updateLocation(input: unknown): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  const p = locationSchema.safeParse(input);
  if (!p.success) return fail("Invalid location.");
  if (!(await rateLimit(`loc:${a.ctx.userId}`, 120, 10 * 60_000))) return fail("Location updates are too frequent.");
  const { error } = await (await createClient()).rpc("update_my_location", {
    p_booking_id: p.data.bookingId,
    p_lat: p.data.lat,
    p_lng: p.data.lng,
    p_accuracy: p.data.accuracy ?? null,
  });
  if (error) return fromDbError(error);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------
type Outcome = { assigned: boolean; pro?: string } | null;

/** Our team says yes. The database picks the Pro, and nothing is confirmed without one. */
export async function approveBooking(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["bookings.assign"] });
  if (!a.ok) return fail(a.error);
  const p = approveSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { data, error } = await (await createClient()).rpc("approve_booking", { p_booking_id: p.data.bookingId, p_note: p.data.note });
  if (error) return fromDbError(error, "Could not approve this.");
  refresh(p.data.bookingId);
  const r = data as Outcome;
  if (!r?.assigned) return fail("Not confirmed: no approved Pro is free for this request. It stays in the list, and the customer has been told.");
  return { ok: true, message: `Approved. ${r.pro} got the job, and the customer has been told.` };
}

/** The approved Pro can't come. The database finds the next one. */
export async function changeBookingPro(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["bookings.assign"] });
  if (!a.ok) return fail(a.error);
  const p = reasonSchema().safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { data, error } = await (await createClient()).rpc("change_booking_pro", { p_booking_id: p.data.bookingId, p_reason: p.data.reason });
  if (error) return fromDbError(error, "Could not change the Pro.");
  refresh(p.data.bookingId);
  const r = data as Outcome;
  if (!r?.assigned) return fail("No other approved Pro is free at that time, so nothing has changed. Agree a new time with the customer.");
  return { ok: true, message: `${r.pro} has the job now. Everyone has been told.` };
}

/** Opening a request marks it as being looked at, so the customer can see that. */
export async function startReview(bookingId: string): Promise<void> {
  const a = await authorize({ anyOf: ["bookings.assign", "bookings.manage"] });
  if (!a.ok || !uuidSchema.safeParse(bookingId).success) return;
  await (await createClient()).rpc("start_booking_review", { p_booking_id: bookingId });
  refresh(bookingId);
}

export async function rejectBooking(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["bookings.assign", "bookings.manage"] });
  if (!a.ok) return fail(a.error);
  const p = reasonSchema().safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("reject_booking", { p_booking_id: p.data.bookingId, p_reason: p.data.reason });
  if (error) return fromDbError(error, "Could not reject this request.");
  refresh(p.data.bookingId);
  return { ok: true, message: "Request not accepted. The customer has been told why." };
}

export async function requestCancellation(input: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = reasonSchema().safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("request_cancellation", { p_booking_id: p.data.bookingId, p_reason: p.data.reason });
  if (error) return fromDbError(error, "Could not send your request.");
  refresh(p.data.bookingId);
  return { ok: true, message: "Request sent. Our team will look at it." };
}

export async function decideCancellation(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["bookings.manage"] });
  if (!a.ok) return fail(a.error);
  const p = z.object({ id: uuidSchema, approve: z.boolean(), note: z.string().trim().min(3, "Tell the customer why").max(500), refund: z.boolean() }).safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("decide_cancellation", { p_id: p.data.id, p_approve: p.data.approve, p_note: p.data.note, p_refund: p.data.refund });
  if (error) return fromDbError(error, "Could not save this decision.");
  refresh();
  return { ok: true, message: p.data.approve ? "Booking cancelled. The customer has been told." : "Request declined. The customer has been told." };
}

export async function addInternalNote(bookingId: string, body: string): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["notes.manage"] });
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(bookingId).success) return fail("Unknown job.");
  const text = String(body ?? "").trim();
  if (!text || text.length > 2000) return fail("Write a note (up to 2,000 characters).", { body: "Write a note" });
  const { error } = await (await createClient()).rpc("add_internal_note", { p_booking_id: bookingId, p_body: text });
  if (error) return fromDbError(error);
  revalidatePath(`/admin/jobs/${bookingId}`);
  return { ok: true, message: "Note added." };
}
