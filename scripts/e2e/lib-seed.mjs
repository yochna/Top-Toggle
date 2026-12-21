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

/** A signed-in API client for a test user (anon key + password), to drive RPCs as that user. */
export async function userClient(email, password) {
  const { createClient } = await import("@supabase/supabase-js");
  const c = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return c;
}

/** Active society with a tower, one flat + linked resident, and a linked electrician. */
export async function seedServiceSociety({ run, password, name = "Seed Court" }) {
  const emails = { admin: `adm-${run}@tt.test`, resident: `res-${run}@tt.test`, tech: `tech-${run}@tt.test` };
  const { societyId } = await createSocietyWithAdmin({ name: `${name} ${run}`, code: `S${run.slice(-5).toUpperCase()}`, adminEmail: emails.admin, password });
  await admin.from("societies").update({ status: "active" }).eq("id", societyId);
  await createUser(emails.resident, password, "Rita Resident");
  await createUser(emails.tech, password, "Tariq Tech");
  const { data: bld } = await admin.from("buildings").insert({ society_id: societyId, name: "Tower A", code: "A" }).select("id").single();
  const { data: apt } = await admin.from("apartments").insert({ society_id: societyId, building_id: bld.id, number: "A-101" }).select("id").single();
  const { error: re } = await admin.from("apartment_residents").insert({ society_id: societyId, apartment_id: apt.id, full_name: "Rita Resident", email: emails.resident, phone: "+919800000011" });
  if (re) throw re;
  const { data: elec } = await admin.from("service_categories").select("id").eq("society_id", societyId).eq("slug", "electrician").single();
  const { data: tech, error: te } = await admin.from("technicians").insert({ society_id: societyId, full_name: "Tariq Tech", phone: "+919800000022", email: emails.tech }).select("id").single();
  if (te) throw te;
  await admin.from("technician_skills").insert({ society_id: societyId, technician_id: tech.id, category_id: elec.id });
  return { societyId, apartmentId: apt.id, electricianId: elec.id, technicianId: tech.id, emails };
}
