"use server";

import { logPrivateView } from "@/lib/audit";
import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/common";
import { areaSchema, categorySchema, pricingSchema, slugify, subcategorySchema } from "@/lib/validation/services";
import { autoApproveSchema, holidaySchema, settingsSchema } from "@/lib/validation/settings";

// ---------------------------------------------------------------------------
// Pro status
// ---------------------------------------------------------------------------
export async function reviewPro(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["pros.approve"] });
  if (!a.ok) return fail(a.error);
  const p = z.object({ proId: uuidSchema, action: z.enum(["approve", "reject", "suspend", "reinstate", "deactivate", "reactivate"]), note: z.string().trim().max(500).optional() }).safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("review_pro", { p_pro_id: p.data.proId, p_action: p.data.action, p_note: p.data.note || null });
  if (error) return fromDbError(error, "Could not update the Pro.");
  revalidatePath("/admin", "layout");
  const done = {
    approve: "Identity checked. They need a society's approval to get jobs.",
    reject: "Rejected. They've been told what to change.",
    suspend: "Suspended. Jobs they hadn't started came back to your team.",
    reinstate: "Reinstated.",
    deactivate: "Deactivated. Jobs they hadn't started came back to your team.",
    reactivate: "Moved back to Pending for a new check.",
  };
  return { ok: true, message: done[p.data.action] };
}

export async function reviewProDocument(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["pros.approve"] });
  if (!a.ok) return fail(a.error);
  const p = z.object({ documentId: uuidSchema, state: z.enum(["verified", "rejected"]), note: z.string().trim().max(500).optional() }).safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("review_pro_document", { p_document_id: p.data.documentId, p_state: p.data.state, p_note: p.data.note || null });
  if (error) return fromDbError(error, "Could not update the document.");
  revalidatePath("/admin", "layout");
  return { ok: true, message: p.data.state === "verified" ? "Document verified." : "Document rejected." };
}

/**
 * Approves a pending Pro in one step: accepts the photo ID staff just looked at,
 * then the account. Takes that document's id, so an ID swapped in meanwhile isn't
 * accepted unseen. review_pro() still refuses without a verified photo ID.
 */
export async function verifyPro(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["pros.approve"] });
  if (!a.ok) return fail(a.error);
  const p = z.object({ proId: uuidSchema, documentId: uuidSchema }).safeParse(input);
  if (!p.success) return fromZod(p.error);
  const s = await createClient();
  const { data: doc } = await s.from("pro_documents").select("state, kind").eq("id", p.data.documentId).eq("pro_id", p.data.proId).maybeSingle();
  if (!doc || doc.kind !== "id_proof") return fail("Photo ID not found. Refresh the page.");
  if (doc.state === "rejected") return fail("That photo ID was rejected. Ask the Pro for a new one.");
  if (doc.state === "pending") {
    const r = await s.rpc("review_pro_document", { p_document_id: p.data.documentId, p_state: "verified", p_note: null });
    if (r.error) return fromDbError(r.error, "Could not accept the photo ID.");
  }
  const { error } = await s.rpc("review_pro", { p_pro_id: p.data.proId, p_action: "approve", p_note: null });
  revalidatePath("/admin", "layout");
  if (error) return fromDbError(error, "Could not verify the Pro.");
  return { ok: true, message: "Identity checked. They need a society's approval to get jobs." };
}

/** Opens an ID document through a one-minute signed link. RLS on storage repeats the check. */
export async function openProDocument(documentId: string): Promise<ActionResult<{ url: string }>> {
  const a = await authorize({ anyOf: ["pros.approve"] });
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(documentId).success) return fail("Unknown document.");
  const supabase = await createClient();
  const { data: doc, error } = await supabase.from("pro_documents").select("storage_path").eq("id", documentId).maybeSingle();
  if (error || !doc) return fail("Document not found.");
  const { data } = await supabase.storage.from("pro-documents").createSignedUrl(doc.storage_path, 60);
  if (!data?.signedUrl) return fail("Could not open the document.");
  await logPrivateView("pro_document", documentId);
  return { ok: true, data: { url: data.signedUrl } };
}

// ---------------------------------------------------------------------------
// Catalogue (RLS: services.manage / pricing.manage)
// ---------------------------------------------------------------------------
export async function saveCategory(input: unknown): Promise<ActionResult<{ id: string }>> {
  const a = await authorize({ anyOf: ["services.manage"] });
  if (!a.ok) return fail(a.error);
  const p = categorySchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const row = {
    name: v.name,
    description: v.description,
    icon: v.icon,
    display_order: v.displayOrder,
    estimated_duration_minutes: v.estimatedDurationMinutes,
    allow_emergency: v.allowEmergency,
    is_active: v.isActive,
  };
  const s = await createClient();
  const r = v.id
    ? await s.from("service_categories").update(row).eq("id", v.id).select("id").single()
    : await s.from("service_categories").insert({ ...row, slug: `${slugify(v.name)}-${Math.random().toString(36).slice(2, 6)}` }).select("id").single();
  if (r.error) return fromDbError(r.error, "Could not save the service.");
  revalidatePath("/admin/services");
  revalidatePath("/", "layout");
  updateTag("catalogue");
  return { ok: true, data: { id: r.data.id }, message: v.id ? "Service updated." : "Service added." };
}

export async function saveSubcategory(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["services.manage"] });
  if (!a.ok) return fail(a.error);
  const p = subcategorySchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const s = await createClient();
  const row = { category_id: v.categoryId, name: v.name, is_other: v.isOther, is_active: v.isActive };
  const { error } = v.id ? await s.from("service_subcategories").update(row).eq("id", v.id) : await s.from("service_subcategories").insert(row);
  if (error) return fromDbError(error, "Could not save the issue type.");
  revalidatePath("/admin/services");
  updateTag("catalogue");
  return { ok: true, message: v.id ? "Issue type updated." : "Issue type added." };
}

/** Replaces the active price for a category (or one issue type) with a new row; old rows are kept inactive for history. */
export async function savePricing(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["pricing.manage"] });
  if (!a.ok) return fail(a.error);
  const p = pricingSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const s = await createClient();
  let off = s.from("service_pricing").update({ is_active: false }).eq("category_id", v.categoryId).eq("is_active", true);
  off = v.subcategoryId ? off.eq("subcategory_id", v.subcategoryId) : off.is("subcategory_id", null);
  const { error: e1 } = await off;
  if (e1) return fromDbError(e1, "Could not update the price.");
  const { error } = await s.from("service_pricing").insert({
    category_id: v.categoryId, subcategory_id: v.subcategoryId, pricing_type: v.pricingType, amount: v.amount, notes: v.notes, is_active: true,
  });
  if (error) return fromDbError(error, "Could not save the price.");
  revalidatePath("/admin/services");
  revalidatePath("/", "layout");
  updateTag("catalogue");
  return { ok: true, message: "Price saved. New jobs use it; existing jobs keep their price." };
}

export async function removeIssuePrice(categoryId: string, subcategoryId: string): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["pricing.manage"] });
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(categoryId).success || !uuidSchema.safeParse(subcategoryId).success) return fail("Unknown price.");
  const { error } = await (await createClient()).from("service_pricing").update({ is_active: false }).eq("category_id", categoryId).eq("subcategory_id", subcategoryId).eq("is_active", true);
  if (error) return fromDbError(error);
  revalidatePath("/admin/services");
  updateTag("catalogue");
  return { ok: true, message: "Issue price removed. The service price applies." };
}

export async function saveArea(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["areas.manage"] });
  if (!a.ok) return fail(a.error);
  const p = areaSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const { error } = await (await createClient()).from("service_areas").upsert({ pincode: v.pincode, area_name: v.areaName, city: v.city, state: v.state, is_active: v.isActive });
  if (error) return fromDbError(error, "Could not save the area.");
  revalidatePath("/admin/areas");
  updateTag("service-areas");
  return { ok: true, message: `Pincode ${v.pincode} saved.` };
}

// ---------------------------------------------------------------------------
// Settings & team (RLS: settings.manage / staff.manage)
// ---------------------------------------------------------------------------
export async function saveSettings(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["settings.manage"] });
  if (!a.ok) return fail(a.error);
  const p = settingsSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const { error, count } = await (await createClient()).from("app_settings").update({
    business_name: v.businessName, support_phone: v.supportPhone, support_email: v.supportEmail, business_upi_id: v.businessUpiId,
    working_days: v.workingDays, work_start: v.workStart, work_end: v.workEnd, slot_minutes: v.slotMinutes,
    max_bookings_per_slot: v.maxBookingsPerSlot, booking_horizon_days: v.bookingHorizonDays,
    travel_buffer_minutes: v.travelBufferMinutes, slot_lead_minutes: v.slotLeadMinutes,
    late_alert_minutes: v.lateAlertMinutes, overrun_alert_minutes: v.overrunAlertMinutes, payment_alert_minutes: v.paymentAlertMinutes, unsettled_alert_hours: v.unsettledAlertHours,
    emergency_enabled: v.emergencyEnabled, unclaimed_alert_minutes: v.unclaimedAlertMinutes,
    default_radius_km: v.defaultRadiusKm, max_radius_km: v.maxRadiusKm,
  }, { count: "exact" }).eq("id", true);
  if (error) return fromDbError(error, "Could not save settings.");
  if (!count) return fail("You don't have permission to change settings.");
  revalidatePath("/", "layout");
  return { ok: true, message: "Settings saved." };
}

export async function saveAutoApprove(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["settings.manage"] });
  if (!a.ok) return fail(a.error);
  const p = autoApproveSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const { error, count } = await (await createClient()).from("app_settings").update({
    auto_approve: v.on, auto_approve_max: v.max, auto_approve_known_only: v.knownOnly, auto_approve_issues: v.issues,
  }, { count: "exact" }).eq("id", true);
  if (error) return fromDbError(error, "Could not save automatic approval.");
  if (!count) return fail("You don't have permission to change settings.");
  revalidatePath("/admin/settings");
  return { ok: true, message: v.on ? "Automatic approval is on." : "Automatic approval is off." };
}

export async function addHoliday(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["settings.manage"] });
  if (!a.ok) return fail(a.error);
  const p = holidaySchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).from("holidays").upsert({ holiday_on: p.data.holidayOn, name: p.data.name });
  if (error) return fromDbError(error, "Could not save the holiday.");
  revalidatePath("/admin/settings");
  return { ok: true, message: "Holiday saved. No slots are offered that day." };
}

export async function removeHoliday(day: string): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["settings.manage"] });
  if (!a.ok) return fail(a.error);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return fail("Unknown date.");
  const { error } = await (await createClient()).from("holidays").delete().eq("holiday_on", day);
  if (error) return fromDbError(error);
  revalidatePath("/admin/settings");
  return { ok: true, message: "Holiday removed." };
}

export async function setStaffRole(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["staff.manage"] });
  if (!a.ok) return fail(a.error);
  const p = z.object({ userId: uuidSchema, roleId: uuidSchema, on: z.boolean() }).safeParse(input);
  if (!p.success) return fromZod(p.error);
  if (p.data.userId === a.ctx.userId) return fail("You can't change your own roles.");
  const s = await createClient();
  const { error } = p.data.on
    ? await s.from("staff_roles").insert({ user_id: p.data.userId, role_id: p.data.roleId })
    : await s.from("staff_roles").delete().eq("user_id", p.data.userId).eq("role_id", p.data.roleId);
  if (error) return fromDbError(error, "Could not change the role.");
  revalidatePath("/admin/team");
  return { ok: true, message: p.data.on ? "Role added." : "Role removed." };
}

export async function setStaffActive(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["staff.manage"] });
  if (!a.ok) return fail(a.error);
  const p = z.object({ userId: uuidSchema, active: z.boolean() }).safeParse(input);
  if (!p.success) return fromZod(p.error);
  if (p.data.userId === a.ctx.userId) return fail("You can't deactivate yourself.");
  const { error, count } = await (await createClient()).from("staff_members").update({ is_active: p.data.active }, { count: "exact" }).eq("user_id", p.data.userId);
  if (error) return fromDbError(error, "Could not update the team member.");
  if (!count) return fail("Team member not found.");
  revalidatePath("/admin/team");
  return { ok: true, message: p.data.active ? "Access restored." : "Access removed." };
}

// --- Payouts, feedback and low ratings --------------------------------------
/** Records money already sent to a Pro. The database refuses more than is owed and a number used before. */
export async function recordPayout(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["visit_fees.manage"] });
  if (!a.ok) return fail(a.error);
  const p = z.object({ proId: uuidSchema, amount: z.coerce.number().positive("Enter the amount").max(1_000_000), reference: z.string().trim().regex(/^\d{12}$/, "Enter the 12-digit UPI number") }).safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("record_pro_payout", { p_pro_id: p.data.proId, p_amount: p.data.amount, p_reference: p.data.reference, p_note: null });
  if (error) return fromDbError(error, "Could not record the payout.");
  revalidatePath("/admin/payouts");
  revalidatePath("/pro", "layout");
  return { ok: true, message: "Payout recorded. The Pro has been told." };
}

export async function updateFeedback(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["complaints.manage"] });
  if (!a.ok) return fail(a.error);
  const p = z.object({ id: uuidSchema, status: z.enum(["pending", "in_progress", "resolved"]), notes: z.string().trim().max(2000), resolution: z.string().trim().max(1000) }).safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("update_feedback", { p_id: p.data.id, p_status: p.data.status, p_notes: p.data.notes, p_resolution: p.data.resolution });
  if (error) return fromDbError(error, "Could not save this.");
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Saved." };
}

export async function handleReview(id: string, note: string): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["complaints.manage"] });
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown rating.");
  const { error } = await (await createClient()).rpc("handle_review", { p_review_id: id, p_note: String(note ?? "").slice(0, 1000) });
  if (error) return fromDbError(error, "Could not save this.");
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Marked as handled." };
}

/** A Pro's request to change their number during a job. The note says how staff made sure it was them. */
export async function decidePhoneChange(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["pros.approve"] });
  if (!a.ok) return fail(a.error);
  const p = z.object({ id: uuidSchema, approve: z.boolean(), note: z.string().trim().min(10, "Write at least 10 characters").max(500) }).safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("decide_phone_change", { p_id: p.data.id, p_approve: p.data.approve, p_note: p.data.note });
  if (error) return fromDbError(error, "Could not save this.");
  revalidatePath("/admin", "layout");
  return { ok: true, message: p.data.approve ? "Number changed. Their society must call it before they get new jobs." : "Declined. The Pro has been told." };
}
