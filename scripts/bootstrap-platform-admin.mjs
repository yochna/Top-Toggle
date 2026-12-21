#!/usr/bin/env node
/**
 * Creates (or promotes) the first Tap & Toggle platform administrator.
 *
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *     node scripts/bootstrap-platform-admin.mjs owner@example.com "Owner Name"
 *
 * If the email has no account yet, an invite email is sent (they set a
 * password from the link). Run once per platform admin. Uses the service-role
 * key, so run it from a trusted machine only.
 */
import { createClient } from "@supabase/supabase-js";

const [email, fullName] = process.argv.slice(2);
const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!email || !url || !key) {
  console.error("Usage: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/bootstrap-platform-admin.mjs <email> [full name]");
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

const { error } = await admin.from("platform_admins").upsert({ user_id: userId, is_active: true });
if (error) throw error;
console.log(`${email} is a platform administrator (user ${userId}).`);
