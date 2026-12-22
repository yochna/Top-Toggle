"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/common";
import {
  addressSchema,
  assignSchema,
  createBookingSchema,
  locationSchema,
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
    p_line1: v.line1,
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

// ---------------------------------------------------------------------------
// Posting and managing a job (customer)
// ---------------------------------------------------------------------------
export async function createBooking(input: unknown): Promise<ActionResult<{ id: string; reference: string; prosNotified: number }>> {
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
  });
  if (error) return fromDbError(error, "Could not post the job.");
  const r = data as { id: string; reference: string; pros_notified?: number; repeat?: boolean };
  refresh();
  return { ok: true, data: { id: r.id, reference: r.reference, prosNotified: r.pros_notified ?? 0 }, message: r.repeat ? `Job ${r.reference} was already posted.` : `Job ${r.reference} posted.` };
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
  work_completed: "Marked complete. The customer will confirm.",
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
  return { ok: true, message: "Rescheduled. We're finding a Pro for the new time." };
}

export type SlotRow = { day: string; slot: string | null; available: boolean; reason: string | null };

export async function getSlots(from: string, days = 14): Promise<ActionResult<SlotRow[]>> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return fail("Invalid date.");
  const { data, error } = await (await createClient()).rpc("booking_slots", { p_from: from, p_days: Math.min(31, Math.max(1, days)) });
  if (error) return fromDbError(error);
  return { ok: true, data: (data ?? []) as SlotRow[] };
}

// ---------------------------------------------------------------------------
// Pros
// ---------------------------------------------------------------------------
export async function claimBooking(bookingId: string): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(bookingId).success) return fail("Unknown job.");
  if (!(await rateLimit(`claim:${a.ctx.userId}`, 30, 10 * 60_000))) return fail("Too many attempts. Wait a few minutes.");
  const { error } = await (await createClient()).rpc("claim_booking", { p_booking_id: bookingId });
  if (error) return fromDbError(error, "Could not claim the job.");
  refresh(bookingId);
  return { ok: true, message: "Job is yours. The customer has been told." };
}

export async function releaseBooking(input: unknown): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  const p = releaseSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("release_booking", { p_booking_id: p.data.bookingId, p_reason: p.data.reason });
  if (error) return fromDbError(error, "Could not release the job.");
  refresh(p.data.bookingId);
  return { ok: true, message: "Released. It's back in the pool for other Pros." };
}

export async function setAvailability(value: unknown): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  const p = z.enum(["available", "off_duty"]).safeParse(value);
  if (!p.success) return fail("Choose on duty or off duty.");
  const { error } = await (await createClient()).rpc("set_my_availability", { p_availability: p.data });
  if (error) return fromDbError(error);
  revalidatePath("/pro", "layout");
  return { ok: true, message: p.data === "available" ? "You're on duty. New jobs near you will appear." : "You're off duty." };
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
export async function assignBooking(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["bookings.assign"] });
  if (!a.ok) return fail(a.error);
  const p = assignSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("assign_booking", { p_booking_id: p.data.bookingId, p_pro_id: p.data.proId, p_note: p.data.note });
  if (error) return fromDbError(error, "Could not assign the Pro.");
  refresh(p.data.bookingId);
  return { ok: true, message: "Pro assigned. They and the customer have been notified." };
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
