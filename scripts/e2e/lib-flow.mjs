/** Shared seeding for the booking flow: a society, Pros it has approved, bookings and codes. Local Supabase only. */
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { admin, until } from "./lib.mjs";

export const must = ({ data, error }) => { if (error) throw error; return data; };
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
export const photoFile = (name) => ({ name, mimeType: "image/png", buffer: PNG });
export const hmac = (m, k) => createHmac("sha256", k).update(m).digest("hex");
/** A UPI transaction number nobody else in this run has used. */
let n = 0;
export const upiNumber = () => String(Date.now() * 100 + ((n = (n + 1) % 100))).slice(-12).replace(/^0/, "4");

export function requireLocal() {
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(process.env.NEXT_PUBLIC_SUPABASE_URL || "")) return;
  console.error("Refusing to run: NEXT_PUBLIC_SUPABASE_URL is not a local Supabase.");
  process.exit(1);
}

export async function makeStaff(userId, role) {
  const id = must(await admin.from("roles").select("id").eq("key", role).single()).id;
  must(await admin.from("staff_members").insert({ user_id: userId }));
  must(await admin.from("staff_roles").insert({ user_id: userId, role_id: id }));
}

/** Pro profile and photo ID, sent for review by the Pro themselves. */
export async function proApplies(api, userId, { name, phone, skills, pincode }) {
  const id = must(await api.rpc("save_pro_profile", { p_full_name: name, p_phone: phone, p_bio: null, p_experience_years: 5, p_skills: skills, p_base_area: "E2E", p_base_pincode: pincode, p_base_lat: null, p_base_lng: null, p_radius_km: 10, p_service_pincodes: null, p_bank_upi_id: `${name.toLowerCase().replace(/\W/g, "")}@upi` }));
  const path = `${userId}/id.png`;
  must(await api.storage.from("pro-documents").upload(path, PNG, { contentType: "image/png" }));
  const doc = must(await api.rpc("add_pro_document", { p_kind: "id_proof", p_path: path }));
  must(await api.rpc("submit_pro_application"));
  return { id, doc };
}

/** Photo ID opened and accepted, every required check passed, then approved, by the society's own admin. */
export async function societyApproves(societyApi, membershipId) {
  for (const d of must(await societyApi.rpc("society_pro_detail", { p_membership_id: membershipId })).documents.filter((x) => x.state !== "verified")) {
    must(await societyApi.rpc("society_open_document", { p_document_id: d.id }));
    must(await societyApi.rpc("review_pro_document", { p_document_id: d.id, p_state: "verified", p_note: null }));
  }
  for (const { key } of must(await admin.from("verification_items").select("key").eq("is_required", true).eq("is_active", true))) must(await societyApi.rpc("society_set_check", { p_membership_id: membershipId, p_item: key, p_state: "verified", p_note: null }));
  must(await societyApi.rpc("society_decide", { p_membership_id: membershipId, p_action: "approve", p_reason: null }));
}

export const addressArgs = (pincode, over = {}) => ({ p_id: null, p_label: "Home", p_contact_name: "Asha", p_contact_phone: "+919812345678", p_line1: "MG Road", p_line2: null, p_landmark: null, p_area: "E2E", p_city: "Pune", p_state: "MH", p_pincode: pincode, p_lat: null, p_lng: null, p_source: "none", p_flat_no: "77", p_building: "Secret Heights", ...over });

/** Books like the website: photo uploaded first, then the request. Returns the error instead of throwing, for refusals. */
export async function tryBook(api, { address, category, sub, text, urgent = false, day = null, slot = null, fee, key = randomUUID(), photos, society = null }) {
  let paths = photos;
  if (!paths) {
    paths = [`${key}/${randomUUID()}.png`];
    must(await api.storage.from("booking-media").upload(paths[0], PNG, { contentType: "image/png" }));
  }
  return api.rpc("create_booking", { p_address_id: address, p_category_id: category, p_subcategory_id: sub, p_description: text, p_priority: urgent ? "emergency" : "normal", p_date: day, p_slot: slot, p_idempotency_key: key, p_accepted_visit_fee: fee, p_photos: paths, p_society_id: society });
}
export const book = async (api, o) => must(await tryBook(api, o)).id;

/** Free times for this address, soonest first, from a few days ahead so the run doesn't depend on the clock. */
export async function freeSlots(api, category, address, from = 4) {
  const day = new Date(Date.now() + from * 864e5).toISOString().slice(0, 10);
  return must(await api.rpc("booking_slots", { p_from: day, p_days: 9, p_category_id: category, p_address_id: address })).filter((s) => s.available).map((s) => ({ day: s.day, slot: s.slot.slice(0, 5) }));
}

/**
 * Staff can't name a Pro, so a test that needs a certain one keeps the others off this
 * booking while it is approved. The approval itself is the real one, with every rule:
 * if that Pro may not have the job, nobody gets it and this returns an error.
 */
export async function tryGive(staffApi, bookingId, proId) {
  const had = must(await admin.from("booking_pro_exclusions").select("pro_id").eq("booking_id", bookingId)).map((x) => x.pro_id);
  const others = must(await admin.from("pros").select("id").eq("status", "approved").neq("id", proId)).map((x) => x.id).filter((x) => !had.includes(x));
  if (others.length) must(await admin.from("booking_pro_exclusions").upsert(others.map((pro_id) => ({ booking_id: bookingId, pro_id, reason: "e2e" })), { ignoreDuplicates: true }));
  const res = await staffApi.rpc("approve_booking", { p_booking_id: bookingId, p_note: null });
  must(await admin.from("booking_pro_exclusions").delete().eq("booking_id", bookingId).eq("reason", "e2e"));
  if (res.error) return res;
  if (!res.data.assigned) return { data: null, error: Object.assign(new Error("No eligible Pro"), { code: "NO_PRO" }) };
  if (res.data.pro_id !== proId) throw new Error("The job went to a Pro who was kept off it");
  return res;
}
export const giveTo = async (staffApi, bookingId, proId) => must(await tryGive(staffApi, bookingId, proId));

/** The customer says they paid, and finance finds the money. */
export async function payVisit(customerApi, financeApi, bookingId) {
  must(await customerApi.rpc("submit_visit_payment", { p_booking_id: bookingId, p_reference: upiNumber(), p_proof_path: null }));
  const row = must(await admin.from("visit_payments").select("id").eq("booking_id", bookingId).eq("status", "submitted").single());
  must(await financeApi.rpc("review_visit_payment", { p_id: row.id, p_received: true, p_note: null }));
}
export async function arrive(proApi, customerApi, bookingId) {
  must(await proApi.rpc("transition_booking", { p_booking_id: bookingId, p_to: "on_the_way" }));
  const code = must(await customerApi.rpc("my_arrival_code", { p_booking_id: bookingId }));
  must(await proApi.rpc("confirm_arrival_code", { p_booking_id: bookingId, p_code: code }));
}
export async function afterPhoto(proApi, bookingId) {
  const path = `${bookingId}/${randomUUID()}.png`;
  must(await proApi.storage.from("booking-media").upload(path, PNG, { contentType: "image/png" }));
  must(await proApi.rpc("add_booking_attachments", { p_booking_id: bookingId, p_kind: "after", p_paths: [path] }));
}
export async function finish(proApi, customerApi, bookingId) {
  must(await proApi.rpc("transition_booking", { p_booking_id: bookingId, p_to: "in_progress" }));
  await afterPhoto(proApi, bookingId);
  must(await proApi.rpc("transition_booking", { p_booking_id: bookingId, p_to: "work_completed" }));
  must(await proApi.rpc("confirm_completion", { p_booking_id: bookingId, p_code: must(await customerApi.rpc("my_completion_code", { p_booking_id: bookingId })).code }));
}

/** The stand-in gateway's file. Payments go in one of their own, written by rename. */
export const FAKE = process.env.FAKE_PROVIDERS_FILE;
const paidByTests = () => { try { return JSON.parse(readFileSync(`${FAKE}.paid`, "utf8")); } catch { return {}; } };
export const fake = () => { const s = JSON.parse(readFileSync(FAKE, "utf8")); return { ...s, payments: { ...paidByTests(), ...s.payments } }; };
export async function standInCheckout(page, run) {
  let k = 0;
  await page.context().exposeFunction("__payFor", (orderId) => {
    const id = `pay_${run}${String(++k).padStart(6, "0")}`;
    const all = { ...paidByTests(), [id]: { id, order_id: orderId, amount: fake().orders[orderId].amount, currency: "INR", status: "authorized", method: "upi" } };
    writeFileSync(`${FAKE}.paid.${run}`, JSON.stringify(all));
    renameSync(`${FAKE}.paid.${run}`, `${FAKE}.paid`);
    return { razorpay_payment_id: id, razorpay_order_id: orderId, razorpay_signature: hmac(`${orderId}|${id}`, process.env.RAZORPAY_KEY_SECRET) };
  });
  await page.context().route("https://checkout.razorpay.com/**", (r) => r.fulfill({ contentType: "text/javascript", body: "window.Razorpay=class{constructor(o){this.o=o}on(){}async open(){window.__opts=JSON.stringify(this.o);this.o.handler(await window.__payFor(this.o.order_id))}}" }));
}

export const statusIs = (id, status) => until(async () => must(await admin.from("bookings").select("status").eq("id", id).single()).status === status);
