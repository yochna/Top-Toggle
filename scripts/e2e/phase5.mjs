#!/usr/bin/env node
/**
 * Phase 5 acceptance: email queue → cron worker (pending integration without
 * Resend keys), email opt-out, reports page + CSV export, audit log viewer,
 * integrations settings tab.
 *   node --env-file=.env.local scripts/e2e/phase5.mjs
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
const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

await resetRateLimits();
try {
  const s = await seedServiceSociety({ run, password: PASSWORD, name: "Lotus Park" });
  await admin.from("service_pricing").insert({ society_id: s.societyId, category_id: s.electricianId, pricing_type: "fixed", amount: 350 });
  const resApi = await userClient(s.emails.resident, PASSWORD);
  const admApi = await userClient(s.emails.admin, PASSWORD);
  const techApi = await userClient(s.emails.tech, PASSWORD);

  console.log("Booking → completion → payment");
  const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + 86400_000));
  const slot = ok(await resApi.rpc("booking_slots", { p_society_id: s.societyId, p_from: tomorrow, p_days: 7 })).find((x) => x.available && x.slot);
  const bk = ok(await resApi.rpc("create_booking", { p_society_id: s.societyId, p_apartment_id: s.apartmentId, p_category_id: s.electricianId, p_subcategory_id: null, p_description: "Fan regulator broken", p_priority: "normal", p_date: slot.day, p_slot: slot.slot, p_for_member_id: null }));
  ok(await admApi.rpc("transition_booking", { p_booking_id: bk.id, p_to: "received", p_note: null }));
  const start = ok(await admApi.rpc("tt_local_ts", { p_society_id: s.societyId, p_date: slot.day, p_time: slot.slot }));
  ok(await admApi.rpc("assign_booking", { p_booking_id: bk.id, p_technician_id: s.technicianId, p_start: start, p_end: new Date(new Date(start).getTime() + 3600_000).toISOString(), p_instructions: null }));
  ok(await techApi.rpc("respond_assignment", { p_booking_id: bk.id, p_accept: true, p_reason: null }));
  for (const to of ["arrived", "in_progress", "work_completed"]) ok(await techApi.rpc("transition_booking", { p_booking_id: bk.id, p_to: to, p_note: null }));
  const paid = ok(await admApi.rpc("record_payment", { p_booking_id: bk.id, p_amount: 350, p_method: "cash", p_reference: null, p_paid_at: new Date().toISOString(), p_notes: null }));
  assert(paid.status === "paid", "₹350 cash recorded");

  console.log("Email queue");
  const { data: residentUser } = await admin.from("profiles").select("id").eq("email", s.emails.resident).single();
  const queued = await admin.from("notification_delivery_logs").select("id, status, notifications!inner(user_id)").eq("channel", "email").eq("notifications.user_id", residentUser.id);
  assert(queued.data?.length > 0 && queued.data.every((r) => r.status === "queued"), `resident emails queued (${queued.data?.length})`);
  const cron = await fetch(`${APP}/api/cron/notifications`);
  assert(cron.status === 401, "cron rejects missing secret");
  const res1 = await fetch(`${APP}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  const body = await res1.json();
  assert(res1.status === 200 && body.claimed > 0, `cron claimed ${body.claimed}`);
  // Drain anything left from earlier runs so this society's rows are all processed.
  for (let i = 0; i < 20; i++) {
    const more = await (await fetch(`${APP}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } })).json();
    if (!more.claimed) break;
  }
  const configured = Boolean(process.env.RESEND_API_KEY && process.env.NOTIFICATIONS_FROM_EMAIL);
  const after = (await admin.from("notification_delivery_logs").select("status, notifications!inner(user_id)").eq("channel", "email").eq("notifications.user_id", residentUser.id)).data;
  if (!configured) assert(after.every((r) => r.status === "pending_integration"), "without Resend keys → pending_integration (not 'sent')");
  else assert(after.every((r) => ["sent", "failed", "queued"].includes(r.status)), "Resend configured → delivery attempted");

  console.log("Email opt-out");
  const res = await session(s.emails.resident, true);
  await res.goto("/app/profile");
  const toggle = res.getByRole("switch", { name: "Email updates" });
  assert((await toggle.getAttribute("aria-checked")) === "true", "email updates on by default");
  await toggle.click();
  assert(await until(async () => (await admin.from("notification_preferences").select("enabled").eq("user_id", residentUser.id).eq("channel", "email").maybeSingle()).data?.enabled === false), "opt-out saved");
  const before = new Date().toISOString();
  ok(await admApi.rpc("transition_booking", { p_booking_id: bk.id, p_to: "closed", p_note: null }));
  const latest = (await admin.from("notification_delivery_logs").select("status, created_at, notifications!inner(user_id)").eq("channel", "email").eq("notifications.user_id", residentUser.id).gte("created_at", before).order("created_at", { ascending: false }).limit(1)).data?.[0];
  assert(latest?.status === "skipped", "new email after opt-out is skipped");
  const denied = await res.request.get("/admin/reports/export?type=bookings&range=30d");
  assert(denied.status() === 403, "resident cannot export reports");

  console.log("Reports");
  const off = await session(s.emails.admin, false);
  await off.goto("/admin/reports?range=7d");
  await off.getByText("Requests created", { exact: true }).waitFor();
  assert(await off.getByText("₹350").first().isVisible(), "collected ₹350 tile");
  await off.locator(".recharts-bar-rectangle path").first().waitFor({ timeout: 15000 });
  assert(true, "charts render bars");
  assert(await off.getByRole("cell", { name: "Tariq Tech" }).isVisible(), "technician table row");
  const csv = await off.request.get("/admin/reports/export?type=bookings&range=7d");
  const text = await csv.text();
  assert(csv.status() === 200 && /text\/csv/.test(csv.headers()["content-type"]) && text.includes(bk.reference), "bookings CSV contains the request");
  const pcsv = await (await off.request.get("/admin/reports/export?type=payments&range=7d")).text();
  assert(pcsv.includes("350") && /RCT-/.test(pcsv), "payments CSV has the receipt");
  const tcsv = await (await off.request.get("/admin/reports/export?type=technicians&range=7d")).text();
  assert(tcsv.includes("Tariq Tech"), "technicians CSV");

  console.log("Audit log");
  await off.goto("/admin/audit");
  assert((await off.getByTestId("audit-row").count()) > 0, "audit rows listed");
  await off.goto(`/admin/audit?entity=payment_transactions`);
  const rows = off.getByTestId("audit-row");
  assert((await rows.count()) === 0 || (await rows.first().innerText()).includes("payment"), "entity filter applies");
  await res.goto("/admin/audit");
  assert(!res.url().includes("/admin/audit"), "resident redirected away from audit log");

  console.log("Integrations tab");
  await off.goto("/admin/settings?tab=integrations");
  await off.getByText(configured ? "Active" : "Pending setup").first().waitFor();
  assert(true, `email integration shown as ${configured ? "active" : "pending setup"}`);
  await off.screenshot({ path: "/var/tmp/p5-integrations.png", fullPage: true });
  await off.goto("/admin/reports?range=7d");
  await off.screenshot({ path: "/var/tmp/p5-reports.png", fullPage: true });

  console.log("\nPhase 5 e2e PASSED");
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
