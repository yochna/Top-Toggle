/** Service-role seeding helpers for e2e scripts (local Supabase only). */
import { admin } from "./lib.mjs";

export async function createUser(email, password, fullName) {
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
  if (error) throw error;
  return data.user.id;
}

/** Society with one administrator, as the platform console would create it. */
export async function createSocietyWithAdmin({ name, code, adminEmail, password }) {
  const { data: soc, error } = await admin.from("societies").insert({ name, code, city: "Pune" }).select("id").single();
  if (error) throw error;
  const uid = await createUser(adminEmail, password, "Asha Admin");
  const { data: mem, error: e2 } = await admin.from("society_members").insert({ society_id: soc.id, user_id: uid }).select("id").single();
  if (e2) throw e2;
  const { data: role } = await admin.from("roles").select("id").eq("society_id", soc.id).eq("key", "society_admin").single();
  const { error: e3 } = await admin.from("user_roles").insert({ society_id: soc.id, member_id: mem.id, role_id: role.id });
  if (e3) throw e3;
  return { societyId: soc.id, adminId: uid };
}

export async function login(page, email, password) {
  await page.goto("/login");
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click("form:has(#password) button[type=submit]");
}
