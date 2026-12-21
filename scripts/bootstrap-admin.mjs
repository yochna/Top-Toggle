#!/usr/bin/env node
/**
 * Creates (or promotes) a Tap & Toggle administrator with the super_admin role.
 *
 *   npm run bootstrap:admin -- owner@example.com "Owner Name"
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY
 * from the environment (.env.local via the npm script). If the email has no
 * account yet, Supabase sends an invite email and they set a password from the
 * link. Uses the service-role key: run it from a trusted machine only.
 *
 * Staff accounts cannot also be Pros (the database refuses), so use a
 * separate email for any Pro account.
 */
import { createClient } from "@supabase/supabase-js";

const [email, fullName] = process.argv.slice(2);
const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!email || !url || !key) {
  console.error('Usage: npm run bootstrap:admin -- <email> ["Full Name"]  (needs SUPABASE_SERVICE_ROLE_KEY and the Supabase URL)');
  process.exit(1);
}
const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: existing, error: lookupErr } = await admin.from("profiles").select("id").eq("email", email.toLowerCase()).maybeSingle();
if (lookupErr) throw lookupErr;

let userId = existing?.id;
if (!userId) {
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
    data: fullName ? { full_name: fullName } : undefined,
    redirectTo: `${appUrl}/auth/callback?next=/reset-password`,
  });
  if (error) throw error;
  userId = data.user.id;
  console.log(`Invite sent to ${email}.`);
}

const { data: pro } = await admin.from("pros").select("id").eq("user_id", userId).maybeSingle();
if (pro) {
  console.error(`${email} has a Pro profile. Staff and Pro accounts must be separate; use another email.`);
  process.exit(1);
}

const { data: role, error: roleErr } = await admin.from("roles").select("id").eq("key", "super_admin").single();
if (roleErr) throw roleErr;

const { error: smErr } = await admin.from("staff_members").upsert({ user_id: userId, is_active: true, title: "Administrator" });
if (smErr) throw smErr;
const { error: srErr } = await admin.from("staff_roles").upsert({ user_id: userId, role_id: role.id }, { onConflict: "user_id,role_id" });
if (srErr) throw srErr;
console.log(`${email} is now a super admin (user ${userId}). Sign in and open /admin.`);
