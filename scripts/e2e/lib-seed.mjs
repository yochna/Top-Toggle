/** Service-role seeding helpers for e2e scripts (local Supabase only). */
import { admin } from "./lib.mjs";

export async function createUser(email, password, fullName) {
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
  if (error) throw error;
  return data.user.id;
}

export async function login(page, email, password) {
  await page.goto("/login");
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click("form:has(#password) button[type=submit]");
}

/** A signed-in API client for a test user (anon key + password), to drive RPCs as that user. */
export async function userClient(email, password) {
  const { createClient } = await import("@supabase/supabase-js");
  const c = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return c;
}
