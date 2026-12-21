#!/usr/bin/env node
/**
 * End-to-end run of the whole marketplace in a real browser, against a
 * running app (APP_URL, default http://localhost:3000) and LOCAL Supabase.
 *
 *   Pro applies (profile + ID upload) → staff verify the document and approve
 *   → Pro goes on duty → customer adds an address and posts a job → Pro takes
 *   it from the pool, travels, arrives, works, completes, records cash →
 *   receipt issued and visible to the customer.
 *
 * Seeds its own users and a run-specific service area with the service-role
 * key, so it never touches existing data. Refuses to run against a non-local
 * Supabase URL.
 *
 *   npm run test:e2e
 */
import { createRequire } from "node:module";
// Playwright is provided by the environment (global install), not a project dependency.
const { chromium } = createRequire(import.meta.url)("playwright");
import { APP, admin, assert, resetRateLimits, until } from "./lib.mjs";
import { createUser, login } from "./lib-seed.mjs";

if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(process.env.NEXT_PUBLIC_SUPABASE_URL || "")) {
  console.error("Refusing to run: NEXT_PUBLIC_SUPABASE_URL is not a local Supabase.");
  process.exit(1);
}

const run = Date.now().toString(36);
const pw = "E2e-pass-" + run;
const pincode = String(500000 + (Date.now() % 99999)).padStart(6, "9");
const emails = { staff: `staff-${run}@tt.test`, pro: `pro-${run}@tt.test`, customer: `cust-${run}@tt.test` };
// 1×1 PNG used as the Pro's ID photo.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const must = ({ data, error }) => { if (error) throw error; return data; };

console.log(`Run ${run} · pincode ${pincode}`);
await resetRateLimits();

// --- Seed ---------------------------------------------------------------
const staffId = await createUser(emails.staff, pw, "Meera Ops");
await createUser(emails.pro, pw, "Ravi Patil");
await createUser(emails.customer, pw, "Asha Kulkarni");
must(await admin.from("staff_members").insert({ user_id: staffId }));
const role = must(await admin.from("roles").select("id").eq("key", "super_admin").single());
must(await admin.from("staff_roles").insert({ user_id: staffId, role_id: role.id }));
must(await admin.from("service_areas").insert({ pincode, area_name: `E2E ${run}`, city: "Pune" }));
const elec = must(await admin.from("service_categories").select("id").eq("slug", "electrician").single());
const price = must(await admin.from("service_pricing").select("id").eq("category_id", elec.id).is("subcategory_id", null).eq("is_active", true).maybeSingle());
if (!price) must(await admin.from("service_pricing").insert({ category_id: elec.id, pricing_type: "inspection", amount: 199 }));

const browser = await chromium.launch();
const errors = [];
async function session(email, viewport) {
  const ctx = await browser.newContext({ baseURL: APP, viewport });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${email}: ${e.message}`));
  await login(page, email, pw);
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60000 });
  return page;
}
const phone = { width: 390, height: 844 };

try {
  // --- Pro applies ------------------------------------------------------
  const pro = await session(emails.pro, phone);
  await pro.goto("/pro/join");
  await pro.fill("#pro-phone", "98" + String(Date.now()).slice(-8));
  await pro.fill("#pro-exp", "6");
  await pro.getByRole("button", { name: "Electrician" }).click();
  await pro.fill("#pro-pin", pincode);
  await pro.fill("#pro-area", "Kothrud");
  await pro.getByRole("button", { name: "Continue" }).click();
  await pro.locator("#doc-file").waitFor({ state: "attached", timeout: 20000 });
  await pro.setInputFiles("#doc-file", { name: "id.png", mimeType: "image/png", buffer: PNG });
  await pro.getByText("Photo ID").first().waitFor({ timeout: 20000 });
  await pro.getByRole("button", { name: "Send for review" }).click();
  const proRow = await until(async () => (await admin.from("pros").select("id,status").eq("email", emails.pro).maybeSingle()).data?.status === "pending" && (await admin.from("pros").select("id").eq("email", emails.pro).single()).data);
  assert(proRow, "Pro application submitted (pending)");

  // --- Staff verify and approve ----------------------------------------
  const ops = await session(emails.staff, { width: 1440, height: 900 });
  await ops.goto(`/admin/pros/${proRow.id}`);
  await ops.getByRole("button", { name: "Verify" }).click();
  await ops.getByText("Verified").first().waitFor({ timeout: 20000 });
  await ops.getByRole("button", { name: "Approve" }).click();
  await ops.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  assert(await until(async () => (await admin.from("pros").select("status").eq("id", proRow.id).single()).data?.status === "approved"), "staff approved the Pro");

  // --- Pro goes on duty -------------------------------------------------
  await pro.goto("/pro");
  await pro.getByRole("switch").click();
  assert(await until(async () => (await admin.from("pros").select("availability").eq("id", proRow.id).single()).data?.availability === "available"), "Pro is on duty");

  // --- Customer posts a job --------------------------------------------
  const cust = await session(emails.customer, phone);
  await cust.goto("/app/addresses/new");
  await cust.fill("#addr-line1", "Flat 4, Sai Residency");
  await cust.fill("#addr-area", "Kothrud");
  await cust.fill("#addr-city", "Pune");
  await cust.fill("#addr-pincode", pincode);
  await cust.fill("#addr-contactPhone", "9876543210");
  await cust.getByRole("button", { name: /save/i }).click();
  await cust.waitForURL((u) => !u.pathname.endsWith("/new"), { timeout: 20000 });
  await cust.goto("/app/book");
  await cust.getByText("Electrician").first().click();
  await cust.getByText("Fan repair").click();
  await cust.fill("textarea", "Bedroom fan hums but doesn't spin");
  await cust.getByRole("button", { name: /continue/i }).click();
  await cust.getByRole("button", { name: /continue/i }).click();
  await cust.locator('button:has-text(":")').filter({ hasNot: cust.locator("[disabled]") }).first().click();
  await cust.getByRole("button", { name: /continue/i }).click();
  await cust.getByRole("button", { name: /post/i }).last().click();
  await cust.waitForURL(/\/app\/jobs\/[0-9a-f-]{36}/, { timeout: 30000 });
  const jobId = new URL(cust.url()).pathname.split("/").pop();
  assert((await admin.from("bookings").select("status").eq("id", jobId).single()).data?.status === "open", "job posted to the pool");

  // --- Pro takes it and does the work -----------------------------------
  await pro.goto("/pro/pool");
  await pro.locator(`[data-job="${jobId}"]`).getByRole("button", { name: "Take this job" }).click();
  await pro.waitForURL(new RegExp(`/pro/jobs/${jobId}`), { timeout: 20000 });
  assert((await admin.from("bookings").select("pro_id").eq("id", jobId).single()).data?.pro_id === proRow.id, "Pro claimed the job");
  for (const step of ["Start travelling", "I've arrived", "Start work"]) {
    await pro.getByRole("button", { name: step }).first().click();
    await pro.getByRole("button", { name: step }).first().waitFor({ state: "detached", timeout: 20000 });
  }
  await pro.getByRole("button", { name: "Mark work complete" }).click();
  await pro.getByRole("button", { name: "Yes, it's done" }).click();
  assert(await until(async () => (await admin.from("bookings").select("status").eq("id", jobId).single()).data?.status === "work_completed"), "work completed");
  await pro.getByRole("button", { name: /Record payment/ }).click();
  await pro.getByRole("button", { name: /^Record ₹/ }).click();
  const receipt = await until(async () => {
    const pay = (await admin.from("payments").select("id,amount_paid").eq("booking_id", jobId).maybeSingle()).data;
    if (!pay || Number(pay.amount_paid) <= 0) return null;
    return (await admin.from("payment_receipts").select("receipt_number").eq("payment_id", pay.id).limit(1).maybeSingle()).data;
  });
  assert(receipt, `cash recorded, receipt ${receipt?.receipt_number}`);

  // --- Customer sees the result -----------------------------------------
  await cust.reload();
  await cust.getByText(receipt.receipt_number).first().waitFor({ timeout: 20000 });
  assert(true, "customer sees the receipt on the job");

  assert(errors.length === 0, `no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
  console.log("Marketplace e2e: ok");
} finally {
  await browser.close();
}
