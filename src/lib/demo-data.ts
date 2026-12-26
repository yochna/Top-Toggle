import "server-only";
import { randomUUID } from "node:crypto";
import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { publicEnv } from "@/lib/env";
import { demoOpen, type DemoRole } from "@/lib/demo";

/** Says SAMPLE ID - DEMO ONLY, and shows no real person. */
const SAMPLE_ID = Buffer.from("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", "base64");
export const demoEmail = (who: string) => `${who}@demo.tapandtoggle.example`;
const PINCODE = "411001";
const SOCIETY = "Demo Heights";

type Db = SupabaseClient;
function must<T>({ data, error }: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (error) throw new Error(`Demo data: ${error.message}`);
  return data as NonNullable<T>;
}

async function account(db: Db, who: string, name: string): Promise<string> {
  const had = must(await db.from("profiles").select("id").eq("email", demoEmail(who)).limit(1))[0];
  if (had) {
    // Anyone can sign up with any email. Only an account made here is a demo
    // account: people can't write app_metadata themselves.
    const { data, error } = await db.auth.admin.getUserById(had.id);
    if (error || data.user.app_metadata.demo !== true) throw new Error(`Demo data: ${who} is not a demo account.`);
    return had.id as string;
  }
  const { data, error } = await db.auth.admin.createUser({ email: demoEmail(who), email_confirm: true, app_metadata: { demo: true }, user_metadata: { full_name: name } });
  if (error) throw new Error(`Demo data: ${error.message}`);
  return data.user.id;
}
/** A one-time key made on the server. Call it only for accounts checked above. Demo accounts have no password to leak. */
export async function demoKey(who: string): Promise<string> {
  const { data, error } = await createAdminClient().auth.admin.generateLink({ type: "magiclink", email: demoEmail(who) });
  if (error) throw new Error(`Demo sign-in: ${error.message}`);
  return data.properties.hashed_token;
}
/** Acts as that person, so the demo goes through the same rules as everybody else. */
async function as(who: string): Promise<Db> {
  const c = createSupabaseClient(publicEnv.supabaseUrl(), publicEnv.supabaseAnonKey(), { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.verifyOtp({ type: "magiclink", token_hash: await demoKey(who) });
  if (error) throw new Error(`Demo sign-in: ${error.message}`);
  return c;
}

const PEOPLE: Record<string, string> = { customer: "Asha (demo)", pro: "Ravi (demo)", plumber: "Imran (demo)", newpro: "Sunil (demo)", society: "Meera (demo)", admin: "Demo Admin" };
export const DEMO_ACCOUNT: Record<DemoRole, string> = { customer: "customer", pro: "pro", society: "society", admin: "admin" };

/**
 * Makes the demo people and their data the first time. Safe to run again: each
 * step looks before it adds. The caller has checked that the demo is allowed.
 * On the live database it only adds demo rows: no setting or area is changed.
 */
export async function prepareDemo(): Promise<void> {
  const own = demoOpen();
  const db = createAdminClient();
  const done = must(await db.from("bookings").select("id, profiles!inner(email)").eq("profiles.email", demoEmail("customer")).limit(1));
  if (done.length) return void (await Promise.all(Object.entries(PEOPLE).map(([who, name]) => account(db, who, name))));
  // An open demo must not run on a database with real people in it.
  const others = must(await db.from("profiles").select("id").not("email", "like", "%@demo.tapandtoggle.example").not("email", "like", "%@tt.test").limit(1));
  if (own && others.length) throw new Error("This database already has other accounts, so demo data was not added.");

  const ids: Record<string, string> = {};
  for (const [who, name] of Object.entries(PEOPLE)) ids[who] = await account(db, who, name);
  const role = must(await db.from("roles").select("id").eq("key", "super_admin").single()).id;
  must(await db.from("staff_members").upsert({ user_id: ids.admin, is_active: true, title: "Demo" }).select("user_id"));
  must(await db.from("staff_roles").upsert({ user_id: ids.admin, role_id: role }).select("user_id"));
  must(await db.from("service_areas").upsert({ pincode: PINCODE, area_name: "Camp", city: "Pune", is_active: true }, { ignoreDuplicates: true }).select("pincode"));
  if (own) must(await db.from("app_settings").update({ business_upi_id: "demo@example" }).eq("id", true).is("business_upi_id", null).select("id"));

  const [admin, society, customer] = await Promise.all([as("admin"), as("society"), as("customer")]);
  const societyId = must(await db.from("society").select("id").eq("name", SOCIETY).limit(1))[0]?.id
    ?? must(await admin.rpc("save_society", { p_id: null, p_name: SOCIETY, p_area: "Camp", p_city: "Pune", p_pincode: PINCODE, p_address: null, p_active: true }));
  must(await admin.rpc("set_society_admin", { p_society_id: societyId, p_email: demoEmail("society"), p_active: true }));

  const cats = must(await db.from("service_categories").select("id, slug").in("slug", ["electrician", "plumber"]));
  const cat = (slug: string) => cats.find((c) => c.slug === slug)!.id as string;
  // Two approved Pros, and one left for the society admin to check.
  await Promise.all(([["pro", "electrician", "+919000000001", true], ["plumber", "plumber", "+919000000002", true], ["newpro", "electrician", "+919000000003", false]] as const).map(async ([who, trade, phone, approve]) => {
    const api = await as(who);
    let pro = must(await db.from("pros").select("id, status").eq("user_id", ids[who]).limit(1))[0];
    if (!pro) {
      const id = must(await api.rpc("save_pro_profile", { p_full_name: PEOPLE[who], p_phone: phone, p_bio: "Demo profile", p_experience_years: 6, p_skills: [cat(trade)], p_base_area: "Camp", p_base_pincode: PINCODE, p_base_lat: null, p_base_lng: null, p_radius_km: 10, p_service_pincodes: [], p_bank_upi_id: "demo@example" }));
      pro = { id, status: "draft" };
    }
    if (pro.status === "draft") {
      const path = `${ids[who]}/${randomUUID()}.png`;
      must(await api.storage.from("pro-documents").upload(path, SAMPLE_ID, { contentType: "image/png" }));
      must(await api.rpc("add_pro_document", { p_kind: "id_proof", p_path: path }));
      must(await api.rpc("submit_pro_application"));
    }
    const m = must(await db.from("society_pros").select("id, status").eq("pro_id", pro.id).limit(1))[0] ?? { id: must(await api.rpc("apply_to_society", { p_society_id: societyId })), status: "pending" };
    if (!approve) return;
    if (m.status === "pending") {
      for (const d of (must(await society.rpc("society_pro_detail", { p_membership_id: m.id })) as { documents: { id: string; state: string }[] }).documents.filter((x) => x.state !== "verified")) {
        must(await society.rpc("society_open_document", { p_document_id: d.id }));
        must(await society.rpc("review_pro_document", { p_document_id: d.id, p_state: "verified", p_note: null }));
      }
      for (const { key } of must(await db.from("verification_items").select("key").eq("is_required", true).eq("is_active", true))) must(await society.rpc("society_set_check", { p_membership_id: m.id, p_item: key, p_state: "verified", p_note: null }));
      must(await society.rpc("society_decide", { p_membership_id: m.id, p_action: "approve", p_reason: null }));
    }
    must(await api.rpc("set_my_availability", { p_availability: "available" }));
  }));

  // A home in the demo society, and one request waiting for approval. This comes last: it marks the demo as ready.
  const address = must(await db.from("addresses").select("id").eq("user_id", ids.customer).limit(1))[0]?.id
    ?? must(await customer.rpc("save_address", { p_id: null, p_label: "Home", p_contact_name: "Asha", p_contact_phone: "+919000000009", p_line1: "", p_line2: null, p_landmark: null, p_area: "Camp", p_city: "Pune", p_state: "MH", p_pincode: PINCODE, p_lat: null, p_lng: null, p_source: "none", p_make_default: true, p_flat_no: "101", p_building: SOCIETY, p_society_id: societyId }));
  const day = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  const slot = (must(await customer.rpc("booking_slots", { p_from: day, p_days: 9, p_category_id: cat("electrician"), p_address_id: address })) as { day: string; slot: string; available: boolean }[]).find((s) => s.available);
  const key = randomUUID();
  const photo = `${key}/${randomUUID()}.png`;
  must(await customer.storage.from("booking-media").upload(photo, SAMPLE_ID, { contentType: "image/png" }));
  const fee = must(await db.from("visit_fee_config").select("amount_paise").single()).amount_paise / 100;
  must(await customer.rpc("create_booking", { p_address_id: address, p_category_id: cat("electrician"), p_subcategory_id: null, p_description: "Demo: the bedroom fan makes a noise", p_priority: "normal", p_date: slot?.day, p_slot: slot?.slot, p_idempotency_key: key, p_accepted_visit_fee: fee, p_photos: [photo], p_society_id: societyId }));
}
