"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { phoneSchema, uuidSchema } from "@/lib/validation/common";
import { DOCUMENT_KINDS } from "@/lib/pro-status";
import { leaveSchema, proProfileSchema } from "@/lib/validation/pro";

function refresh() {
  revalidatePath("/pro", "layout");
}

/** Creates or updates the caller's Pro profile. The RPC refuses staff accounts. */
export async function saveProProfile(input: unknown): Promise<ActionResult<{ id: string }>> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  if (a.ctx.isStaff) return fail("Staff accounts cannot register as a Pro.");
  const p = proProfileSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const { data, error } = await (await createClient()).rpc("save_pro_profile", {
    p_full_name: v.fullName,
    p_phone: v.phone,
    p_bio: v.bio,
    p_experience_years: v.experienceYears,
    p_skills: v.skills,
    p_base_area: v.baseArea,
    p_base_pincode: v.basePincode,
    p_base_lat: v.baseLat,
    p_base_lng: v.baseLng,
    p_radius_km: v.radiusKm,
    p_service_pincodes: v.servicePincodes,
    p_bank_upi_id: v.bankUpiId,
  });
  if (error) return fromDbError(error, "Could not save your profile.");
  refresh();
  return { ok: true, data: { id: data as string }, message: "Profile saved." };
}

/** Links an uploaded photo (pro-photos/<uid>/...) to the profile. */
export async function setProPhoto(path: string | null): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  if (path !== null && (typeof path !== "string" || !path.startsWith(`${a.ctx.userId}/`))) return fail("Invalid file.");
  const { error } = await (await createClient()).rpc("set_pro_photo", { p_path: path });
  if (error) return fromDbError(error, "Could not save the photo.");
  refresh();
  return { ok: true, message: path ? "Photo updated." : "Photo removed." };
}

/** A customer's own photo (avatars/<uid>/...). Optional and private. */
export async function setAvatar(path: string | null): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  if (path !== null && (typeof path !== "string" || !path.startsWith(`${a.ctx.userId}/`))) return fail("Invalid file.");
  const supabase = await createClient();
  const old = a.ctx.profile?.avatar_path;
  const { error } = await supabase.rpc("set_avatar", { p_path: path });
  if (error) return fromDbError(error, "Could not save the photo.");
  // RLS lets people delete only their own files. A leftover file is harmless.
  if (old && old !== path) await supabase.storage.from("avatars").remove([old]);
  revalidatePath("/app", "layout");
  return { ok: true, message: path ? "Photo updated." : "Photo removed." };
}

/** Records an uploaded document (pro-documents/<uid>/...). The bucket is private. */
export async function addProDocument(kind: string, path: string): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  if (!(DOCUMENT_KINDS as readonly string[]).includes(kind)) return fail("Choose the document type.");
  if (typeof path !== "string" || !path.startsWith(`${a.ctx.userId}/`)) return fail("Invalid file.");
  const { error } = await (await createClient()).rpc("add_pro_document", { p_kind: kind, p_path: path });
  if (error) return fromDbError(error, "Could not save the document.");
  refresh();
  return { ok: true, message: "Document uploaded." };
}

/** Sends the application to staff. The database checks that it is complete. */
export async function submitProApplication(): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  const { error } = await (await createClient()).rpc("submit_pro_application");
  if (error) return fromDbError(error, "Could not submit your application.");
  refresh();
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Submitted. We'll alert you when it's reviewed." };
}

/** Time off. RLS allows a Pro to insert/delete only their own leave rows. */
export async function addLeave(input: unknown): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok || !a.ctx.pro) return fail(a.ok ? "Set up your Pro profile first." : a.error);
  const p = leaveSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).from("pro_leaves").insert({
    pro_id: a.ctx.pro.id,
    starts_on: p.data.startsOn,
    ends_on: p.data.endsOn,
    reason: p.data.reason || null,
  });
  if (error) return fromDbError(error, "Could not save the time off.");
  refresh();
  return { ok: true, message: "Time off saved. You won't be given jobs on those days." };
}

export async function deleteLeave(id: string): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown entry.");
  const { error, count } = await (await createClient()).from("pro_leaves").delete({ count: "exact" }).eq("id", id);
  if (error) return fromDbError(error, "Could not remove it.");
  if (!count) return fail("That time off can't be removed (it may already be over).");
  refresh();
  return { ok: true, message: "Time off removed." };
}

/** During a job the number can't be edited. The Pro asks, and our team checks that it is really them. */
export async function requestPhoneChange(input: unknown): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  const p = z.object({ phone: phoneSchema, reason: z.string().trim().min(5, "Say why you need to change it now").max(300) }).safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("request_phone_change", { p_phone: p.data.phone, p_reason: p.data.reason });
  if (error) return fromDbError(error, "Could not send this.");
  refresh();
  return { ok: true, message: "Sent. Our team will call you to check." };
}
