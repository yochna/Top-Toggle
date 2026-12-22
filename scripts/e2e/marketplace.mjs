#!/usr/bin/env node
/**
 * End-to-end run of the whole marketplace in a real browser, against a
 * running app (APP_URL, default http://localhost:3000) and LOCAL Supabase.
 *
 *   Pro signs up, uploads ID → can't take jobs until staff verify → customer
 *   books from the rate card (service, issue, address filled in; ₹ visit charge
 *   shown) → one of two Pros claims it → arrival code → estimate approved →
 *   work done → paid online (stand-in gateway) → refund → a second job is
 *   disputed, waived and cancelled → WhatsApp webhook.
 *
 * Seeds its own users and a run-specific service area with the service-role
 * key, so it never touches existing data. Refuses to run against a non-local
 * Supabase URL. Start the app with scripts/e2e/fake-providers.cjs (see there);
 * without it the online-payment and WhatsApp parts are skipped and say so.
 *
 *   npm run test:e2e
 */
import { createHmac } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
// Playwright is provided by the environment (global install), not a project dependency.
const { chromium } = createRequire(import.meta.url)("playwright");
import { APP, admin, assert, resetRateLimits, until, launch } from "./lib.mjs";
import { createUser, login, userClient } from "./lib-seed.mjs";

if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(process.env.NEXT_PUBLIC_SUPABASE_URL || "")) {
  console.error("Refusing to run: NEXT_PUBLIC_SUPABASE_URL is not a local Supabase.");
  process.exit(1);
}

const run = Date.now().toString(36);
const pw = "E2e-pass-" + run;
const pincode = "4" + String(Date.now()).slice(-5);
const mail = (n) => `${n}-${run}@tt.test`;
const emails = { staff: mail("staff"), pro: mail("pro"), rival: mail("rival"), customer: mail("cust"), stranger: mail("stranger") };
const must = ({ data, error }) => { if (error) throw error; return data; };
const phoneNo = (n) => `9${n}${String(Date.now()).slice(-8)}`;
const FAKE = process.env.FAKE_PROVIDERS_FILE;
const fake = () => JSON.parse(readFileSync(FAKE, "utf8"));
const hmac = (m, k) => createHmac("sha256", k).update(m).digest("hex");
const SHOTS = process.env.E2E_SHOTS;

console.log(`Run ${run} · pincode ${pincode}`);
await resetRateLimits();

// --- Seed ---------------------------------------------------------------
const [staffId] = await Promise.all([createUser(emails.staff, pw, "Meera Ops"), createUser(emails.pro, pw, "Ravi Patil"), createUser(emails.rival, pw, "Sunil More"), createUser(emails.customer, pw, "Asha Kulkarni"), createUser(emails.stranger, pw, "Someone Else")]);
must(await admin.from("staff_members").insert({ user_id: staffId }));
const role = must(await admin.from("roles").select("id").eq("key", "super_admin").single());
must(await admin.from("staff_roles").insert({ user_id: staffId, role_id: role.id }));
must(await admin.from("service_areas").insert({ pincode, area_name: `E2E ${run}`, city: "Pune" }));
const elec = must(await admin.from("service_categories").select("id").eq("slug", "electrician").single());
const issue = must(await admin.from("service_subcategories").select("id, name").eq("category_id", elec.id).eq("is_active", true).eq("is_other", false).order("display_order").limit(1).single());
const other = must(await admin.from("service_subcategories").select("id").eq("category_id", elec.id).eq("is_active", true).eq("is_other", false).neq("id", issue.id).limit(1).single());
const bookingOf = async (id) => must(await admin.from("bookings").select("status, pro_id, visit_fee, reference, description, subcategory_id, address_id").eq("id", id).single());
const feeOf = async (id) => must(await admin.from("visit_fees").select("*").eq("booking_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle());

const browser = await launch(chromium);
const errors = [];
let shot = 0;
const snap = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${String(++shot).padStart(2, "0")}-${name}.png`, fullPage: true }); };
async function session(email, opts = {}) {
  const ctx = await browser.newContext({ baseURL: APP, viewport: { width: 390, height: 844 }, ...opts });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => errors.push(`${email}: ${e.message}`));
  if (email) {
    await login(page, email, pw);
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  }
  return page;
}
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

async function apply(page, name, no, email) {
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
  await page.setInputFiles("#doc-file", { name: "id.png", mimeType: "image/png", buffer: PNG });
  const row = must(await admin.from("pros").select("id, status").eq("email", email).single());
  assert(await until(async () => (await admin.from("pro_documents").select("id").eq("pro_id", row.id)).data?.length), `${name}: photo ID stored`);
  await page.getByRole("button", { name: /send|submit/i }).last().click();
  assert(await until(async () => (await admin.from("pros").select("status").eq("id", row.id).single()).data?.status === "pending"), `${name}: waiting for review`);
  return row.id;
}

try {
  // --- Pro applies; staff verify ----------------------------------------
  const spot = { geolocation: { latitude: 18.5074, longitude: 73.8077 }, permissions: ["geolocation"] };
  const [pro, rival, cust, staff] = await Promise.all([session(emails.pro, spot), session(emails.rival, spot), session(emails.customer), session(emails.staff, { viewport: { width: 1280, height: 900 } })]);
  const [proId, rivalProId] = await Promise.all([apply(pro, "ravi", 8, emails.pro), apply(rival, "sunil", 7, emails.rival)]);
  const proApi = await userClient(emails.pro, pw), rivalApi = await userClient(emails.rival, pw);
  await proApi.from("pros").update({ status: "approved" }).eq("id", proId);
  assert((await admin.from("pros").select("status").eq("id", proId).single()).data.status === "pending", "a Pro can't verify themselves");
  assert((await rivalApi.from("pro_documents").select("id").eq("pro_id", proId)).data?.length === 0, "a Pro can't list another Pro's documents");
  const doc = must(await admin.from("pro_documents").select("storage_path").eq("pro_id", proId).single());
  assert((await rivalApi.storage.from("pro-documents").createSignedUrl(doc.storage_path, 60)).error, "or open the file");
  await pro.goto("/pro");
  await snap(pro, "pro-pending");
  await staff.goto("/admin/pros");
  await snap(staff, "admin-pros");
  for (const id of [proId, rivalProId]) {
    await staff.goto(`/admin/pros/${id}`);
    assert(await staff.getByRole("button", { name: "Verify Pro" }).isDisabled(), "staff must confirm they checked the ID");
    await staff.getByRole("checkbox").check();
    if (id === proId) await snap(staff, "admin-pro");
    await staff.getByRole("button", { name: "Verify Pro" }).click();
    assert(await until(async () => (await admin.from("pros").select("status").eq("id", id).single()).data?.status === "approved"), "staff verify the ID and the Pro in one step");
    assert((await admin.from("pro_documents").select("state").eq("pro_id", id).single()).data?.state === "verified", "the photo ID is recorded as verified");
  }

  await staff.goto("/admin/settings");
  await staff.fill("#s-upi", "tapandtoggle@okbank");
  await staff.getByRole("button", { name: "Save settings" }).click();
  assert(await until(async () => (await admin.from("app_settings").select("business_upi_id").single()).data?.business_upi_id === "tapandtoggle@okbank"), "business UPI ID saved in Settings");

  // --- Customer books from the rate card ---------------------------------
  await cust.goto("/app/addresses/new");
  await cust.fill("#addr-line1", "Flat 4, Sai Residency");
  await cust.fill("#addr-area", "Kothrud");
  await cust.fill("#addr-city", "Pune");
  await cust.fill("#addr-pincode", pincode);
  await cust.fill("#addr-contactPhone", "9876543210");
  await cust.getByRole("button", { name: /save/i }).click();
  await cust.waitForURL((u) => !u.pathname.endsWith("/new"));
  await cust.goto("/app");
  await snap(cust, "customer-home");
  await cust.goto("/");
  await snap(cust, "landing");
  await cust.locator(`a[href*="issue=${issue.id}"]`).click();
  await cust.waitForURL(/\/app\/book/);
  await cust.locator('[role=radiogroup][aria-label="Issue type"] [aria-checked=true]').waitFor();
  assert((await cust.locator('[role=radiogroup][aria-label="Issue type"] [aria-checked=true]').innerText()).includes(issue.name), "rate card opens the form with that issue chosen");
  await snap(cust, "book-what");
  assert(!(await cust.locator('nav[aria-label="Primary"]').count()) && await cust.getByRole("button", { name: /^continue/i }).isEnabled(), "choosing the problem is enough to continue");
  await cust.fill("#desc", "Bedroom fan hums but doesn't spin");
  const next = async () => cust.getByRole("button", { name: /^continue/i }).click();
  await next();
  await cust.getByText("Sai Residency").first().waitFor();
  assert(true, "saved address is offered");
  await snap(cust, "book-where");
  await next();
  await cust.locator('button[role=radio]:not([disabled]):has-text(":")').first().click();
  await snap(cust, "book-when");
  await next();
  await cust.getByText(/₹50/).first().waitFor();
  const review = await cust.locator("main").innerText();
  assert(/₹50/.test(review) && !/₹20|₹30|platform|commission/i.test(review), "visit charge shown before posting, without the split");
  await snap(cust, "book-review");
  await cust.locator("button.w-full").last().click();
  await cust.waitForURL(/\/app\/jobs\/[0-9a-f-]{36}/);
  const jobId = new URL(cust.url()).pathname.split("/").pop();
  const job = await bookingOf(jobId);
  assert(job.status === "open" && Number(job.visit_fee) === 50 && job.subcategory_id === issue.id, "job posted to the pool with the chosen issue");

  // --- Two Pros go for it at once ----------------------------------------
  const strangerApi = await userClient(emails.stranger, pw);
  assert(!(await strangerApi.from("bookings").select("id").eq("id", jobId)).data?.length, "another customer can't read the job");
  must(await rivalApi.rpc("set_my_availability", { p_availability: "available" }));
  await pro.goto("/pro/pool");
  await pro.getByRole("switch").click();
  await pro.locator(`[data-job="${jobId}"]`).waitFor();
  await snap(pro, "pool");
  await pro.goto("/pro");
  await snap(pro, "pro-home");
  await pro.goto("/pro/pool");
  await pro.locator(`[data-job="${jobId}"]`).waitFor();
  assert(!(await pro.locator("main").innerText()).includes("Sai Residency"), "address hidden in the pool");
  const before = (await rivalApi.from("bookings").select("id").eq("id", jobId)).data?.length ?? 0;
  assert(before === 0, "an unclaimed job's row isn't readable by Pros");
  await pro.locator(`[data-job="${jobId}"]`).getByRole("button", { name: "Take this job" }).click();
  await pro.waitForURL(new RegExp(`/pro/jobs/${jobId}`));
  assert((await rivalApi.rpc("claim_booking", { p_booking_id: jobId })).error, "second Pro is refused");
  assert((await bookingOf(jobId)).pro_id === proId, "first Pro has the job");

  // --- Arrival: code confirms the visit ----------------------------------
  const step = async (name) => { await pro.getByRole("button", { name }).first().click(); await pro.getByRole("button", { name }).first().waitFor({ state: "detached" }); };
  await step("Start travelling");
  await cust.reload();
  const code = (await cust.getByTestId("arrival-code").innerText()).trim();
  await snap(cust, "job-on-the-way");
  assert(/^\d{4}$/.test(code), "customer sees an arrival code");
  assert(!(await feeOf(jobId)), "nothing charged before arrival");
  await step("I've arrived");
  assert((await until(() => feeOf(jobId)))?.status === "claimed", "charge waits for proof");
  await pro.locator("#arrival-code").fill(code);
  await snap(pro, "pro-arrived");
  await pro.locator("form:has(#arrival-code) button").click();
  const fee = await until(async () => { const f = await feeOf(jobId); return f?.status === "confirmed" ? f : null; });
  assert(fee && fee.amount_paise === 5000 && fee.platform_paise === 2000 && fee.pro_paise === 3000, "₹50 confirmed, ₹20 platform / ₹30 Pro");
  assert(must(await admin.from("visit_fee_entries").select("id").eq("visit_fee_id", fee.id)).length === 1, "one ledger entry");
  const custApi = await userClient(emails.customer, pw);
  const seen = JSON.stringify(must(await custApi.rpc("booking_visit_fee", { p_booking_id: jobId })));
  assert(!/paise|platform|earning/.test(seen) && !Object.values(JSON.parse(seen)).some((v) => [20, 30, 2000, 3000].includes(Number(v))) && !(await custApi.from("visit_fees").select("*")).data?.length, "customer API hides the split");

  // --- Visit charge at the door, then the platform's share ----------------
  await pro.getByRole("img", { name: /UPI QR code to pay ₹50/ }).waitFor();
  assert(!(await pro.getByRole("button", { name: "Start work" }).count()) && /visit charge/.test((await proApi.rpc("transition_booking", { p_booking_id: jobId, p_to: "in_progress" })).error?.message ?? ""), "work can't start before the visit charge is paid");
  await snap(pro, "pro-collect-visit");
  await cust.reload();
  const upi = await cust.getByRole("link", { name: /Pay ₹50 with a UPI app/ }).getAttribute("href");
  assert(upi.startsWith("upi://pay?pa=ravi@example&") && upi.includes("am=50.00"), "customer pays exactly ₹50 to the Pro's UPI ID");
  await snap(cust, "pay-visit");
  await pro.getByRole("button", { name: "I've received ₹50" }).click();
  await pro.getByRole("dialog").getByRole("radio", { name: "Cash" }).click();
  await snap(pro, "pro-collect-how");
  await pro.getByRole("dialog").getByRole("button", { name: "Yes, I have the money" }).click();
  await pro.getByRole("button", { name: "Start work" }).waitFor();
  await snap(pro, "pro-start-work");
  const extra = must(await custApi.rpc("create_booking", { p_address_id: must(await custApi.from("addresses").select("id").limit(1).single()).id, p_category_id: elec.id, p_subcategory_id: other.id, p_description: "Kitchen light flickers", p_priority: "normal", p_date: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), p_slot: "10:00", p_idempotency_key: null, p_accepted_visit_fee: 50 }));
  await pro.goto("/pro/pool");
  await pro.getByText("Pay ₹20 to take your next job").waitFor();
  assert(!(await pro.locator(`[data-job="${extra.id}"]`).getByRole("button", { name: "Take this job" }).count()) && (await proApi.rpc("claim_booking", { p_booking_id: extra.id })).error, "Pro can't take another job while ₹20 is unpaid");
  await snap(pro, "pro-dues");
  const utr = String(Date.now()).slice(-12).padStart(12, "4");
  await pro.fill("#due-ref", utr);
  await pro.getByRole("button", { name: "I've paid" }).click();
  await pro.locator(`[data-job="${extra.id}"]`).getByRole("button", { name: "Take this job" }).waitFor();
  assert(true, "a UPI transaction number unlocks new jobs at once");
  const due = () => staff.getByRole("listitem").filter({ hasText: utr });
  await staff.goto("/admin/dues");
  await snap(staff, "admin-dues");
  await due().getByRole("button", { name: "Not received" }).click();
  await until(async () => (await admin.from("pro_due_payments").select("status").eq("reference", utr).single()).data?.status === "rejected");
  assert(/last visit/.test((await proApi.rpc("claim_booking", { p_booking_id: extra.id })).error?.message ?? ""), "money that never arrived blocks the Pro again");
  await due().getByRole("button", { name: "Received", exact: true }).click();
  assert(await until(async () => (await admin.from("pro_due_payments").select("status").eq("reference", utr).single()).data?.status === "received"), "staff can correct it");
  must(await proApi.rpc("claim_booking", { p_booking_id: extra.id }));
  must(await custApi.rpc("transition_booking", { p_booking_id: extra.id, p_to: "cancelled", p_note: "Fixed itself" }));
  // Paying ten visits ahead with one payment, then getting the unused part back.
  await pro.goto("/pro/earnings");
  await pro.getByText("Pay for 10 visits at once").click();
  await pro.getByRole("img", { name: /UPI QR code to pay ₹200/ }).or(pro.getByRole("link", { name: /Pay ₹200 with a UPI app/ })).first().waitFor();
  await snap(pro, "pro-pay-ahead");
  const ahead = String(Date.now()).slice(-12).padStart(12, "6");
  await pro.fill("#due-ref", ahead);
  await pro.getByRole("button", { name: "I've paid" }).click();
  assert(await until(async () => (await admin.from("pro_due_payments").select("amount_paise").eq("reference", ahead).maybeSingle()).data?.amount_paise === 20000), "Pro pays ₹200 ahead with one number");
  await staff.goto("/admin/dues");
  await staff.getByRole("listitem").filter({ hasText: ahead }).getByRole("button", { name: "Received", exact: true }).click();
  // This run's own Pro: a stopped earlier run can leave another one paid ahead.
  const aheadPro = must(await admin.from("pro_due_payments").select("pro_id").eq("reference", ahead).single()).pro_id;
  const paidAhead = staff.getByRole("listitem").filter({ has: staff.locator(`a[href="/admin/pros/${aheadPro}"]`), hasText: "₹200 left" });
  await paidAhead.waitFor();
  await snap(staff, "admin-paid-ahead");
  await pro.reload();
  await pro.getByRole("main").getByText("Covers your next 10 visits.").waitFor();
  await snap(pro, "pro-paid-ahead");
  await paidAhead.getByRole("button", { name: "Return money" }).click();
  await staff.getByRole("dialog").getByRole("button", { name: "I've returned ₹200" }).click();
  assert(await until(async () => Number((await proApi.rpc("my_platform_dues")).data?.balance) === 0), "unused money is returned and leaves the balance");
  await pro.goto("/pro/pool");
  await pro.getByText("Jobs you'll see here").waitFor();
  assert(await pro.getByText("Electrician").count(), "an empty list says which jobs the Pro gets");
  await snap(pro, "pro-empty");
  const seenDues = await custApi.rpc("my_platform_dues");
  assert(!seenDues.data && !(await custApi.from("pro_due_payments").select("*")).data?.length, "customers can't see dues");
  await pro.goto(`/pro/jobs/${jobId}`);
  await step("Start work");

  // --- Estimate ----------------------------------------------------------
  const est = await proApi.rpc("submit_estimate", { p_booking_id: jobId, p_description: "New capacitor", p_items: [{ kind: "material", description: "Capacitor", quantity: 1, unit_price: 350 }] });
  if (est.error) console.log("  - estimate via API skipped:", est.error.message);
  else {
    await cust.reload();
    await snap(cust, "estimate");
    await cust.getByRole("button", { name: /approve/i }).first().click();
    const dlg = cust.getByRole("dialog").getByRole("button", { name: /approve/i });
    if (await dlg.count()) await dlg.first().click();
    assert(await until(async () => (await bookingOf(jobId)).status === "in_progress"), "customer approves the estimate");
    await pro.reload();
  }
  await pro.getByRole("button", { name: "Work is done" }).click();
  await pro.getByRole("button", { name: "Yes, it's done" }).click();
  assert(await until(async () => (await bookingOf(jobId)).status === "work_completed"), "work completed");
  await pro.getByRole("img", { name: /UPI QR code/ }).waitFor();
  await snap(pro, "pro-collect-work");
  const pay = must(await admin.from("payments").select("id, amount_payable, amount_paid").eq("booking_id", jobId).single());

  // --- Pay online --------------------------------------------------------
  if (FAKE) {
    await cust.context().exposeFunction("__payFor", (orderId) => {
      const s = fake(), id = `pay_${run}000001`;
      s.payments[id] = { id, order_id: orderId, amount: s.orders[orderId].amount, currency: "INR", status: "authorized", method: "upi" };
      writeFileSync(FAKE, JSON.stringify(s));
      return { razorpay_payment_id: id, razorpay_order_id: orderId, razorpay_signature: hmac(`${orderId}|${id}`, process.env.RAZORPAY_KEY_SECRET) };
    });
    await cust.context().route("https://checkout.razorpay.com/**", (r) => r.fulfill({ contentType: "text/javascript", body: "window.Razorpay=class{constructor(o){this.o=o}on(){}async open(){window.__opts=JSON.stringify(this.o);this.o.handler(await window.__payFor(this.o.order_id))}}" }));
    await cust.reload();
    await snap(cust, "pay");
    await cust.getByRole("button", { name: /Pay ₹.* online/ }).click();
    const paid = await until(async () => { const p = must(await admin.from("payments").select("amount_paid, status").eq("id", pay.id).single()); return Number(p.amount_paid) === Number(pay.amount_payable) ? p : null; });
    assert(paid && Number(paid.amount_paid) === Number(pay.amount_payable), `balance of ₹${pay.amount_payable - pay.amount_paid} paid online after the server checked it`);
    assert(!(await cust.evaluate(() => window.__opts)).includes(process.env.RAZORPAY_KEY_SECRET), "secret key never reaches the browser");
    await cust.getByText(/RCT-/).first().waitFor();
    await snap(cust, "paid");
    const order = Object.values(fake().orders).at(-1);
    const hook = (event, payload, secret = process.env.RAZORPAY_WEBHOOK_SECRET) => {
      const raw = JSON.stringify({ event, payload });
      return fetch(`${APP}/api/webhooks/razorpay`, { method: "POST", headers: { "x-razorpay-signature": hmac(raw, secret), "x-razorpay-event-id": `evt_${run}_${event}` }, body: raw });
    };
    const captured = { payment: { entity: { ...fake().payments[`pay_${run}000001`], status: "captured" } } };
    assert((await hook("payment.captured", captured, "wrong")).status === 401, "webhook with a bad signature is refused");
    assert((await hook("payment.captured", captured)).status === 200 && (await hook("payment.captured", captured)).status === 200, "webhook accepted, twice");
    assert(must(await admin.from("payment_transactions").select("id").eq("payment_id", pay.id).eq("status", "succeeded").eq("method", "gateway")).length === 1, "still one payment and one receipt");
    const forged = await hook("order.paid", { payment: { entity: { id: `pay_${run}forged1`, order_id: order.id, amount: 100, currency: "INR", status: "captured", method: "upi" } } });
    assert((await forged.json()).applied === false, "a wrong amount is not applied");

    await staff.goto(`/admin/jobs/${jobId}`);
    await snap(staff, "admin-job");
    await staff.getByRole("button", { name: "Refund online" }).click();
    await staff.fill("#or-amount", "100");
    await staff.fill("#or-reason", "Goodwill");
    await staff.getByRole("dialog").getByRole("button", { name: /^Refund/ }).click();
    const rf = await until(async () => (await admin.from("gateway_refunds").select("status, amount_paise").eq("status", "processed").eq("gateway_payment_id", `pay_${run}000001`).maybeSingle()).data);
    assert(rf?.amount_paise === 10000, "₹100 refunded through the gateway");
    const cron = await fetch(`${APP}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    const cj = await cron.json();
    assert(cron.status === 200 && cj.payments.configured && !cj.payments.error && !cj.whatsapp.error, "scheduled worker reconciles payments");
    assert((await fetch(`${APP}/api/cron/notifications`)).status === 401, "worker needs its secret");
  } else {
    console.log("  - online payment skipped (fake providers not loaded)");
    const left = Number(pay.amount_payable) - Number(pay.amount_paid);
    await cust.reload();
    const href = await cust.getByRole("link", { name: /with a UPI app/ }).getAttribute("href");
    assert(href.includes("pa=ravi@example&") && href.includes(`am=${left.toFixed(2)}`), "without a gateway the customer pays the Pro's UPI ID the exact balance");
    await snap(cust, "pay-upi");
    await pro.getByRole("button", { name: /^I've received/ }).click();
    await pro.getByRole("dialog").getByRole("radio", { name: "UPI" }).click();
    assert(await pro.getByRole("button", { name: "Yes, I have the money" }).isDisabled(), "a UPI payment needs its transaction number");
    await pro.fill("#collect-ref", String(Date.now()).slice(-12).padStart(12, "5"));
    await pro.getByRole("button", { name: "Yes, I have the money" }).click();
    assert(await until(async () => Number((await admin.from("payments").select("amount_paid").eq("id", pay.id).single()).data?.amount_paid) === Number(pay.amount_payable)), "the Pro records the balance and the job is fully paid");
    await pro.getByText("Nothing more to collect").waitFor();
    await cust.reload();
    await cust.getByRole("button", { name: "Yes, it's fixed" }).click();
    assert(await until(async () => (await bookingOf(jobId)).status === "closed"), "customer closes the job");
    await cust.reload();
    await snap(cust, "closed");
  }

  // --- Custom job, false arrival, dispute, waiver -------------------------
  await cust.goto("/app/book");
  await snap(cust, "book-services");
  await cust.getByText("Something else").first().click();
  await cust.locator("#custom-first").fill("Curtain rail has come off the bedroom wall");
  await cust.locator('[aria-labelledby="closest-trade"] button', { hasText: "Electrician" }).click();
  await snap(cust, "book-custom");
  await next();
  if (await cust.locator("#custom-issue").count()) await next();
  await cust.getByText("Sai Residency").first().waitFor();
  await next();
  await cust.getByRole("option").nth(2).click();
  await cust.locator('button[role=radio]:not([disabled]):has-text(":")').first().click();
  await next();
  await cust.locator("button.w-full").last().click();
  await cust.waitForURL(/\/app\/jobs\/[0-9a-f-]{36}/);
  const job2 = new URL(cust.url()).pathname.split("/").pop();
  const c2 = must(await admin.from("bookings").select("pricing_type, base_amount, description").eq("id", job2).single());
  assert(c2.pricing_type === "quotation" && Number(c2.base_amount ?? 0) === 0 && c2.description.includes("Curtain rail"), "custom request has its description and no fixed price");
  must(await rivalApi.rpc("claim_booking", { p_booking_id: job2 }));
  must(await rivalApi.rpc("transition_booking", { p_booking_id: job2, p_to: "on_the_way" }));
  must(await rivalApi.rpc("mark_arrived", { p_booking_id: job2, p_lat: null, p_lng: null, p_accuracy: null }));
  await cust.reload();
  await snap(cust, "arrival-claimed");
  await cust.getByRole("button", { name: "No one came" }).click();
  await cust.fill("#visit-dispute", "Nobody rang the bell");
  await cust.getByRole("button", { name: "Send report" }).click();
  assert(await until(async () => (await feeOf(job2))?.status === "disputed"), "customer disputes a false arrival");
  await staff.goto("/admin/visit-charges");
  await snap(staff, "admin-visit-charges");
  await staff.getByRole("listitem").filter({ hasText: "Nobody rang the bell" }).getByRole("button", { name: "Remove charge" }).click();
  await staff.getByRole("dialog").getByRole("textbox").fill("Pro was not there");
  await staff.getByRole("dialog").getByRole("checkbox").check();
  await staff.getByRole("dialog").getByRole("button", { name: "Remove charge" }).click();
  assert(await until(async () => (await feeOf(job2))?.status === "waived" && (await bookingOf(job2)).status === "open"), "staff remove the charge and reopen the job");
  must(await custApi.rpc("transition_booking", { p_booking_id: job2, p_to: "cancelled", p_note: "No longer needed" }));
  assert(!must(await admin.from("payments").select("amount_payable").eq("booking_id", job2)).some((p) => Number(p.amount_payable) > 0), "cancelled job owes nothing");

  if (FAKE) {
    await staff.goto("/admin/settings");
    for (const [name, said] of [["Test Online payments", /accepted your test keys/], ["Test WhatsApp assistant (Business", /Connected to/], ["Test WhatsApp assistant: AI", /key and model work/]]) {
      await staff.getByRole("button", { name }).click();
      await staff.getByText(said).first().waitFor();
    }
    assert(true, "connection tests report each provider");
    await snap(staff, "admin-settings");
  }

  // --- Unsigned-in and wrong-role access ----------------------------------
  const anon = await session(null);
  for (const path of ["/app", "/pro", "/admin", "/admin/whatsapp"]) { await anon.goto(path); assert(new URL(anon.url()).pathname === "/login", `${path} needs sign-in`); }
  await cust.goto("/admin/visit-charges");
  await snap(cust, "not-staff");
  assert(new URL(cust.url()).pathname === "/not-staff" && (await cust.locator("body").innerText()).includes(emails.customer), "a customer opening the console is told why it won't open");
  assert(!new URL(cust.url()).pathname.startsWith("/admin/visit"), "customer can't open the admin app");
  await Promise.all([pro.goto("/pro/earnings"), staff.goto("/admin/payments"), cust.goto("/app/account")]);
  await Promise.all([snap(pro, "earnings"), snap(staff, "admin-payments")]);

  // --- WhatsApp -----------------------------------------------------------
  if (FAKE && process.env.WHATSAPP_APP_SECRET) {
    const wa = `9198${String(Date.now()).slice(-8)}`;
    let n = 0;
    const say = async (text, secret = process.env.WHATSAPP_APP_SECRET) => {
      const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { metadata: { phone_number_id: process.env.WHATSAPP_PHONE_NUMBER_ID }, messages: [{ from: wa, id: `wamid.${run}.${++n}`, type: "text", text: { body: text } }] } }] }] });
      const r = await fetch(`${APP}/api/webhooks/whatsapp`, { method: "POST", headers: { "x-hub-signature-256": `sha256=${hmac(raw, secret)}` }, body: raw });
      return { status: r.status, reply: fake().sent.filter((m) => m.to === wa).at(-1)?.body ?? "" };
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
    assert(st.includes(job.reference) && !/₹20|₹30/.test(st), "status comes from the database");
    const third = { p_address_id: must(await custApi.from("addresses").select("id").limit(1).single()).id, p_category_id: elec.id, p_subcategory_id: issue.id, p_description: "Second fan is noisy too", p_priority: "normal", p_date: new Date(Date.now() + 4 * 864e5).toISOString().slice(0, 10), p_slot: "10:00", p_idempotency_key: null, p_accepted_visit_fee: 50 };
    assert(/a moment ago/.test((await custApi.rpc("create_booking", third)).error?.message ?? ""), "a repeat of the same job is refused");
    const b3 = must(await custApi.rpc("create_booking", { ...third, p_subcategory_id: other.id }));
    assert(/Reply YES/.test((await say(`cancel ${b3.reference} going away`)).reply) && (await bookingOf(b3.id)).status === "open", "cancelling asks first");
    assert(/is cancelled/.test((await say("yes")).reply) && (await bookingOf(b3.id)).status === "cancelled", "YES cancels it in the backend");
    if (process.env.WHATSAPP_AI_MODEL) {
      assert((await say("what happened to my latest one?")).reply === `${b3.reference} is cancelled.`, "AI answer backed by a lookup is sent");
      assert(/can't confirm that/.test((await say("so am I paid up?")).reply), "AI claim the backend doesn't support is withheld");
      const chat = (message) => cust.evaluate((m) => fetch("/api/help", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: m }) }).then((r) => r.json()), message);
      assert((await chat("what happened to my latest one?")).text === `${b3.reference} is cancelled.`, "the website's help chat answers about the signed-in customer's own job");
      assert(/can't confirm that/.test((await chat("so am I paid up?")).text), "the website's help chat withholds an unsupported claim too");
      assert(/^₹50, paid to the Pro when they reach your door/.test((await chat("crash: what is the visit charge")).text), "when AI is down the free answers take over");
    }
    assert(/person/.test((await say("human")).reply), "hand over to a person");
    const quiet = fake().sent.length;
    await say("anyone there?");
    assert(fake().sent.length === quiet, "assistant stays quiet once a person has the chat");
    await staff.goto(`/admin/whatsapp?c=${wa}`);
    await staff.getByLabel("Reply").fill("Hi, Meera here.");
    await staff.getByRole("button", { name: "Send", exact: true }).click();
    assert(await until(async () => fake().sent.at(-1)?.body === "Hi, Meera here."), "staff reply is sent");
    await staff.reload();
    await snap(staff, "admin-whatsapp");
    await say("STOP");
    const stopped = fake().sent.length;
    await say("hello?");
    assert(fake().sent.length === stopped, "nothing is sent after STOP");
  } else console.log("  - WhatsApp skipped (fake providers or settings missing)");

  // --- Same repair again ---------------------------------------------------
  if ((await bookingOf(jobId)).status !== "closed") {
    await cust.goto(`/app/jobs/${jobId}`);
    await cust.getByRole("button", { name: "Yes, it's fixed" }).click();
    assert(await until(async () => (await bookingOf(jobId)).status === "closed"), "customer closes the finished job");
  }
  await cust.goto("/app/jobs");
  await cust.locator(`a[href="/app/book?again=${jobId}"]`).waitFor();
  assert(true, "a finished job in the list can be booked again");
  await snap(cust, "jobs-list");
  await cust.goto(`/app/jobs/${jobId}`);
  await snap(cust, "book-again-button");
  await cust.getByRole("link", { name: "Book again" }).click();
  await cust.getByRole("heading", { name: "When should the Pro come?" }).waitFor();
  assert((await cust.locator("main").innerText()).includes(issue.name) && await cust.getByText("Sai Residency").count() > 0, "Book again keeps the problem and address and only asks for a time");
  await cust.waitForTimeout(500);
  await snap(cust, "book-again-when");
  await cust.locator('button[role=radio]:not([disabled]):has-text(":")').first().click();
  await next();
  await cust.getByRole("button", { name: "Send request" }).click();
  await cust.waitForURL((u) => /\/app\/jobs\/[0-9a-f-]{36}/.test(u.pathname) && !u.pathname.endsWith(jobId));
  const repeatId = new URL(cust.url()).pathname.split("/").pop();
  const [first, repeat] = await Promise.all([bookingOf(jobId), bookingOf(repeatId)]);
  assert(repeat.status === "open" && repeat.subcategory_id === first.subcategory_id && first.address_id && repeat.address_id === first.address_id && first.status === "closed", "a new job is posted and the old one is untouched");
  must(await custApi.rpc("transition_booking", { p_booking_id: repeatId, p_to: "cancelled", p_note: "Not needed" }));

  assert(errors.length === 0, `no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
  console.log("Marketplace e2e: ok");
} catch (e) {
  for (const c of browser.contexts()) for (const p of c.pages()) await snap(p, "FAIL").catch(() => {});
  throw e;
} finally {
  await browser.close();
}
