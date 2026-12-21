#!/usr/bin/env node
/**
 * Phase 4 acceptance: estimate → approval → completion → rating → manual
 * payment + receipt → refund → complaint → free revisit → resolution.
 *   node --env-file=.env.local scripts/e2e/phase4.mjs
 */
import { createRequire } from "node:module";
const { chromium, devices } = createRequire(import.meta.url)("playwright");
import { APP, admin, assert, resetRateLimits, until } from "./lib.mjs";
import { login, seedServiceSociety, userClient } from "./lib-seed.mjs";

const run = Date.now().toString(36);
const PASSWORD = "Toggle2026!";
const browser = await chromium.launch();
async function session(email, mobile) {
  const ctx = await browser.newContext({ baseURL: APP, ...(mobile ? devices["Pixel 7"] : { viewport: { width: 1400, height: 900 } }) });
  ctx.setDefaultTimeout(45000);
  const page = await ctx.newPage();
  await login(page, email, PASSWORD);
  await page.waitForURL(/\/(app|admin|technician)$/);
  return page;
}
const status = async (id) => (await admin.from("bookings").select("status").eq("id", id).single()).data?.status;
const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

await resetRateLimits();
try {
  const s = await seedServiceSociety({ run, password: PASSWORD, name: "Fern Court" });
  await admin.from("service_pricing").insert({ society_id: s.societyId, category_id: s.electricianId, pricing_type: "inspection", amount: 199 });

  // Drive the booking to "in progress" through the same RPCs the UI uses.
  const resApi = await userClient(s.emails.resident, PASSWORD);
  const admApi = await userClient(s.emails.admin, PASSWORD);
  const techApi = await userClient(s.emails.tech, PASSWORD);
  const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + 86400_000));
  const slots = ok(await resApi.rpc("booking_slots", { p_society_id: s.societyId, p_from: tomorrow, p_days: 7 }));
  const slot = slots.find((x) => x.available && x.slot);
  const bk = ok(await resApi.rpc("create_booking", { p_society_id: s.societyId, p_apartment_id: s.apartmentId, p_category_id: s.electricianId, p_subcategory_id: null, p_description: "Kitchen switch sparks", p_priority: "normal", p_date: slot.day, p_slot: slot.slot, p_for_member_id: null }));
  const id = bk.id;
  ok(await admApi.rpc("transition_booking", { p_booking_id: id, p_to: "received", p_note: null }));
  const start = ok(await admApi.rpc("tt_local_ts", { p_society_id: s.societyId, p_date: slot.day, p_time: slot.slot }));
  ok(await admApi.rpc("assign_booking", { p_booking_id: id, p_technician_id: s.technicianId, p_start: start, p_end: new Date(new Date(start).getTime() + 3600_000).toISOString(), p_instructions: null }));
  ok(await techApi.rpc("respond_assignment", { p_booking_id: id, p_accept: true, p_reason: null }));
  for (const to of ["arrived", "in_progress"]) ok(await techApi.rpc("transition_booking", { p_booking_id: id, p_to: to, p_note: null }));
  assert((await status(id)) === "in_progress", `booking ${bk.reference} in progress`);

  console.log("Estimate");
  const tech = await session(s.emails.tech, true);
  await tech.goto(`/technician/jobs/${id}`);
  await tech.getByRole("button", { name: "Send estimate" }).click();
  await tech.fill("#est-desc", "Burnt wiring behind the kitchen switch");
  const lines = tech.getByTestId("estimate-line");
  await lines.nth(0).getByLabel("Description").fill("Rewiring");
  await lines.nth(0).getByLabel("Quantity").fill("2");
  await lines.nth(0).getByLabel("Unit price").fill("300");
  await lines.nth(1).getByLabel("Description").fill("Modular switch");
  await lines.nth(1).getByLabel("Unit price").fill("150");
  await tech.getByRole("dialog").getByText("₹750").waitFor();
  assert(true, "estimate total shown live");
  await tech.getByRole("button", { name: "Send for approval" }).click();
  assert(await until(async () => (await status(id)) === "awaiting_approval"), "estimate sent → awaiting approval");

  const res = await session(s.emails.resident, true);
  await res.goto(`/app/requests/${id}`);
  await res.getByText("needs your approval", { exact: false }).or(res.getByText("approval for extra work")).first().waitFor();
  assert(await res.getByText("Modular switch").isVisible(), "resident sees estimate lines");
  await res.getByRole("button", { name: "Approve" }).click();
  assert(await until(async () => (await status(id)) === "in_progress"), "resident approves → work resumes");
  const { data: pay } = await admin.from("payments").select("amount_payable").eq("booking_id", id).single();
  assert(Number(pay.amount_payable) === 949, "payable = ₹199 inspection + ₹750 estimate");

  ok(await techApi.rpc("transition_booking", { p_booking_id: id, p_to: "work_completed", p_note: null }));
  await res.reload();
  await res.getByRole("button", { name: "Yes, it's fixed" }).click();
  assert(await until(async () => (await status(id)) === "closed"), "resident closes");
  await res.getByRole("radio", { name: "4 stars" }).click();
  await res.getByRole("button", { name: "Submit rating" }).click();
  assert(await until(async () => (await admin.from("reviews").select("rating").eq("booking_id", id).maybeSingle()).data?.rating === 4), "4-star review saved");
  await res.getByText("Pay at the society office").waitFor();
  assert(true, "resident told payment is offline");

  console.log("Payment");
  const off = await session(s.emails.admin, false);
  await off.goto(`/admin/bookings/${id}`);
  await off.getByRole("button", { name: "Record payment" }).click();
  assert((await off.inputValue("#pay-amount")) === "949", "balance pre-filled");
  await off.fill("#pay-amount", "600");
  await off.selectOption("#pay-method", "upi");
  assert(await off.getByRole("button", { name: /^Record/ }).last().isDisabled(), "UPI needs a reference");
  await off.fill("#pay-ref", `UPI${run}`);
  await off.getByRole("button", { name: /^Record ₹600/ }).click();
  const receiptLink = off.getByRole("link", { name: /^RCT-/ });
  await receiptLink.waitFor();
  const rno = (await receiptLink.textContent()).trim();
  assert(/^RCT-S[A-Z0-9]{5}-\d{4}-0001$/.test(rno), `receipt ${rno} issued`);
  const { data: p1 } = await admin.from("payments").select("status, amount_paid").eq("booking_id", id).single();
  assert(p1.status === "partially_paid" && Number(p1.amount_paid) === 600, "part paid");
  const receiptPath = await receiptLink.getAttribute("href");
  await off.goto(receiptPath);
  await off.getByText("Payment receipt").waitFor();
  assert(await off.getByText("₹600").first().isVisible(), "receipt shows amount");
  await res.goto(receiptPath);
  await res.getByText(rno).waitFor();
  assert(true, "resident can open their receipt");
  await tech.goto(receiptPath);
  assert(await tech.getByText(/could not be found|404/i).first().isVisible(), "technician cannot open the receipt");

  await off.goto(`/admin/bookings/${id}`);
  await off.getByRole("button", { name: "Record payment" }).click();
  await off.selectOption("#pay-method", "cash");
  await off.getByRole("button", { name: /^Record ₹349/ }).click();
  assert(await until(async () => (await admin.from("payments").select("status").eq("booking_id", id).single()).data.status === "paid"), "fully paid in cash");
  await off.getByRole("button", { name: "Refund" }).click();
  await off.fill("#rf-amount", "50");
  await off.fill("#rf-reason", "Switch supplied by resident");
  await off.getByRole("button", { name: "Record refund" }).click();
  assert(await until(async () => Number((await admin.from("payments").select("amount_refunded").eq("booking_id", id).single()).data.amount_refunded) === 50), "refund recorded");
  const { data: p2 } = await admin.from("payments").select("status, amount_payable, amount_paid").eq("booking_id", id).single();
  assert(p2.status === "paid" && Number(p2.amount_payable) === 899 && Number(p2.amount_paid) === 899, "refund leaves no balance due");
  await off.goto("/admin/payments?view=all");
  await off.getByRole("link", { name: bk.reference }).waitFor();
  assert(true, "payments list shows the booking");

  console.log("Complaint");
  await res.goto(`/app/requests/${id}`);
  await res.getByRole("link", { name: /Raise a complaint/ }).click();
  await res.fill("#c-subject", "Switch sparks again");
  await res.fill("#c-desc", "Two days later the new switch sparks when turned on");
  await res.getByRole("button", { name: "Submit complaint" }).click();
  await res.waitForURL(/\/app\/complaints\/[0-9a-f-]{36}$/);
  const cid = res.url().split("/").pop();
  assert(true, "resident raised a complaint");

  await off.goto("/admin/complaints");
  await off.getByRole("cell", { name: "Switch sparks again" }).waitFor();
  await off.goto(`/admin/complaints/${cid}`);
  await off.selectOption("#c-to", "in_review");
  await off.fill("#c-note", "Checking with the technician");
  await off.getByLabel("Internal note").check();
  await off.getByRole("button", { name: "Save" }).click();
  assert(await until(async () => (await admin.from("complaints").select("status").eq("id", cid).single()).data.status === "in_review"), "office moves to in review");
  await off.getByRole("button", { name: "Book free revisit" }).click();
  const odays = off.locator("[role=dialog] [role=listbox][aria-label=Day] button:not([disabled])");
  let picked = false;
  for (let i = 0; i < (await odays.count()) && !picked; i++) {
    await odays.nth(i).click();
    const sl = off.locator("[role=dialog] [role=radiogroup][aria-label=Time] button:not([disabled])").first();
    if (await sl.count()) { await sl.click(); picked = true; }
  }
  await off.getByRole("button", { name: "Book revisit" }).click();
  await off.waitForURL(/\/admin\/bookings\/[0-9a-f-]{36}$/);
  const rv = off.url().split("/").pop();
  const { data: rvb } = await admin.from("bookings").select("revisit_of, pricing_type").eq("id", rv).single();
  assert(rvb.revisit_of === id && rvb.pricing_type === "free", "free revisit booked and linked");
  await off.goto(`/admin/complaints/${cid}`);
  await off.selectOption("#c-to", "resolved");
  await off.fill("#c-note", "Switch replaced under warranty on the revisit");
  await off.getByRole("button", { name: "Save" }).click();
  assert(await until(async () => (await admin.from("complaints").select("status").eq("id", cid).single()).data.status === "resolved"), "resolved with outcome");

  await res.goto(`/app/complaints/${cid}`);
  await res.getByText("Switch replaced under warranty").first().waitFor();
  assert(!(await res.getByText("Checking with the technician").count()), "internal note hidden from resident");
  assert(await res.getByRole("button", { name: "Reopen complaint" }).isVisible(), "resident can reopen");

  console.log("\nPhase 4 e2e PASSED");
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
