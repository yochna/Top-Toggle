#!/usr/bin/env node
/**
 * Creates (or promotes) a Tap & Toggle administrator with the super_admin role.
 *
 *   npm run bootstrap:admin -- owner@example.com "Owner Name"
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY
 * from the environment (.env.local via the npm script). If the email has no
 * account yet, one is created without a password; the owner sets it through
 * "Forgot password" on the site, which proves they own the inbox. Uses the
 * service-role key: run it from a trusted machine only.
 *
 * Anyone can sign up with an email before its owner does, so an account that
 * already exists is only promoted with --existing, after you check it is yours.
 *
 * Staff accounts cannot also be Pros (the database refuses), so use a
 * separate email for any Pro account.
 */
import { createClient } from "@supabase/supabase-js";

const argv = process.argv.slice(2);
const allowExisting = argv.includes("--existing");
const [email, fullName] = argv.filter((a) => a !== "--existing");
const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!email || !url || !key) {
  console.error('Usage: npm run bootstrap:admin -- <email> ["Full Name"] [--existing]  (needs SUPABASE_SERVICE_ROLE_KEY and the Supabase URL)');
  process.exit(1);
}
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: existing, error: lookupErr } = await admin.from("profiles").select("id").eq("email", email.toLowerCase()).maybeSingle();
if (lookupErr) throw lookupErr;

let userId = existing?.id;
if (!userId) {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: fullName ? { full_name: fullName } : undefined,
  });
  if (error) throw error;
  userId = data.user.id;
  console.log(`Account created for ${email}. Open the site, choose "Forgot password" and set one.`);
} else if (!allowExisting) {
  console.error(`${email} already has an account. If you made it yourself, run this again with --existing, then set a new password through "Forgot password" (that signs out anyone else).`);
  process.exit(1);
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
