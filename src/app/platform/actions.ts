"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { getContext } from "@/lib/auth/context";
import { publicEnv } from "@/lib/env";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { createSocietySchema, inviteAdminSchema, societyStatusSchema } from "@/lib/validation/platform";
import { uuidSchema } from "@/lib/validation/common";
import { rateLimit } from "@/lib/rate-limit";

async function assertPlatformAdmin() {
  const ctx = await getContext();
  if (!ctx?.isPlatformAdmin) return null;
  return ctx;
}

export async function createSociety(input: unknown): Promise<ActionResult<{ id: string; adminInvite?: string }>> {
  const ctx = await assertPlatformAdmin();
  if (!ctx) return fail("Only platform administrators can create societies.");
  const parsed = createSocietySchema.safeParse(input);
  if (!parsed.success) return fromZod(parsed.error);
  const v = parsed.data;

  const supabase = createClient();
  const { data: id, error } = await supabase.rpc("platform_create_society", {
    p_name: v.name,
    p_code: v.code,
    p_city: v.city || null,
    p_state: v.state || null,
    p_pincode: v.pincode || null,
    p_address_line: v.addressLine || null,
    p_contact_email: v.contactEmail,
    p_contact_phone: v.contactPhone,
    p_plan_code: v.plan,
  });
  if (error) {
    if (error.code === "23505") return fail("That society code is already taken.", { code: "Code already in use" });
    return fromDbError(error, "Could not create the society.");
  }

  let adminInvite: string | undefined;
  if (v.adminEmail) {
    const res = await inviteSocietyAdmin(id as string, { email: v.adminEmail, fullName: v.adminName });
    adminInvite = res.ok ? res.message : `Society created, but the admin invite failed: ${res.error}`;
  }
  revalidatePath("/platform", "layout");
  return { ok: true, data: { id: id as string, adminInvite } };
}

/**
 * Adds a society administrator. Existing accounts are attached directly; new
 * emails receive a Supabase invite (requires the service-role key).
 */
export async function inviteSocietyAdmin(societyId: string, input: unknown): Promise<ActionResult> {
  const ctx = await assertPlatformAdmin();
  if (!ctx) return fail("Only platform administrators can add society admins.");
  if (!uuidSchema.safeParse(societyId).success) return fail("Unknown society.");
  const parsed = inviteAdminSchema.safeParse(input);
  if (!parsed.success) return fromZod(parsed.error);
  const { email, fullName } = parsed.data;
  if (!(await rateLimit(`invite:${ctx.userId}`, 30, 60 * 60_000))) return fail("Too many invites. Try again later.");

  const supabase = createClient();
  const { data: existing } = await supabase.from("profiles").select("id").eq("email", email).maybeSingle();

  let userId = existing?.id as string | undefined;
  let message = `${email} is now an administrator.`;
  if (!userId) {
    if (!hasServiceRole()) {
      return fail("Inviting new users needs SUPABASE_SERVICE_ROLE_KEY on the server. Ask them to sign up first, then add them here.");
    }
    const { data, error } = await createAdminClient().auth.admin.inviteUserByEmail(email, {
      data: fullName ? { full_name: fullName } : undefined,
      redirectTo: `${publicEnv.appUrl()}/auth/callback?next=/reset-password`,
    });
    if (error || !data.user) {
      console.error("[platform] invite", error?.message);
      return fail(error?.message?.includes("already") ? "That email already has an account." : "Could not send the invite email.");
    }
    userId = data.user.id;
    message = `Invite sent to ${email}. They'll set a password from the email link.`;
  }

  const { error } = await supabase.rpc("platform_add_society_admin", { p_society_id: societyId, p_user_id: userId });
  if (error) return fromDbError(error, "Could not grant administrator access.");
  revalidatePath(`/platform/societies/${societyId}`);
  return { ok: true, message };
}

export async function setSocietyStatus(societyId: string, input: unknown): Promise<ActionResult> {
  const ctx = await assertPlatformAdmin();
  if (!ctx) return fail("Only platform administrators can change a society's status.");
  if (!uuidSchema.safeParse(societyId).success) return fail("Unknown society.");
  const parsed = societyStatusSchema.safeParse(input);
  if (!parsed.success) return fromZod(parsed.error);
  const { error } = await createClient().rpc("platform_set_society_status", {
    p_society_id: societyId,
    p_status: parsed.data.status,
    p_reason: parsed.data.reason || null,
  });
  if (error) return fromDbError(error, "Could not update status.");
  revalidatePath("/platform", "layout");
  return { ok: true, message: `Society is now ${parsed.data.status}.` };
}
