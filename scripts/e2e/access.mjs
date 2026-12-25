/**
 * Who can reach what, asked straight from the API with real sessions, so no
 * screen gets in the way: strangers, other customers, other Pros and another
 * society's admin try every booking and society call on somebody else's job.
 * Then staff take a job back from a Pro who never arrives. Local Supabase only.
 */
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { APP, admin, assert, launch, resetRateLimits } from "./lib.mjs";
import { createUser, login, userClient } from "./lib-seed.mjs";
import { PNG, addressArgs, arrive, book, finish, freeSlots, giveTo, tryGive, makeStaff, must, payVisit, proApplies, requireLocal, societyApproves, statusIs, upiNumber } from "./lib-flow.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");

requireLocal();
const run = `x${Date.now().toString(36)}`, pw = `E2e-pass-${run}`, pincode = `5${String(Date.now()).slice(-5)}`, shots = process.env.E2E_SHOTS;
const mail = (n) => `${n}-${run}@tt.test`;
await resetRateLimits();
const people = ["owner", "cust", "other", "pro", "pro2", "sadmin", "sadmin2"];
const ids = Object.fromEntries(await Promise.all(people.map(async (n) => [n, await createUser(mail(n), pw, `T ${n}`)])));
await makeStaff(ids.owner, "super_admin");
must(await admin.from("service_areas").insert({ pincode, area_name: `E2E ${run}`, city: "Pune" }));
const cat = must(await admin.from("service_categories").select("id").eq("slug", "plumber").single()).id;
const sub = must(await admin.from("service_subcategories").select("id").eq("category_id", cat).eq("is_active", true).eq("is_other", false).limit(1))[0].id;
const api = Object.fromEntries(await Promise.all(people.map(async (n) => [n, await userClient(mail(n), pw)])));
const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
const newSociety = async (name, who) => {
  const id = must(await api.owner.rpc("save_society", { p_id: null, p_name: `${name} ${run}`, p_area: "E2E", p_city: "Pune", p_pincode: pincode, p_address: null, p_active: true }));
  must(await api.owner.rpc("set_society_admin", { p_society_id: id, p_email: mail(who), p_active: true }));
  return id;
};
const [one, two] = [await newSociety("First", "sadmin"), await newSociety("Second", "sadmin2")];
const phone = (n) => `+91${n}${String(Date.now()).slice(-8)}`;
const pro = await proApplies(api.pro, ids.pro, { name: "Ravi Joshi", phone: phone(96), skills: [cat], pincode });
const pro2 = await proApplies(api.pro2, ids.pro2, { name: "Sunil More", phone: phone(95), skills: [cat], pincode });
const member = must(await api.pro.rpc("apply_to_society", { p_society_id: one }));

// --- Societies keep to themselves --------------------------------------------
const refused = (r) => {
  // A call that doesn't exist proves nothing about who may make it.
  if (/^PGRST/.test(r.error?.code ?? "") && !/^PGRST3|PGRST116/.test(r.error.code)) throw r.error;
  return Boolean(r.error) || r.data === null || r.data === false || (Array.isArray(r.data) && !r.data.length);
};
const [doc] = must(await admin.from("pro_documents").select("id, storage_path").eq("pro_id", pro.id));
for (const [fn, args] of [
  ["society_pro_detail", { p_membership_id: member }], ["society_overview", { p_society_id: one }], ["society_open_document", { p_document_id: doc.id }],
  ["society_set_check", { p_membership_id: member, p_item: "identity_document", p_state: "verified", p_note: null }],
  ["society_decide", { p_membership_id: member, p_action: "approve", p_reason: null }], ["review_pro_document", { p_document_id: doc.id, p_state: "verified", p_note: null }],
  ["set_society_admin", { p_society_id: one, p_email: mail("sadmin2"), p_active: true }], ["save_society", { p_id: one, p_name: "Taken over", p_area: "x", p_city: "x", p_pincode: pincode, p_address: null, p_active: true }],
]) {
  const by = ["sadmin2", "pro", "cust"].filter((w) => !(w === "pro" && fn === "society_open_document"));
  const got = await Promise.all([anon, ...by.map((w) => api[w])].map((c) => c.rpc(fn, args)));
  assert(got.every(refused), `${fn}: refused for another society's admin, the Pro and strangers`);
}
assert((await api.sadmin2.storage.from("pro-documents").createSignedUrl(doc.storage_path, 60)).error, "another society's admin can't open the photo ID");
assert((await api.sadmin.rpc("society_decide", { p_membership_id: member, p_action: "approve", p_reason: null })).error, "nobody is approved while checks are missing");
for (const w of ["sadmin", "pro", "cust"]) {
  const role = must(await admin.from("roles").select("id").eq("key", "super_admin").single()).id;
  await api[w].from("staff_members").insert({ user_id: ids[w] });
  await api[w].from("staff_roles").insert({ user_id: ids[w], role_id: role });
  await api[w].from("society_admins").insert({ society_id: two, user_id: ids[w] });
}
assert(!must(await admin.from("staff_members").select("user_id").in("user_id", [ids.sadmin, ids.pro, ids.cust])).length, "a society admin, Pro or customer can't make themselves staff");
await societyApproves(api.sadmin, member);
await societyApproves(api.sadmin2, must(await api.pro2.rpc("apply_to_society", { p_society_id: two })));
for (const w of ["pro", "pro2"]) must(await api[w].rpc("set_my_availability", { p_availability: "available" }));

// --- A real job, and everybody else -------------------------------------------
const address = must(await api.cust.rpc("save_address", addressArgs(pincode)));
const slots = await freeSlots(api.cust, cat, address);
const jobArgs = { address, category: cat, sub, text: "Bathroom tap keeps running", ...slots[0], fee: 50 };
const job = await book(api.cust, jobArgs);
const everything = async () => JSON.stringify(await Promise.all([
  admin.from("bookings").select("*").eq("id", job), admin.from("booking_status_history").select("*").eq("booking_id", job).order("created_at"), ...["visit_payments", "booking_attachments", "cancellation_requests", "reviews", "complaints", "booking_estimates", "payments", "booking_internal_notes"].map((t) => admin.from(t).select("*").eq("booking_id", job)),
].map(async (q) => must(await q))));
const calls = (id) => [
  ["transition_booking", { p_booking_id: id, p_to: "cancelled", p_note: "x" }], ["transition_booking", { p_booking_id: id, p_to: "on_the_way" }], ["transition_booking", { p_booking_id: id, p_to: "work_completed" }],
  ["assign_booking", { p_booking_id: id, p_pro_id: pro2.id, p_note: null }], ["approve_booking", { p_booking_id: id, p_note: null }], ["change_booking_pro", { p_booking_id: id, p_reason: "not wanted" }], ["booking_outlook", { p_booking_id: id }], ["reject_booking", { p_booking_id: id, p_reason: "not wanted" }], ["release_booking", { p_booking_id: id, p_reason: "not wanted" }], ["take_back_booking", { p_booking_id: id, p_reason: "not wanted" }],
  ["reschedule_booking", { p_booking_id: id, p_date: slots[3].day, p_slot: slots[3].slot, p_note: null }], ["request_cancellation", { p_booking_id: id, p_reason: "not wanted" }],
  ["my_arrival_code", { p_booking_id: id }], ["my_completion_code", { p_booking_id: id }], ["confirm_arrival_code", { p_booking_id: id, p_code: "1234" }], ["confirm_completion", { p_booking_id: id, p_code: "123456" }], ["office_confirm_arrival", { p_booking_id: id, p_note: "I was there" }], ["resend_completion_code", { p_booking_id: id }],
  ["submit_visit_payment", { p_booking_id: id, p_reference: upiNumber(), p_proof_path: null }], ["waive_visit_charge", { p_booking_id: id, p_note: "free" }], ["set_amount_payable", { p_booking_id: id, p_amount: 1, p_reason: "cheap" }], ["record_payment", { p_booking_id: id, p_amount: 1, p_method: "cash", p_reference: null, p_paid_at: null, p_notes: null }], ["record_refund", { p_booking_id: id, p_amount: 50, p_reason: "refund", p_reference: upiNumber() }],
  ["submit_estimate", { p_booking_id: id, p_description: "Extra work", p_items: [{ kind: "labour", description: "x", quantity: 1, unit_price: 1 }] }], ["submit_review", { p_booking_id: id, p_rating: 5, p_comment: null }], ["raise_complaint", { p_booking_id: id, p_subject: "Bad work", p_description: "Not happy at all", p_wants_revisit: true }],
  ["add_booking_attachments", { p_booking_id: id, p_kind: "after", p_paths: [`${id}/${randomUUID()}.png`] }], ["add_internal_note", { p_booking_id: id, p_body: "note" }], ["update_my_location", { p_booking_id: id, p_lat: 18.5, p_lng: 73.8, p_accuracy: 5 }],
  ["job_contact", { p_booking_id: id }], ["booking_visit_payment", { p_booking_id: id }], ["booking_visit_fee", { p_booking_id: id }], ["booking_online_payments", { p_booking_id: id }], ["booking_payee", { p_booking_id: id }], ["booking_pro_card", { p_booking_id: id }], ["suggest_pros", { p_booking_id: id }],
];
const outsiders = { stranger: anon, "another customer": api.other, "another Pro": api.pro2, "another society's admin": api.sadmin2 };
const nobodyElse = async (stage) => {
  const before = await everything();
  for (const [who, c] of Object.entries(outsiders)) {
    const through = [];
    for (const [fn, args] of calls(job)) if (!refused(await c.rpc(fn, args))) through.push(fn);
    for (const t of ["bookings", "booking_status_history", "booking_attachments", "visit_payments", "payments", "booking_estimates", "booking_internal_notes", "pro_locations", "booking_arrival_codes", "booking_completion_codes", "booking_fee_splits", "visit_fees", "cancellation_requests"]) {
      const { data: rows, error } = (await c.from(t).select("*").eq(t === "bookings" ? "id" : "booking_id", job));
      if (error && !["42501"].includes(error.code)) throw error;
      if (rows?.length) through.push(`read ${t}`);
    }
    assert(!through.length, `${stage}: ${calls(job).length} calls and 13 tables refused for ${who}${through.length ? ` (${through})` : ""}`);
  }
  assert(before === (await everything()), `${stage}: nothing about the job changed`);
};
await nobodyElse("waiting for approval");
for (const [fn, args] of [["assign_booking", { p_booking_id: job, p_pro_id: pro.id, p_note: null }], ["approve_booking", { p_booking_id: job, p_note: null }], ["change_booking_pro", { p_booking_id: job, p_reason: "someone else" }], ["waive_visit_charge", { p_booking_id: job, p_note: "free" }], ["take_back_booking", { p_booking_id: job, p_reason: "not wanted" }], ["office_confirm_arrival", { p_booking_id: job, p_note: "they came" }]]) assert((await api.cust.rpc(fn, args)).error, `the customer can't call ${fn} on their own booking`);

assert((await api.owner.rpc("assign_booking", { p_booking_id: job, p_pro_id: pro.id, p_note: null })).error?.code === "42501", "even the owner can't pick the Pro, through the API either");
await giveTo(api.owner, job, pro.id);
assert((await api.pro.rpc("transition_booking", { p_booking_id: job, p_to: "on_the_way" })).error, "the Pro can't set off before the visit charge is confirmed");
must(await api.cust.rpc("submit_visit_payment", { p_booking_id: job, p_reference: upiNumber(), p_proof_path: null }));
const { id: claim } = must(await admin.from("visit_payments").select("id").eq("booking_id", job).single());
for (const w of ["cust", "pro", "sadmin"]) assert((await api[w].rpc("review_visit_payment", { p_id: claim, p_received: true, p_note: null })).error, `${w} can't confirm the payment`);
assert((await api.pro.rpc("transition_booking", { p_booking_id: job, p_to: "on_the_way" })).error, "a customer's claim to have paid isn't enough to set off");
assert((await api.cust.rpc("transition_booking", { p_booking_id: job, p_to: "cancelled", p_note: "changed my mind" })).error, "after approval the customer can't cancel through the API either");
await nobodyElse("approved, payment being checked");
must(await api.owner.rpc("review_visit_payment", { p_id: claim, p_received: true, p_note: null }));
must(await api.pro.rpc("transition_booking", { p_booking_id: job, p_to: "on_the_way" }));
await nobodyElse("on the way");
assert((await api.pro.rpc("my_arrival_code", { p_booking_id: job })).error || !(await api.pro.rpc("my_arrival_code", { p_booking_id: job })).data, "the Pro can't read the arrival code");

// --- Photos belong to their own job ------------------------------------------------
const mine = must(await admin.from("booking_attachments").select("storage_path").eq("booking_id", job).limit(1))[0].storage_path;
for (const [who, c] of Object.entries(outsiders)) assert((await c.storage.from("booking-media").createSignedUrl(mine, 60)).error, `${who} can't open the job's photos`);
await api.cust.storage.from("booking-media").upload(mine, Buffer.concat([PNG, Buffer.from("x")]), { contentType: "image/png", upsert: true });
assert(Buffer.from(await must(await admin.storage.from("booking-media").download(mine)).arrayBuffer()).equals(PNG), "a photo can't be swapped once the job has it");
assert((await api.pro2.storage.from("booking-media").upload(`${job}/${randomUUID()}.png`, PNG, { contentType: "image/png" })).error, "another Pro can't add photos to the job");

// --- Staff take the job back from a Pro who never arrives ---------------------------
const browser = await launch(chromium);
try {
  const errors = [];
  const page = await (await browser.newContext({ baseURL: APP, viewport: { width: 1280, height: 900 } })).newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, mail("owner"), pw);
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto(`/admin/jobs/${job}`);
  await page.getByRole("button", { name: "Take the job back" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Two hours late and not answering");
  if (shots) await page.screenshot({ path: `${shots}/x01-take-back.png` });
  await page.getByRole("dialog").getByRole("button", { name: "Take the job back" }).click();
  assert(await statusIs(job, "open"), "our team takes the job back");
  await page.reload();
  await page.getByText("Two hours late and not answering").first().waitFor();
  if (shots) await page.screenshot({ path: `${shots}/x02-taken-back.png`, fullPage: true });
  assert(must(await admin.from("bookings").select("visit_payment_status").eq("id", job).single()).visit_payment_status === "paid", "what the customer paid stays paid");
  assert((await api.pro.rpc("transition_booking", { p_booking_id: job, p_to: "on_the_way" })).error && refused(await api.pro.rpc("job_contact", { p_booking_id: job })), "the first Pro loses the job and the customer's contact");
  assert(!JSON.stringify(must(await api.cust.from("booking_status_history").select("*").eq("booking_id", job))).includes("not answering"), "the customer never sees our note about the Pro");
  await giveTo(api.owner, job, pro2.id);
  await arrive(api.pro2, api.cust, job);
  await finish(api.pro2, api.cust, job);
  assert(await statusIs(job, "closed"), "another Pro finishes it without a second charge");

  // --- A society takes its approval back ---------------------------------------------
  assert((await api.cust.rpc("submit_review", { p_booking_id: job, p_rating: 2, p_comment: null })).error, "a low rating needs a reason, through the API too");
  must(await api.cust.rpc("submit_review", { p_booking_id: job, p_rating: 4, p_comment: null }));
  must(await api.sadmin.rpc("society_decide", { p_membership_id: member, p_action: "suspend", p_reason: "Residents complained" }));
  const next = await book(api.cust, { ...jobArgs, ...slots[5] });
  assert((await tryGive(api.owner, next, pro.id)).error, "a Pro whose approval was taken back can't be given a job, even by our team");
  await giveTo(api.owner, next, pro2.id);
  await payVisit(api.cust, api.owner, next);
  assert(!errors.length, `no page errors ${errors.join(" | ")}`);
  console.log("Access e2e: ok");
} finally {
  await browser.close();
}
