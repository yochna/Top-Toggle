"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { authorize } from "@/lib/auth/authorize";
import { publicEnv } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/common";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { holidaySchema, inviteStaffSchema, schedulingSchema, societyProfileSchema, STAFF_ROLES } from "@/lib/validation/settings";

const PATH = "/admin/settings";

export async function updateSocietyProfile(input: unknown): Promise<ActionResult> {
  const a = await authorize("society.manage");
  if (!a.ok) return fail(a.error);
  const p = societyProfileSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const { error, count } = await createClient()
    .from("societies")
    .update({ name: v.name, address_line: v.addressLine, city: v.city, state: v.state, pincode: v.pincode, contact_email: v.contactEmail, contact_phone: v.contactPhone }, { count: "exact" })
    .eq("id", a.auth.societyId);
  if (error) return fromDbError(error);
  if (!count) return fail("You don't have permission to do that.");
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Society profile saved." };
}

export async function updateScheduling(input: unknown): Promise<ActionResult> {
  const a = await authorize("society.manage");
  if (!a.ok) return fail(a.error);
  const p = schedulingSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const { error, count } = await createClient()
    .from("society_settings")
    .update(
      {
        working_days: Array.from(new Set(v.workingDays)).sort(),
        work_start: v.workStart,
        work_end: v.workEnd,
        slot_minutes: v.slotMinutes,
        max_bookings_per_slot: v.maxBookingsPerSlot,
        booking_horizon_days: v.bookingHorizonDays,
        cancel_cutoff_hours: v.cancelCutoffHours,
        reschedule_cutoff_hours: v.rescheduleCutoffHours,
        emergency_enabled: v.emergencyEnabled,
        emergency_contact_phone: v.emergencyContactPhone,
        share_bookings_with_household: v.shareBookingsWithHousehold,
        technicians_set_own_availability: v.techniciansSetOwnAvailability,
      },
      { count: "exact" },
    )
    .eq("society_id", a.auth.societyId);
  if (error) return fromDbError(error);
  if (!count) return fail("You don't have permission to do that.");
  revalidatePath(PATH);
  return { ok: true, message: "Scheduling settings saved." };
}

export async function addHoliday(input: unknown): Promise<ActionResult> {
  const a = await authorize("society.manage");
  if (!a.ok) return fail(a.error);
  const p = holidaySchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await createClient()
    .from("society_holidays")
    .insert({ society_id: a.auth.societyId, holiday_on: p.data.holidayOn, name: p.data.name, allows_emergency: p.data.allowsEmergency });
  if (error) return error.code === "23505" ? fail("There is already a holiday on that date.") : fromDbError(error);
  revalidatePath(PATH);
  return { ok: true, message: "Holiday added." };
}

export async function removeHoliday(id: string): Promise<ActionResult> {
  const a = await authorize("society.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown holiday.");
  const { error, count } = await createClient().from("society_holidays").delete({ count: "exact" }).eq("id", id).eq("society_id", a.auth.societyId);
  if (error) return fromDbError(error);
  if (!count) return fail("Holiday not found.");
  revalidatePath(PATH);
  return { ok: true, message: "Holiday removed." };
}

/**
 * Adds an administrator or helpdesk member. Existing accounts get the role
 * directly; new emails get a Supabase invite (needs the service-role key,
 * which is used only to look up / invite the account — the role itself is
 * granted through an RLS-checked RPC as the signed-in admin).
 */
export async function inviteStaff(input: unknown): Promise<ActionResult> {
  const a = await authorize("roles.manage");
  if (!a.ok) return fail(a.error);
  const p = inviteStaffSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  if (!(await rateLimit(`staff-invite:${a.auth.ctx.userId}`, 30, 60 * 60_000))) return fail("Too many invites. Try again later.");
  if (!hasServiceRole()) return fail("Adding team members needs SUPABASE_SERVICE_ROLE_KEY on the server. It isn't configured yet.");
  const admin = createAdminClient();
  const { email, fullName, role } = p.data;
  const { data: existing } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
  let userId = existing?.id as string | undefined;
  let message = `${email} added to the team.`;
  if (!userId) {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      data: fullName ? { full_name: fullName } : undefined,
      redirectTo: `${publicEnv.appUrl()}/auth/callback?next=/reset-password`,
    });
    if (error || !data.user) {
      console.error("[settings] invite", error?.message);
      return fail("Could not send the invite email.");
    }
    userId = data.user.id;
    message = `Invitation sent to ${email}.`;
  }
  const { error } = await createClient().rpc("society_set_staff_role", { p_society_id: a.auth.societyId, p_user_id: userId, p_role_key: role, p_grant: true });
  if (error) return fromDbError(error);
  revalidatePath(PATH);
  return { ok: true, message };
}

export async function removeStaffRole(userId: string, role: string): Promise<ActionResult> {
  const a = await authorize("roles.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(userId).success || !(STAFF_ROLES as readonly string[]).includes(role)) return fail("Invalid change.");
  if (userId === a.auth.ctx.userId && role === "society_admin") return fail("You can't remove your own administrator access. Ask another administrator.");
  const { error } = await createClient().rpc("society_set_staff_role", { p_society_id: a.auth.societyId, p_user_id: userId, p_role_key: role, p_grant: false });
  if (error) {
    if (/last/i.test(error.message ?? "")) return fail("A society needs at least one administrator.");
    return fromDbError(error);
  }
  revalidatePath(PATH);
  return { ok: true, message: "Access removed." };
}

export async function setRolePermission(roleId: string, permission: string, on: boolean): Promise<ActionResult> {
  const a = await authorize("roles.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(roleId).success || !(PERMISSIONS as readonly string[]).includes(permission)) return fail("Invalid change.");
  const supabase = createClient();
  const { data: role } = await supabase.from("roles").select("key").eq("id", roleId).eq("society_id", a.auth.societyId).maybeSingle();
  if (!role) return fail("Unknown role.");
  if (role.key === "society_admin") return fail("Administrator permissions are fixed so nobody gets locked out.");
  const { error } = on
    ? await supabase.from("role_permissions").upsert({ role_id: roleId, permission_key: permission }, { onConflict: "role_id,permission_key", ignoreDuplicates: true })
    : await supabase.from("role_permissions").delete().eq("role_id", roleId).eq("permission_key", permission);
  if (error) return fromDbError(error);
  revalidatePath(PATH);
  return { ok: true };
}
