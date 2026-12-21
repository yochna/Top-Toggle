#!/usr/bin/env node
/**
 * Phase 1 acceptance: users log in and reach the correct society dashboard.
 *   node --env-file=.env.local scripts/e2e/phase1.mjs
 */
import { createRequire } from "node:module";
// Playwright is resolved from the environment (not a project dependency).
const { chromium } = createRequire(import.meta.url)("playwright");
import { APP, admin, assert, latestLink, resetRateLimits } from "./lib.mjs";

const run = Date.now().toString(36);
const OWNER = `owner-${run}@tt.test`;
const ADMIN = `admin-${run}@tt.test`;
const RESIDENT = `resident-${run}@tt.test`;
const OUTSIDER = `outsider-${run}@tt.test`;
const CODE = `E${run.slice(-5).toUpperCase()}`;
const PASSWORD = "Toggle2026!";

const browser = await chromium.launch();
const newPage = async () => {
  const ctx = await browser.newContext({ baseURL: APP });
  ctx.setDefaultTimeout(45000); // first hit of each route compiles in dev mode
  return ctx.newPage();
};

async function acceptInvite(page, email) {
  const link = await latestLink(email);
  await page.goto(link);
  await page.waitForURL(/\/reset-password/, { timeout: 45000 });
  await page.fill("#password", PASSWORD);
  await page.fill("#confirm", PASSWORD);
  await page.click("button[type=submit]");
}

await resetRateLimits();
try {
  console.log("Platform admin");
  const t0 = Date.now();
  const { data: inv, error } = await admin.auth.admin.inviteUserByEmail(OWNER, {
    data: { full_name: "Platform Owner" },
    redirectTo: `${APP}/auth/callback?next=/reset-password`,
  });
  if (error) throw error;
  await admin.from("platform_admins").upsert({ user_id: inv.user.id });

  const owner = await newPage();
  await acceptInvite(owner, OWNER);
  await owner.waitForURL(/\/platform$/);
  assert(true, "invited platform admin set a password and landed on /platform");

  await owner.goto("/platform/societies?new=1");
  await owner.fill("#name", `Green Valley ${run}`);
  await owner.fill("#code", CODE);
  await owner.fill("#city", "Pune");
  await owner.fill("#adminName", "Asha Admin");
  await owner.fill("#adminEmail", ADMIN);
  await owner.click("text=Create society");
  await owner.waitForURL(/\/platform\/societies\/[0-9a-f-]{36}$/, { timeout: 45000 });
  assert(await owner.isVisible("text=Asha Admin"), "society created with its first administrator");
  const societyId = owner.url().split("/").pop();

  const { count: cats } = await admin.from("service_categories").select("id", { count: "exact", head: true }).eq("society_id", societyId);
  assert(cats === 8, "default service catalogue seeded for the new society");

  console.log("Society admin");
  const adm = await newPage();
  await acceptInvite(adm, ADMIN);
  await adm.waitForURL(/\/admin$/);
  assert(await adm.isVisible("text=Finish setting up"), "society admin lands on /admin with setup checklist");
  await adm.goto("/platform");
  await adm.waitForURL(/\/admin/);
  assert(!adm.url().includes("/platform"), "society admin is bounced from /platform");
  await adm.goto("/app");
  await adm.waitForURL(/\/admin/);
  assert(true, "society admin without resident role is bounced from /app");

  console.log("Resident (roster → sign-up → auto-link)");
  const { data: b } = await admin.from("buildings").insert({ society_id: societyId, name: "Tower B" }).select().single();
  const { data: apt } = await admin.from("apartments").insert({ society_id: societyId, building_id: b.id, number: "B-1204" }).select().single();
  await admin.from("apartment_residents").insert({ society_id: societyId, apartment_id: apt.id, full_name: "Riya Sharma", email: RESIDENT });

  const res = await newPage();
  await res.goto("/signup");
  await res.fill("#fullName", "Riya Sharma");
  await res.fill("#email", RESIDENT);
  await res.fill("#password", PASSWORD);
  await res.click("button[type=submit]");
  await res.waitForURL(/\/app$/, { timeout: 45000 });
  assert(await res.isVisible("text=What needs fixing?"), "resident lands on resident home");
  assert(await res.isVisible("text=Tower B · Flat B-1204"), "resident sees their tower and flat");
  assert(await res.locator("ul >> text=Electrician").isVisible(), "resident sees the service catalogue");
  await res.goto("/admin");
  await res.waitForURL(/\/app/);
  assert(true, "resident is bounced from /admin");

  console.log("Outsider (no roster entry)");
  const out = await newPage();
  await out.goto("/signup");
  await out.fill("#fullName", "Random Person");
  await out.fill("#email", OUTSIDER);
  await out.fill("#password", PASSWORD);
  await out.click("button[type=submit]");
  await out.waitForURL(/\/no-access$/, { timeout: 45000 });
  assert(await out.isVisible("text=We couldn't find"), "unlisted user lands on /no-access");

  console.log("Sign in / out");
  await res.click("[aria-label='Account menu']");
  await res.click("text=Sign out");
  await res.waitForURL(/\/login/);
  await res.goto("/app");
  await res.waitForURL(/\/login\?next=%2Fapp/);
  assert(true, "signed-out user is sent to /login with next");
  await res.fill("#email", RESIDENT);
  await res.fill("#password", "wrong-password1");
  await res.click("button[type=submit]");
  await res.locator("text=don't match").waitFor();
  assert(true, "wrong password is rejected");
  await res.fill("#password", PASSWORD);
  await res.click("button[type=submit]");
  await res.waitForURL(/\/app$/);
  assert(true, "password sign-in returns resident to /app");

  console.log("Phone OTP without SMS provider");
  const ph = await newPage();
  await ph.goto("/login");
  await ph.click("role=tab[name=/Phone/]");
  await ph.fill("#phone", "9876543210");
  await ph.click("text=Send code");
  await ph.locator("form [role=alert]").waitFor();
  assert(true, "phone OTP reports a clear error when SMS is not configured");
  console.log("  (message:", (await ph.locator("form [role=alert]").innerText()).trim(), ")");

  console.log("\nPhase 1 e2e: PASSED");
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
