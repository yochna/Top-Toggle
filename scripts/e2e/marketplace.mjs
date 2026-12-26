#!/usr/bin/env node
/**
 * One booking from start to finish in a real browser, against a running app
 * (APP_URL, default http://localhost:3000) and LOCAL Supabase.
 *
 *   Pro applies with a photo ID → a society admin works through the checks and
 *   approves → customer books with a description and photo → our team approves
 *   and the system picks the Pro → ₹50 by UPI, checked by our team → arrival code →
 *   estimate approved → photos of the work → completion code → rating → work
 *   paid online (stand-in gateway) → refund → book again → WhatsApp.
 *
 * Seeds its own users and a run-specific service area with the service-role
 * key, so it never touches existing data. Refuses to run against a non-local
 * Supabase URL. Start the app with scripts/e2e/fake-providers.cjs (see there);
 * without it the online-payment and WhatsApp parts are skipped and say so.
 *
 *   npm run test:e2e
 */
import { createRequire } from "node:module";
// Playwright is provided by the environment (global install), not a project dependency.
const { chromium } = createRequire(import.meta.url)("playwright");
import { APP, admin, assert, resetRateLimits, until, launch } from "./lib.mjs";
import { createUser, login, userClient } from "./lib-seed.mjs";
import { FAKE, book, fake, freeSlots, hmac, makeStaff, must, photoFile, requireLocal, standInCheckout, statusIs, tryBook, tryGive, upiNumber } from "./lib-flow.mjs";

requireLocal();
const run = Date.now().toString(36);
const pw = "E2e-pass-" + run;
const pincode = "4" + String(Date.now()).slice(-5);
const mail = (n) => `${n}-${run}@tt.test`;
const phoneNo = (n) => `9${n}${String(Date.now()).slice(-8)}`;
const SHOTS = process.env.E2E_SHOTS;
const society = `Palm Grove ${run}`;

console.log(`Run ${run}, pincode ${pincode}`);
await resetRateLimits();

// --- Seed ---------------------------------------------------------------
const [staffId] = await Promise.all([createUser(mail("staff"), pw, "Meera Ops"), createUser(mail("pro"), pw, "Ravi Patil"), createUser(mail("rival"), pw, "Sunil More"), createUser(mail("cust"), pw, "Asha Kulkarni"), createUser(mail("stranger"), pw, "Someone Else"), createUser(mail("sadmin"), pw, "Nitin Joshi"), createUser(mail("sother"), pw, "Other Admin")]);
await makeStaff(staffId, "super_admin");
must(await admin.from("service_areas").insert({ pincode, area_name: `E2E ${run}`, city: "Pune" }));
const elec = must(await admin.from("service_categories").select("id").eq("slug", "electrician").single());
const issue = must(await admin.from("service_subcategories").select("id, name").eq("category_id", elec.id).eq("is_active", true).eq("is_other", false).order("display_order").limit(1).single());
const other = must(await admin.from("service_subcategories").select("id").eq("category_id", elec.id).eq("is_active", true).eq("is_other", false).neq("id", issue.id).limit(1).single());
const bookingOf = async (id) => must(await admin.from("bookings").select("status, pro_id, visit_fee, reference, description, subcategory_id, address_id, visit_payment_status, flow").eq("id", id).single());

const browser = await launch(chromium);
const errors = [];
let shot = 0;
const snap = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${String(++shot).padStart(2, "0")}-${name}.png`, fullPage: true }); };
async function session(email, opts = {}) {
  const page = await (await browser.newContext({ baseURL: APP, viewport: { width: 390, height: 844 }, ...opts })).newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(`${email}: ${e.message}`));
  if (email) {
    await login(page, email, pw);
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  }
  return page;
}
const wide = { viewport: { width: 1280, height: 900 } };

async function apply(page, name, no) {
  await page.goto("/pro/join");
  await page.fill("#pro-phone", phoneNo(no));
  await page.fill("#pro-exp", "6");
  await page.getByRole("button", { name: "Electrician" }).click();
  await page.fill("#pro-pin", pincode);
  await page.fill("#pro-area", "Kothrud");
  await page.fill("#pro-upi", `${name}@example`);
  await page.locator("form button[type=submit]").click();
  await page.locator("#doc-kind").waitFor();
  await snap(page, `join-${name}`);
  await page.setInputFiles("#doc-file", photoFile("id.png"));
  const row = must(await admin.from("pros").select("id").eq("email", mail(no === 8 ? "pro" : "rival")).single());
  assert(await until(async () => (await admin.from("pro_documents").select("id").eq("pro_id", row.id)).data?.length), `${name}: photo ID stored`);
  await page.getByRole("button", { name: /send|submit/i }).last().click();
  assert(await until(async () => (await admin.from("pros").select("status").eq("id", row.id).single()).data?.status === "pending"), `${name}: waiting for review`);
  return row.id;
}

try {
  const spot = { geolocation: { latitude: 18.5074, longitude: 73.8077 }, permissions: ["geolocation"] };
  const [pro, rival, cust, staff, sadmin] = await Promise.all([session(mail("pro"), spot), session(mail("rival"), spot), session(mail("cust")), session(mail("staff"), wide), session(mail("sadmin"))]);
  const [proApi, rivalApi, custApi, strangerApi, sotherApi, staffApi] = await Promise.all(["pro", "rival", "cust", "stranger", "sother", "staff"].map((n) => userClient(mail(n), pw)));

  // --- Our team adds the society and its admin ----------------------------
  await staff.goto("/admin/societies");
  await staff.getByRole("button", { name: "Add a society" }).click();
  for (const [k, v] of Object.entries({ name: society, area: "Kothrud", city: "Pune", pin: pincode })) await staff.fill(`#so-${k}`, v);
  await staff.getByRole("button", { name: "Save society" }).click();
  const societyId = await until(async () => (await admin.from("society").select("id").eq("name", society).maybeSingle()).data?.id);
  await staff.getByLabel(`Add an admin to ${society}`).fill(mail("sadmin"));
  await staff.locator("form", { has: staff.getByLabel(`Add an admin to ${society}`) }).getByRole("button", { name: "Add admin" }).click();
  assert(await until(async () => (await admin.from("society_admins").select("user_id").eq("society_id", societyId)).data?.length === 1), "our team adds a society and its admin");
  await snap(staff, "admin-societies");
  const elsewhere = must(await staffApi.rpc("save_society", { p_id: null, p_name: `Elsewhere ${run}`, p_area: "Kothrud", p_city: "Pune", p_pincode: pincode, p_address: null, p_active: true }));
  must(await staffApi.rpc("set_society_admin", { p_society_id: elsewhere, p_email: mail("sother"), p_active: true }));

  // --- Pro applies; the society checks and approves ------------------------
  const [proId, rivalProId] = await Promise.all([apply(pro, "ravi", 8), apply(rival, "sunil", 7)]);
  await proApi.from("pros").update({ status: "approved" }).eq("id", proId);
  assert((await admin.from("pros").select("status").eq("id", proId).single()).data.status === "pending", "a Pro can't verify themselves");
  assert((await rivalApi.from("pro_documents").select("id").eq("pro_id", proId)).data?.length === 0, "a Pro can't list another Pro's documents");
  const doc = must(await admin.from("pro_documents").select("storage_path").eq("pro_id", proId).single());
  assert((await rivalApi.storage.from("pro-documents").createSignedUrl(doc.storage_path, 60)).error, "or open the file");
  await pro.goto("/pro/society");
  await pro.selectOption("#society", societyId);
  await pro.getByRole("button", { name: "Send application" }).click();
  const membership = (await until(async () => (await admin.from("society_pros").select("id").eq("pro_id", proId).maybeSingle()).data)).id;
  await pro.reload();
  await snap(pro, "pro-society");
  await pro.goto("/pro");
  await snap(pro, "pro-pending");
  assert((await sotherApi.rpc("society_decide", { p_membership_id: membership, p_action: "approve", p_reason: null })).error && !(await sotherApi.rpc("society_pro_detail", { p_membership_id: membership })).data, "another society's admin can't open or approve them");
  assert((await proApi.rpc("society_decide", { p_membership_id: membership, p_action: "approve", p_reason: null })).error, "nor can the Pro");

  await sadmin.goto("/society");
  await snap(sadmin, "society-home");
  await sadmin.goto(`/society/pros/${membership}`);
  assert(await sadmin.getByRole("button", { name: "Approve this Pro" }).isDisabled(), "a society can't approve before the checks are done");
  await snap(sadmin, "society-pro");
  assert((await userClient(mail("sadmin"), pw).then((a) => a.rpc("society_set_check", { p_membership_id: membership, p_item: "identity_document", p_state: "verified", p_note: null }))).error, "or pass the ID without opening it");
  await Promise.all([sadmin.context().waitForEvent("page").then((tab) => tab.close()), sadmin.getByRole("button", { name: "Open", exact: true }).click()]);
  await until(async () => (await admin.from("audit_logs").select("id").eq("action", "viewed.document").limit(1)).data);
  await sadmin.getByRole("button", { name: "Accept", exact: true }).click();
  assert(await until(async () => (await admin.from("pro_documents").select("state").eq("pro_id", proId).single()).data?.state === "verified"), "the society opens the photo ID and accepts it");
  await sadmin.reload();
  const items = must(await admin.from("verification_items").select("key").eq("is_required", true).eq("is_active", true));
  for (let left = items.length; left > 0; left--) {
    await sadmin.getByRole("button", { name: "Passed", exact: true }).first().click();
    await until(async () => (await admin.from("society_pro_checks").select("item_key").eq("membership_id", membership).eq("state", "verified")).data?.length === items.length - left + 1);
    await sadmin.waitForTimeout(150);
  }
  await sadmin.reload();
  await sadmin.getByRole("button", { name: "Approve this Pro" }).click();
  assert(await until(async () => (await admin.from("society_pros").select("status").eq("id", membership).single()).data?.status === "approved"), "the society approves after every check");
  await sadmin.reload();
  await snap(sadmin, "society-approved");
  await sadmin.goto("/society/activity");
  await snap(sadmin, "society-activity");

  await staff.goto("/admin/settings");
  await staff.fill("#s-upi", "tapandtoggle@okbank");
  await staff.getByRole("button", { name: "Save settings" }).click();
  assert(await until(async () => (await admin.from("app_settings").select("business_upi_id").single()).data?.business_upi_id === "tapandtoggle@okbank"), "business UPI ID saved in Settings");
  await pro.goto("/pro");
  await pro.getByRole("switch").click();
  assert(await until(async () => (await admin.from("pros").select("availability").eq("id", proId).single()).data?.availability === "available"), "the Pro goes on duty");
  await snap(pro, "pro-home");

  // --- Customer books ------------------------------------------------------
  await cust.goto("/app/addresses/new");
  for (const [k, v] of Object.entries({ flatNo: "4", line2: "Paud Road", area: "Kothrud", city: "Pune", pincode, contactPhone: "9876543210" })) await cust.fill(`#addr-${k}`, v);
  await cust.getByRole("button", { name: /save/i }).click();
  await cust.waitForTimeout(400);
  assert(new URL(cust.url()).pathname.endsWith("/new") && !must(await custApi.from("addresses").select("id")).length, "an address needs its building");
  await cust.fill("#addr-building", "Sai Residency");
  await cust.selectOption("#addr-society", societyId).catch(() => {});
  await snap(cust, "address");
  await cust.getByRole("button", { name: /save/i }).click();
  await cust.waitForURL((u) => !u.pathname.endsWith("/new"));
  await cust.goto("/app");
  await snap(cust, "customer-home");
  await cust.goto("/");
  await cust.getByText("Society-Approved Pros You Can Trust").first().waitFor();
  await snap(cust, "landing");
  await cust.locator(`a[href*="issue=${issue.id}"]`).click();
  await cust.waitForURL(/\/app\/book/);
  const chosen = cust.locator('[role=radiogroup][aria-label="Problem"] [aria-checked=true]');
  await chosen.waitFor();
  assert((await chosen.innerText()).includes(issue.name), "rate card opens the form with that problem chosen");
  const cont = cust.getByRole("button", { name: /^continue/i });
  const next = async () => cont.click();
  assert(await cont.isDisabled(), "a problem alone isn't enough: a description and photo are needed");
  await cust.fill("#desc", "Bedroom fan hums but doesn't spin");
  assert(await cont.isDisabled(), "nor is a description without a photo");
  await cust.getByTestId("photo-input").setInputFiles(photoFile("fan.png"));
  assert(await until(() => cont.isEnabled()), "with both, the customer can go on");
  await snap(cust, "book-what");
  await next();
  await cust.getByText("Sai Residency").first().waitFor();
  await snap(cust, "book-where");
  await next();
  await cust.getByRole("radio", { name: /Standard visit/ }).click();
  await cust.getByRole("option").nth(2).click();
  await cust.locator('[aria-label="Time"] button').first().click();
  await snap(cust, "book-when");
  await next();
  await cust.getByText("You can cancel free until we approve").waitFor();
  const review = await cust.locator("main").innerText();
  assert(/₹50/.test(review) && !/₹20|₹30|platform|commission/i.test(review), "visit charge and cancellation rule shown before sending, without the split");
  await snap(cust, "book-review");
  await cust.getByRole("button", { name: "Send request" }).click();
  await cust.waitForURL(/\/app\/jobs\/[0-9a-f-]{36}/);
  const jobId = new URL(cust.url()).pathname.split("/").pop();
  let job = await bookingOf(jobId);
  assert(job.status === "open" && job.flow === 2 && Number(job.visit_fee) === 50 && job.subcategory_id === issue.id, "the request waits for our team");
  assert(/^TT-\d{8}-\d{2,}$/.test(job.reference), `booking ID ${job.reference} has the date and a number`);
  await cust.getByText(job.reference).first().waitFor();
  await snap(cust, "job-submitted");

  // --- Our team approves and picks the Pro ---------------------------------
  assert(!(await strangerApi.from("bookings").select("id").eq("id", jobId)).data?.length, "another customer can't read the job");
  assert((await proApi.rpc("claim_booking", { p_booking_id: jobId })).error && !(await proApi.from("bookings").select("id").eq("id", jobId)).data?.length, "a Pro can't see or take a request themselves");
  assert((await staffApi.rpc("assign_booking", { p_booking_id: jobId, p_pro_id: proId, p_note: null })).error?.code === "42501", "our team can't pick a Pro by hand");
  must(await proApi.rpc("set_my_availability", { p_availability: "off_duty" }));
  assert((await tryGive(staffApi, jobId, rivalProId)).error?.code === "NO_PRO" && (await bookingOf(jobId)).status === "open", "a Pro no society has approved never gets the job, even if they are the only one left");
  await staff.goto("/admin");
  await snap(staff, "admin-home");
  await staff.goto(`/admin/jobs/${jobId}`);
  await staff.getByText("No approved Pro is free").first().waitFor();
  assert(!(await staff.getByRole("radio").count()), "the approval screen has no Pro to pick");
  await snap(staff, "admin-nobody-free");
  await staff.getByRole("button", { name: "Check again and approve" }).click();
  await staff.getByText("Not confirmed: no approved Pro is free").first().waitFor();
  assert((await bookingOf(jobId)).status === "open", "approving with nobody free confirms nothing");
  await cust.goto(`/app/jobs/${jobId}`);
  await cust.getByRole("heading", { name: "No approved Pro is free yet" }).waitFor();
  assert(!(await cust.getByRole("link", { name: /Pay ₹50/ }).count()), "the customer is told it isn't confirmed, and isn't asked to pay");
  await snap(cust, "nobody-free");
  must(await proApi.rpc("set_my_availability", { p_availability: "available" }));
  await staff.reload();
  await staff.getByText("1 approved Pro can take this").waitFor();
  await staff.getByLabel("Note to the Pro (optional)").fill("Gate 2, ask for Asha");
  await snap(staff, "admin-approve");
  await staff.getByRole("button", { name: "Approve request" }).click();
  assert(await statusIs(jobId, "assigned") && (await bookingOf(jobId)).pro_id === proId, "our team approves, and the system gives it to the eligible Pro");
  assert((await custApi.rpc("transition_booking", { p_booking_id: jobId, p_to: "cancelled", p_note: "Changed my mind" })).error, "after approval the customer can't cancel on their own");

  // --- ₹50 by UPI, checked before the Pro sets off -------------------------
  await cust.reload();
  assert((await cust.getByRole("link", { name: /Pay ₹50 with a UPI app/ }).getAttribute("href")).startsWith("upi://pay?pa=tapandtoggle@okbank&"), "the ₹50 goes to Tap & Toggle, not the Pro");
  await snap(cust, "pay-visit");
  await pro.goto(`/pro/jobs/${jobId}`);
  await snap(pro, "pro-waiting-payment");
  assert(!(await pro.getByRole("button", { name: "Start travelling" }).count()) && (await proApi.rpc("transition_booking", { p_booking_id: jobId, p_to: "on_the_way" })).error, "the Pro can't set off before it's paid");
  await custApi.from("bookings").update({ visit_payment_status: "paid" }).eq("id", jobId);
  assert((await bookingOf(jobId)).visit_payment_status === "due", "a customer can't mark it paid");
  await cust.fill("#visit-ref", upiNumber());
  await cust.getByRole("button", { name: "I've paid, check my payment" }).click();
  assert(await until(async () => (await bookingOf(jobId)).visit_payment_status === "checking"), "their payment waits for our team");
  assert((await proApi.rpc("transition_booking", { p_booking_id: jobId, p_to: "on_the_way" })).error, "and still doesn't let the Pro set off");
  await cust.reload();
  await snap(cust, "visit-checking");
  await staff.goto("/admin/visit-charges");
  await snap(staff, "admin-visit-charges");
  await staff.goto(`/admin/jobs/${jobId}`);
  await staff.getByRole("button", { name: "Money received" }).click();
  await staff.getByRole("dialog").getByRole("button", { name: "Yes, I found it" }).click();
  assert(await until(async () => (await bookingOf(jobId)).visit_payment_status === "paid"), "our team finds the money and confirms it");

  // --- Arrival code --------------------------------------------------------
  const step = async (name) => { await pro.getByRole("button", { name }).first().click(); await pro.getByRole("button", { name }).first().waitFor({ state: "detached" }); };
  await pro.reload();
  await snap(pro, "pro-ready");
  await step("Start travelling");
  await cust.reload();
  const code = (await cust.getByTestId("arrival-code").innerText()).trim();
  await snap(cust, "job-on-the-way");
  assert(/^\d{4}$/.test(code), "customer sees an arrival code");
  assert(!(await pro.content()).includes(`>${code}<`) && !(await proApi.rpc("my_arrival_code", { p_booking_id: jobId })).data && !(await proApi.from("booking_arrival_codes").select("*")).data?.length, "the Pro can't get it from us");
  await pro.locator("#arrival-code").fill(code === "1234" ? "4321" : "1234");
  await pro.getByRole("button", { name: "Confirm arrival" }).click();
  assert(await until(async () => (await admin.from("booking_code_attempts").select("ok").eq("booking_id", jobId)).data?.length === 1) && (await bookingOf(jobId)).status === "on_the_way", "a wrong code changes nothing and is recorded");
  await pro.locator("#arrival-code").fill(code);
  await snap(pro, "pro-arrival-code");
  await pro.getByRole("button", { name: "Confirm arrival" }).click();
  assert(await statusIs(jobId, "arrived"), "the right code confirms the arrival");
  const seen = JSON.stringify([must(await custApi.rpc("booking_visit_payment", { p_booking_id: jobId })), (await custApi.rpc("booking_visit_fee", { p_booking_id: jobId })).data]);
  assert(!/paise|platform|earning|pro_amount/.test(seen) && !(await custApi.from("visit_fees").select("*")).data?.length, "customer API hides the split");

  // --- Work and estimate ---------------------------------------------------
  await pro.reload();
  await step("Start work");
  must(await proApi.rpc("submit_estimate", { p_booking_id: jobId, p_description: "New capacitor", p_items: [{ kind: "material", description: "Capacitor", quantity: 1, unit_price: 350 }] }));
  assert((await proApi.rpc("transition_booking", { p_booking_id: jobId, p_to: "work_completed" })).error, "extra work waits for the customer's answer");
  await cust.reload();
  await snap(cust, "estimate");
  await cust.getByRole("button", { name: /approve/i }).first().click();
  const dlg = cust.getByRole("dialog").getByRole("button", { name: /approve/i });
  if (await dlg.count()) await dlg.first().click();
  assert(await statusIs(jobId, "in_progress"), "customer approves the estimate");

  // --- Photos and completion code -------------------------------------------
  await pro.reload();
  assert(!(await pro.getByRole("button", { name: "Work is done" }).count()) && /photo/i.test((await proApi.rpc("transition_booking", { p_booking_id: jobId, p_to: "work_completed" })).error?.message ?? ""), "the Pro can't finish without photos of the work");
  await pro.getByRole("button", { name: "Add photos of the finished work" }).click();
  await pro.getByRole("dialog").getByTestId("photo-input").setInputFiles(photoFile("done.png"));
  await pro.getByRole("dialog").getByRole("button", { name: "Upload" }).click();
  await pro.getByRole("button", { name: "Work is done" }).click();
  await pro.getByRole("button", { name: "Yes, it's done" }).click();
  assert(await statusIs(jobId, "work_completed"), "with photos, the work waits for the customer");
  await cust.reload();
  const done = (await cust.getByTestId("completion-code").innerText()).trim();
  await snap(cust, "completion-code");
  assert(/^\d{6}$/.test(done) && !(await proApi.rpc("my_completion_code", { p_booking_id: jobId })).data, "only the customer sees the completion code");
  assert((await custApi.rpc("transition_booking", { p_booking_id: jobId, p_to: "closed" })).error && (await proApi.rpc("transition_booking", { p_booking_id: jobId, p_to: "closed" })).error, "nobody can skip the code");
  await pro.reload();
  await pro.locator("#completion-code").fill(done);
  await snap(pro, "pro-completion-code");
  await pro.getByRole("button", { name: "Complete the booking" }).click();
  assert(await statusIs(jobId, "closed"), "the code completes the booking");

  // --- Rating is required ----------------------------------------------------
  const pay = must(await admin.from("payments").select("id, amount_payable, amount_paid").eq("booking_id", jobId).single());
  await cust.reload();
  await cust.getByRole("radio", { name: "2 stars" }).click();
  assert(await cust.getByRole("button", { name: "Submit rating" }).isDisabled() && (await custApi.rpc("submit_review", { p_booking_id: jobId, p_rating: 2, p_comment: null })).error, "a low rating needs a reason, in the page and in the database");
  await snap(cust, "rate-low");
  await cust.getByRole("radio", { name: "5 stars" }).click();
  await cust.getByRole("button", { name: "Submit rating" }).click();
  assert(await until(async () => (await admin.from("reviews").select("rating").eq("booking_id", jobId).maybeSingle()).data?.rating === 5), "five stars needs nothing more");
  assert((await custApi.rpc("submit_review", { p_booking_id: jobId, p_rating: 1, p_comment: "Changed my mind about it" })).error, "a booking is rated once");

  // --- Pay for the work online ----------------------------------------------
  if (FAKE) {
    await standInCheckout(cust, run);
    await cust.reload();
    await snap(cust, "pay-work");
    await cust.getByRole("button", { name: /Pay ₹.* online/ }).click();
    const paid = await until(async () => { const p = must(await admin.from("payments").select("amount_paid").eq("id", pay.id).single()); return Number(p.amount_paid) === Number(pay.amount_payable) ? p : null; });
    assert(paid, `balance of ₹${pay.amount_payable - pay.amount_paid} paid online after the server checked it`);
    assert(!(await cust.evaluate(() => window.__opts)).includes(process.env.RAZORPAY_KEY_SECRET), "secret key never reaches the browser");
    await cust.getByText(/RCT-/).first().waitFor();
    await snap(cust, "completed");
    const payId = `pay_${run}000001`;
    const hook = (event, payload, secret = process.env.RAZORPAY_WEBHOOK_SECRET) => {
      const raw = JSON.stringify({ event, payload });
      return fetch(`${APP}/api/webhooks/razorpay`, { method: "POST", headers: { "x-razorpay-signature": hmac(raw, secret), "x-razorpay-event-id": `evt_${run}_${event}` }, body: raw });
    };
    const captured = { payment: { entity: { ...fake().payments[payId], status: "captured" } } };
    assert((await hook("payment.captured", captured, "wrong")).status === 401, "webhook with a bad signature is refused");
    assert((await hook("payment.captured", captured)).status === 200 && (await hook("payment.captured", captured)).status === 200, "webhook accepted, twice");
    assert(must(await admin.from("payment_transactions").select("id").eq("payment_id", pay.id).eq("status", "succeeded").eq("method", "gateway")).length === 1, "still one payment and one receipt");
    const forged = await hook("order.paid", { payment: { entity: { id: `pay_${run}forged1`, order_id: fake().payments[payId].order_id, amount: 100, currency: "INR", status: "captured", method: "upi" } } });
    assert((await forged.json()).applied === false, "a wrong amount is not applied");

    await staff.goto(`/admin/jobs/${jobId}`);
    await snap(staff, "admin-job");
    await staff.getByRole("button", { name: "Refund online" }).click();
    await staff.fill("#or-amount", "100");
    await staff.fill("#or-reason", "Goodwill");
    await staff.getByRole("dialog").getByRole("button", { name: /^Refund/ }).click();
    const rf = await until(async () => (await admin.from("gateway_refunds").select("amount_paise").eq("status", "processed").eq("gateway_payment_id", payId).maybeSingle()).data);
    assert(rf?.amount_paise === 10000, "₹100 refunded through the gateway");
    const cron = await fetch(`${APP}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    const cj = await cron.json();
    assert(cron.status === 200 && cj.payments.configured && !cj.payments.error && !cj.whatsapp.error, "scheduled worker reconciles payments");
    assert((await fetch(`${APP}/api/cron/notifications`)).status === 401, "worker needs its secret");
  } else {
    console.log("  - online payment skipped (fake providers not loaded)");
    await cust.reload();
    const href = await cust.getByRole("link", { name: /with a UPI app/ }).getAttribute("href");
    assert(href.includes("pa=ravi@example&") && href.includes(`am=${(Number(pay.amount_payable) - Number(pay.amount_paid)).toFixed(2)}`), "without a gateway the customer pays the Pro for the work, the exact balance");
  }
  const ledger = must(await admin.from("visit_fees").select("platform_paise, pro_paise").eq("booking_id", jobId).single());
  assert(ledger.platform_paise === 2000 && ledger.pro_paise === 3000, "our own books split the ₹50 as ₹20 and ₹30");
  await Promise.all([staff.goto("/admin/payouts"), pro.goto("/pro/earnings")]);
  await staff.getByText("Ravi Patil").first().waitFor();
  await Promise.all([snap(staff, "admin-payouts"), snap(pro, "earnings")]);

  // --- Custom job -----------------------------------------------------------
  await cust.goto("/app/book");
  await snap(cust, "book-services");
  await cust.getByText("Something else").first().click();
  await cust.locator('[aria-labelledby="closest-trade"] button', { hasText: "Electrician" }).click();
  await cust.fill("#desc", "Curtain rail has come off the bedroom wall");
  await cust.getByTestId("photo-input").setInputFiles(photoFile("rail.png"));
  await until(() => cont.isEnabled());
  await next();
  await cust.getByText("Sai Residency").first().waitFor();
  await next();
  await cust.getByRole("radio", { name: /Standard visit/ }).click();
  await cust.getByRole("option").nth(3).click();
  await cust.locator('[aria-label="Time"] button').first().click();
  await next();
  await cust.getByRole("button", { name: "Send request" }).click();
  await cust.waitForURL((u) => /\/app\/jobs\/[0-9a-f-]{36}/.test(u.pathname) && !u.pathname.endsWith(jobId));
  const job2 = new URL(cust.url()).pathname.split("/").pop();
  const c2 = must(await admin.from("bookings").select("pricing_type, base_amount, description").eq("id", job2).single());
  assert(c2.pricing_type === "quotation" && Number(c2.base_amount ?? 0) === 0 && c2.description.includes("Curtain rail"), "custom request has its description and no fixed price");
  await cust.getByRole("button", { name: "Cancel booking" }).click();
  await cust.getByRole("dialog").getByRole("textbox").fill("No longer needed");
  await cust.getByRole("dialog").getByRole("button", { name: "Cancel booking" }).click();
  assert(await statusIs(job2, "cancelled"), "before approval the customer cancels on their own");
  assert(!must(await admin.from("payments").select("amount_payable").eq("booking_id", job2)).some((p) => Number(p.amount_payable) > 0), "and owes nothing");

  if (FAKE) {
    await staff.goto("/admin/settings");
    for (const [name, said] of [["Test Online payments", /accepted your test keys/], ["Test WhatsApp assistant (Business", /Connected to/], ...(process.env.WHATSAPP_AI_MODEL ? [["Test WhatsApp assistant: AI", /key and model work/]] : [])]) {
      await staff.getByRole("button", { name }).click();
      await staff.getByText(said).first().waitFor();
    }
    assert(true, "connection tests report each provider");
    await snap(staff, "admin-settings");
  }

  // --- Unsigned-in and wrong-role access ----------------------------------
  const anon = await session(null);
  for (const path of ["/app", "/pro", "/admin", "/admin/whatsapp", "/society"]) { await anon.goto(path); assert(new URL(anon.url()).pathname === "/login", `${path} needs sign-in`); }
  await cust.goto("/admin/visit-charges");
  await snap(cust, "not-staff");
  assert(new URL(cust.url()).pathname === "/not-staff" && (await cust.locator("body").innerText()).includes(mail("cust")), "a customer opening the console is told why it won't open");
  await sadmin.goto("/admin/jobs");
  assert(new URL(sadmin.url()).pathname !== "/admin/jobs", "a society admin can't open our console");
  await cust.goto("/society");
  await snap(cust, "not-society");
  assert(new URL(cust.url()).pathname === "/not-society", "a customer can't open a society's page, and is told why");
  await pro.goto("/society");
  assert(new URL(pro.url()).pathname === "/not-society", "nor can a Pro");
  // Society Admin Login: a visible link, and the account decides what opens.
  await anon.goto("/");
  await anon.getByRole("contentinfo").getByRole("link", { name: "Society Admin Login" }).click();
  await anon.getByRole("heading", { name: "Society Admin Login" }).waitFor();
  assert(new URL(anon.url()).search === "?next=%2Fsociety", "the footer link opens the society sign-in");
  await snap(anon, "society-login");
  await anon.goto("/login");
  await anon.getByRole("link", { name: /Society Admin Login/ }).click();
  await anon.getByRole("heading", { name: "Society Admin Login" }).waitFor();
  await anon.fill("#email", mail("cust"));
  await anon.fill("#password", pw);
  await anon.getByRole("button", { name: "Sign in", exact: true }).click();
  await anon.waitForURL("**/not-society");
  assert(true, "a customer who signs in there gets no society access");
  await anon.getByRole("button", { name: "Use another account" }).click();
  await anon.waitForURL(/\/login\?next/);
  await anon.fill("#email", mail("sadmin"));
  await anon.fill("#password", pw);
  await anon.getByRole("button", { name: "Sign in", exact: true }).click();
  await anon.waitForURL("**/society");
  assert(true, "the society's admin lands on their society");
  // A new account made from Society Admin Login never ends up in the customer's booking page.
  const fresh = await session(null);
  await fresh.goto("/society");
  await fresh.getByRole("link", { name: "Create an account" }).click();
  await fresh.getByRole("heading", { name: "Create your society admin account" }).waitFor();
  await fresh.fill("#fullName", "Leela Rao");
  await fresh.fill("#email", mail("newadmin"));
  await fresh.fill("#password", pw);
  await fresh.getByRole("button", { name: "Create account" }).click();
  await fresh.waitForURL("**/not-society");
  assert(!must(await admin.from("society_admins").select("*").eq("user_id", must(await admin.from("profiles").select("id").eq("email", mail("newadmin")).single()).id)).length, "signing up as a society admin opens the access page and gives no rights");
  await snap(fresh, "society-signup");
  await fresh.goto("/login?next=/society");
  assert(new URL(fresh.url()).pathname === "/not-society", "someone already signed in keeps the way to the society page too");
  await fresh.getByRole("button", { name: "Ask for access" }).click();
  await fresh.getByRole("alert").filter({ hasText: "Choose your society" }).waitFor();
  await fresh.selectOption("#sa-society", "new");
  for (const [k, v] of Object.entries({ name: `Asked ${run}`, area: "Kothrud", pincode, position: "Secretary", phone: "9876501234" })) await fresh.fill(`#sa-${k}`, v);
  await fresh.getByRole("button", { name: "Ask for access" }).click();
  await fresh.getByRole("heading", { name: "We're checking your request" }).waitFor();
  await snap(fresh, "society-waiting");
  await fresh.goto("/go");
  assert(new URL(fresh.url()).pathname === "/not-society", "while they wait, signing in brings them back to their request");
  await staff.goto("/admin");
  await staff.getByRole("link", { name: /society admin request/ }).click();
  await staff.getByRole("button", { name: `Approve Leela Rao for Asked ${run}` }).waitFor();
  await snap(staff, "admin-society-request");
  await staff.getByRole("button", { name: `Approve Leela Rao for Asked ${run}` }).click();
  await fresh.waitForURL("**/society", { timeout: 45_000 });
  assert(true, "one Approve in Admin adds the society, and their page opens by itself");
  await Promise.all([staff.goto("/admin/payments"), cust.goto("/app/account")]);
  await snap(staff, "admin-payments");

  // --- WhatsApp -----------------------------------------------------------
  if (FAKE && process.env.WHATSAPP_APP_SECRET) {
    const wa = `9198${String(Date.now()).slice(-8)}`;
    let n = 0;
    const mine = () => fake().sent.filter((m) => m.to === wa);
    const say = async (text, secret = process.env.WHATSAPP_APP_SECRET) => {
      const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { metadata: { phone_number_id: process.env.WHATSAPP_PHONE_NUMBER_ID }, messages: [{ from: wa, id: `wamid.${run}.${++n}`, type: "text", text: { body: text } }] } }] }] });
      const r = await fetch(`${APP}/api/webhooks/whatsapp`, { method: "POST", headers: { "x-hub-signature-256": `sha256=${hmac(raw, secret)}` }, body: raw });
      return { status: r.status, reply: mine().at(-1)?.body ?? "" };
    };
    const verify = (t) => fetch(`${APP}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${t}&hub.challenge=42`);
    assert((await (await verify(process.env.WHATSAPP_VERIFY_TOKEN)).text()) === "42" && (await verify("nope")).status === 403, "Meta webhook check");
    assert((await say("hi", "wrong")).status === 401, "unsigned WhatsApp message refused");
    assert(/PRICES/.test((await say("hi")).reply), "menu");
    assert(/Connect WhatsApp/.test((await say("status")).reply), "no booking details before the account is connected");
    await cust.getByRole("button", { name: "Connect WhatsApp" }).click();
    const link = (await cust.getByText(/^LINK [0-9A-F]{8}$/).innerText()).trim();
    await snap(cust, "account-whatsapp");
    assert(/Connected/.test((await say(link)).reply), "one-time code connects the account");
    const st = (await say("status")).reply;
    assert(st.includes(job.reference) && !/₹(20|30)(?![\d,])/.test(st), "status comes from the database, without the split");
    const address = must(await custApi.from("addresses").select("id").limit(1).single()).id;
    const [when, later] = await freeSlots(custApi, elec.id, address, 6);
    const b3 = { id: await book(custApi, { address, category: elec.id, sub: other.id, text: "Kitchen light flickers a lot", ...when, fee: 50 }) };
    assert(/a moment ago/.test((await tryBook(custApi, { address, category: elec.id, sub: other.id, text: "Kitchen light flickers a lot", ...later, fee: 50 })).error?.message ?? ""), "a repeat of the same job is refused");
    b3.reference = (await bookingOf(b3.id)).reference;
    assert(/Reply YES/.test((await say(`cancel ${b3.reference} going away`)).reply) && (await bookingOf(b3.id)).status === "open", "cancelling asks first");
    assert(/is cancelled/.test((await say("yes")).reply) && (await bookingOf(b3.id)).status === "cancelled", "YES cancels it in the backend");
    if (process.env.WHATSAPP_AI_MODEL) {
      assert((await say("what happened to my latest one?")).reply === `${b3.reference} is cancelled.`, "AI answer backed by a lookup is sent");
      assert(/can't confirm that/.test((await say("so am I paid up?")).reply), "AI claim the backend doesn't support is withheld");
      const chat = (message) => cust.evaluate((m) => fetch("/api/help", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: m }) }).then((r) => r.json()), message);
      assert((await chat("what happened to my latest one?")).text === `${b3.reference} is cancelled.`, "the website's help chat answers about the signed-in customer's own job");
      assert(/can't confirm that/.test((await chat("so am I paid up?")).text), "the website's help chat withholds an unsupported claim too");
      const down = (await chat("crash: what is the visit charge")).text;
      assert(/₹50/.test(down) && /UPI/.test(down) && !/₹100|₹20\b|₹30/.test(down), "when AI is down the free answers take over");
    }
    assert(/person/.test((await say("human")).reply), "hand over to a person");
    const quiet = mine().length;
    await say("anyone there?");
    assert(mine().length === quiet, "assistant stays quiet once a person has the chat");
    await staff.goto(`/admin/whatsapp?c=${wa}`);
    await staff.getByLabel("Reply").fill("Hi, Meera here.");
    await staff.getByRole("button", { name: "Send", exact: true }).click();
    assert(await until(async () => mine().at(-1)?.body === "Hi, Meera here."), "staff reply is sent");
    await staff.reload();
    await snap(staff, "admin-whatsapp");
    await say("STOP");
    const stopped = mine().length;
    await say("hello?");
    assert(mine().length === stopped, "nothing is sent after STOP");
  } else console.log("  - WhatsApp skipped (fake providers or settings missing)");

  // --- Same repair again ---------------------------------------------------
  await cust.goto(`/app/jobs/${jobId}`);
  await cust.getByRole("link", { name: "Book again" }).click();
  await cust.waitForURL(/\/app\/book/);
  await cust.waitForTimeout(600);
  await snap(cust, "book-again");
  assert((await bookingOf(jobId)).status === "closed" && (await cust.locator("main").innerText()).includes(issue.name), "Book again keeps the problem and leaves the old booking alone");

  assert(errors.length === 0, `no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
  console.log("Marketplace e2e: ok");
} catch (e) {
  for (const c of browser.contexts()) for (const p of c.pages()) await snap(p, "FAIL").catch(() => {});
  throw e;
} finally {
  await browser.close();
}
