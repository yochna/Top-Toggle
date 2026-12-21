"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/common";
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
  const { data, error } = await createClient().rpc("save_pro_profile", {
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
    p_bank_upi_id: v.bankUpiId || null,
    p_bank_account_holder: v.bankAccountHolder || null,
    p_bank_account_number: v.bankAccountNumber || null,
    p_bank_ifsc: v.bankIfsc || null,
  });
  if (error) return fromDbError(error, "Could not save your profile.");
  refresh();
  return { ok: true, data: { id: data as string }, message: "Profile saved. You're ready to take jobs." };
}

/** Links an uploaded photo (pro-photos/<uid>/...) to the profile. */
export async function setProPhoto(path: string): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  if (typeof path !== "string" || !path.startsWith(`${a.ctx.userId}/`)) return fail("Invalid file.");
  const { error } = await createClient().rpc("set_pro_photo", { p_path: path });
  if (error) return fromDbError(error, "Could not save the photo.");
  refresh();
  return { ok: true, message: "Photo updated." };
}

/** Time off. RLS allows a Pro to insert/delete only their own leave rows. */
export async function addLeave(input: unknown): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok || !a.ctx.pro) return fail(a.ok ? "Set up your Pro profile first." : a.error);
  const p = leaveSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await createClient().from("pro_leaves").insert({
    pro_id: a.ctx.pro.id,
    starts_on: p.data.startsOn,
    ends_on: p.data.endsOn,
    reason: p.data.reason || null,
  });
  if (error) return fromDbError(error, "Could not save the time off.");
  refresh();
  return { ok: true, message: "Time off saved. You won't see jobs on those days." };
}

export async function deleteLeave(id: string): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown entry.");
  const { error, count } = await createClient().from("pro_leaves").delete({ count: "exact" }).eq("id", id);
  if (error) return fromDbError(error, "Could not remove it.");
  if (!count) return fail("That time off can't be removed (it may already be over).");
  refresh();
  return { ok: true, message: "Time off removed." };
}
