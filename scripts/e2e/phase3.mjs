#!/usr/bin/env node
/**
 * Phase 3 acceptance (booking workflow): resident books → office acknowledges
 * and assigns → technician accepts and works the job → resident closes.
 *   node --env-file=.env.local scripts/e2e/phase3.mjs
 */
import { createRequire } from "node:module";
const { chromium, devices } = createRequire(import.meta.url)("playwright");
import { APP, admin, assert, resetRateLimits, until } from "./lib.mjs";
import { createSocietyWithAdmin, createUser, login } from "./lib-seed.mjs";

const run = Date.now().toString(36);
const PASSWORD = "Toggle2026!";
const ADMIN = `p3admin-${run}@tt.test`;
const RES = `p3res-${run}@tt.test`;
const TECH = `p3tech-${run}@tt.test`;
const CODE = `B${run.slice(-5).toUpperCase()}`;

const browser = await chromium.launch();
async function session(email, mobile) {
  const ctx = await browser.newContext({ baseURL: APP, ...(mobile ? devices["Pixel 7"] : { viewport: { width: 1400, height: 900 } }) });
  ctx.setDefaultTimeout(45000);
  const page = await ctx.newPage();
  await login(page, email, PASSWORD);
  return page;
}
const toastOn = (page, text) => page.locator("[data-sonner-toast]", { hasText: text }).first().waitFor();
const bookingStatus = async (id) => (await admin.from("bookings").select("status").eq("id", id).single()).data?.status;

await resetRateLimits();
try {
  // ---- Seed (service role, as Phase 2 screens would) ------------------------
  const { societyId } = await createSocietyWithAdmin({ name: `Palm Court ${run}`, code: CODE, adminEmail: ADMIN, password: PASSWORD });
  await admin.from("societies").update({ status: "active" }).eq("id", societyId);
  await createUser(RES, PASSWORD, "Rita Resident");
  await createUser(TECH, PASSWORD, "Tariq Tech");
  const { data: bld } = await admin.from("buildings").insert({ society_id: societyId, name: "Tower A", code: "A" }).select("id").single();
  const { data: apt } = await admin.from("apartments").insert({ society_id: societyId, building_id: bld.id, number: "A-101" }).select("id").single();
  const { error: re } = await admin.from("apartment_residents").insert({ society_id: societyId, apartment_id: apt.id, full_name: "Rita Resident", email: RES, phone: "+919800000011" });
  if (re) throw re;
  const { data: elec } = await admin.from("service_categories").select("id").eq("society_id", societyId).eq("slug", "electrician").single();
  const { data: t1, error: te } = await admin.from("technicians").insert({ society_id: societyId, full_name: "Tariq Tech", phone: "+919800000022", email: TECH }).select("id, member_id").single();
  if (te) throw te;
  assert(t1.member_id, "technician linked to the verified account on insert");
  await admin.from("technician_skills").insert({ society_id: societyId, technician_id: t1.id, category_id: elec.id });
  await admin.from("technicians").insert({ society_id: societyId, full_name: "Neha Painter", phone: "+919800000033" });

  // ---- Resident books --------------------------------------------------------
  console.log("Resident booking");
  const res = await session(RES, true);
  await res.waitForURL(/\/app$/);
  await res.goto("/app/book");
  await res.getByRole("button", { name: "Electrician" }).click();
  await res.getByRole("radio", { name: "Fan repair" }).click();
  await res.fill("#desc", "Bedroom fan is making a grinding noise");
  await res.getByRole("button", { name: /Continue/ }).click();
  const days = res.locator("[role=listbox][aria-label=Day] button:not([disabled])");
  let picked = false;
  for (let i = 0; i < (await days.count()) && !picked; i++) {
    await days.nth(i).click();
    const slot = res.locator("[role=radiogroup][aria-label=Time] button:not([disabled])").first();
    if (await slot.count()) { await slot.click(); picked = true; }
  }
  assert(picked, "resident picks an available slot");
  await res.getByRole("button", { name: /Continue/ }).click();
  await res.getByRole("button", { name: "Submit request" }).click();
  await res.waitForURL(/\/app\/requests\/[0-9a-f-]{36}\?new=1$/);
  const bookingId = res.url().match(/requests\/([0-9a-f-]{36})/)[1];
  const { data: bk } = await admin.from("bookings").select("reference, status, source").eq("id", bookingId).single();
  assert(bk.status === "submitted" && bk.source === "resident", `booking ${bk.reference} submitted by the resident`);
  await res.getByRole("status").filter({ hasText: bk.reference }).waitFor();
  assert(true, "resident sees the confirmation");

  // ---- Office acknowledges and assigns ----------------------------------------
  console.log("Office");
  const off = await session(ADMIN, false);
  await off.waitForURL(/\/admin$/);
  await off.goto("/admin/bookings");
  await off.getByRole("cell", { name: bk.reference }).waitFor();
  assert(true, "booking listed under New");
  await off.locator("nav a", { hasText: "Notifications" }).locator("span", { hasText: /^\d+$/ }).waitFor();
  assert(true, "office has an unread notification badge");
  await off.getByRole("cell", { name: bk.reference }).click();
  await off.waitForURL(new RegExp(`/admin/bookings/${bookingId}$`));
  await off.getByRole("button", { name: "Acknowledge" }).click();
  assert(await until(async () => (await bookingStatus(bookingId)) === "received"), "office acknowledges → received");
  await off.getByRole("radio", { name: "Tariq Tech" }).waitFor();
  await until(() => off.getByRole("radio", { name: "Tariq Tech" }).isChecked());
  assert(await off.getByRole("radio", { name: "Tariq Tech" }).isChecked(), "skilled technician is pre-selected");
  assert(await off.locator("label", { hasText: "Neha Painter" }).getByText("No matching skill").isVisible(), "unskilled technician flagged");
  await off.fill("#a-ins", "Bring a spare capacitor");
  await off.getByRole("button", { name: "Assign", exact: true }).click();
  assert(await until(async () => (await bookingStatus(bookingId)) === "assigned"), "assigned");
  await off.fill("textarea >> nth=-1", "Resident prefers a call before arrival");
  await off.getByRole("button", { name: /Add note/ }).click();
  await off.getByText("Resident prefers a call before arrival").first().waitFor();
  assert(true, "internal note saved");

  // ---- Technician ---------------------------------------------------------------
  console.log("Technician");
  const tech = await session(TECH, true);
  await tech.waitForURL(/\/technician$/);
  await tech.getByText("Waiting for your answer").waitFor();
  await tech.getByRole("link", { name: /Electrician/ }).first().click();
  await tech.waitForURL(new RegExp(`/technician/jobs/${bookingId}$`));
  assert(await tech.getByText("Bring a spare capacitor").isVisible(), "technician sees office instructions");
  assert(!(await tech.getByRole("link", { name: "Call" }).count()), "resident contact hidden before accepting");
  await tech.getByRole("button", { name: "Accept" }).click();
  assert(await until(async () => (await bookingStatus(bookingId)) === "confirmed"), "technician accepts → confirmed");
  await tech.getByRole("link", { name: "Call" }).waitFor();
  assert((await tech.getByRole("link", { name: "Call" }).getAttribute("href")) === "tel:+919800000011", "resident phone available after accepting");
  assert(!(await tech.getByText("Resident prefers a call").count()), "internal note is not shown to the technician");
  for (const [label, status] of [["I'm on my way", "on_the_way"], ["I've arrived", "arrived"], ["Start work", "in_progress"], ["Work completed", "work_completed"]]) {
    await tech.getByRole("button", { name: label }).click();
    assert(await until(async () => (await bookingStatus(bookingId)) === status), `${label} → ${status}`);
  }

  // ---- Resident closes ----------------------------------------------------------
  console.log("Resident close");
  await res.goto("/app/notifications");
  await res.getByText("Work completed").first().waitFor();
  assert(true, "resident notified of completion");
  await res.goto(`/app/requests/${bookingId}`);
  assert(await res.getByText("Tariq Tech").first().isVisible(), "resident sees the technician");
  assert(!(await res.getByText("Resident prefers a call").count()), "internal note hidden from resident");
  await res.getByRole("button", { name: "Yes, it's fixed" }).click();
  assert(await until(async () => (await bookingStatus(bookingId)) === "closed"), "resident confirms → closed");
  const { data: asg } = await admin.from("booking_assignments").select("status").eq("booking_id", bookingId).eq("technician_id", t1.id).single();
  assert(asg.status === "completed", "assignment completed");
  await tech.goto("/technician/jobs?tab=done");
  await tech.getByText(/Electrician/).first().waitFor();
  assert(true, "job listed under Completed for the technician");

  // ---- Office on-behalf booking + appointments ----------------------------------
  console.log("Office booking & schedule");
  await off.goto("/admin/bookings/new");
  await off.getByRole("button", { name: "Carpenter" }).click();
  await off.getByRole("radio", { name: "Lock repair" }).click();
  await off.fill("#desc", "Main door lock is stiff");
  await off.getByRole("button", { name: /Continue/ }).click();
  const odays = off.locator("[role=listbox][aria-label=Day] button:not([disabled])");
  picked = false;
  for (let i = 0; i < (await odays.count()) && !picked; i++) {
    await odays.nth(i).click();
    const slot = off.locator("[role=radiogroup][aria-label=Time] button:not([disabled])").first();
    if (await slot.count()) { await slot.click(); picked = true; }
  }
  await off.getByRole("button", { name: /Continue/ }).click();
  await off.selectOption("#flat", apt.id);
  const memberOpt = await off.locator("#for option", { hasText: "Rita Resident" }).getAttribute("value");
  await off.selectOption("#for", memberOpt);
  await off.getByRole("button", { name: "Submit request" }).click();
  await off.waitForURL(/\/admin\/bookings\/[0-9a-f-]{36}\?new=1$/);
  const id2 = off.url().match(/bookings\/([0-9a-f-]{36})/)[1];
  const { data: b2 } = await admin.from("bookings").select("source, resident_member_id, scheduled_start").eq("id", id2).single();
  assert(b2.source === "admin", "office booking recorded with source admin");
  await off.getByRole("radio", { name: "Tariq Tech" }).waitFor();
  await off.getByRole("radio", { name: "Tariq Tech" }).check();
  await off.getByRole("button", { name: "Assign", exact: true }).click();
  assert(await until(async () => (await bookingStatus(id2)) === "assigned"), "office booking assigned");
  const { data: s2 } = await admin.from("bookings").select("scheduled_start").eq("id", id2).single();
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(s2.scheduled_start));
  await off.goto(`/admin/appointments?date=${day}`);
  await off.locator("section", { hasText: "Tariq Tech" }).getByText("Carpenter").waitFor();
  assert(true, "appointments view shows the visit under the technician");

  console.log("\nPhase 3 e2e PASSED");
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
