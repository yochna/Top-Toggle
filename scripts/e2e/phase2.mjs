#!/usr/bin/env node
/**
 * Phase 2 acceptance (society setup): towers & flats, residents, import.
 *   node --env-file=.env.local scripts/e2e/phase2.mjs
 */
import { createRequire } from "node:module";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
import { APP, admin, assert, resetRateLimits, until } from "./lib.mjs";
import { createSocietyWithAdmin, createUser, login } from "./lib-seed.mjs";

const run = Date.now().toString(36);
const PASSWORD = "Toggle2026!";
const ADMIN = `p2admin-${run}@tt.test`;
const EARLY = `early-${run}@tt.test`;
const CODE = `F${run.slice(-5).toUpperCase()}`;

const browser = await chromium.launch();
const ctx = await browser.newContext({ baseURL: APP });
ctx.setDefaultTimeout(45000);
const page = await ctx.newPage();
const toast = (text) => page.locator("[data-sonner-toast]", { hasText: text }).first().waitFor();

await resetRateLimits();
try {
  const { societyId } = await createSocietyWithAdmin({ name: `Lake View ${run}`, code: CODE, adminEmail: ADMIN, password: PASSWORD });
  const earlyId = await createUser(EARLY, PASSWORD, "Early Bird");

  console.log("Buildings");
  await login(page, ADMIN, PASSWORD);
  await page.waitForURL(/\/admin$/);
  await page.goto("/admin/buildings");
  await page.getByRole("button", { name: "Add tower" }).first().click();
  await page.fill("#b-name", "Tower A");
  await page.fill("#b-code", "A");
  await page.locator("[role=dialog] button[type=submit]").click();
  await toast("Tower A added");
  await page.getByRole("link", { name: /Tower A/ }).click();
  await page.waitForURL(/\/admin\/buildings\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "Generate flats" }).click();
  await page.fill("#ff", "1");
  await page.fill("#ft", "3");
  await page.fill("#uf", "2");
  await page.locator("[role=dialog] button[type=submit]").click();
  await toast("6");
  const { count: flats } = await admin.from("apartments").select("id", { count: "exact", head: true }).eq("society_id", societyId);
  assert(flats === 6, "generated 6 flats (3 floors × 2)");
  await page.getByText("A-301").waitFor();
  assert(true, "flat list shows A-301");

  console.log("Residents");
  await page.goto("/admin/residents");
  await page.getByRole("button", { name: "Add resident" }).click();
  const flatOpt = await page.locator("#r-flat option", { hasText: "A-101" }).getAttribute("value");
  await page.selectOption("#r-flat", flatOpt);
  await page.fill("#r-name", "Early Bird");
  await page.fill("#r-email", EARLY);
  await page.locator("[role=dialog] button[type=submit]").click();
  await toast("linked to their existing account");
  assert(true, "resident with an existing verified account is linked immediately");
  await page.getByRole("cell", { name: /^Early Bird/ }).first().waitFor();
  assert(await page.getByText("Signed up").first().isVisible(), "table shows the account as signed up");

  // Validation: neither email nor phone.
  await page.getByRole("button", { name: "Add resident" }).click();
  await page.selectOption("#r-flat", flatOpt);
  await page.fill("#r-name", "No Contact");
  await page.locator("[role=dialog] button[type=submit]").click();
  await page.getByText("Add an email or a mobile number").waitFor();
  assert(true, "rejects a resident without email or mobile");
  await page.keyboard.press("Escape");

  console.log("Import");
  const dir = mkdtempSync(join(tmpdir(), "tt-e2e-"));
  const csv = join(dir, "residents.csv");
  writeFileSync(
    csv,
    [
      "Building,Flat No,Full Name,Email ID,Mobile,Type",
      `Tower A,A-102,Meera Iyer,meera-${run}@tt.test,98200 11111,Owner`,
      "A,a-201,Rahul Iyer,,9820011112,family",
      `Tower A,A-101,Early Bird Again,${EARLY},,owner`,
      "Tower Z,Z-1,Ghost,ghost@tt.test,,owner",
      "Tower A,A-202,Bad Phone,,12345,tenant",
      "Tower A,A-203,Odd Type,odd@tt.test,,landlady",
      "Tower A,A-102,Meera Copy,,98200 11111,owner",
    ].join("\n"),
  );
  await page.goto("/admin/residents/import");
  await page.setInputFiles("[data-testid=import-file]", csv);
  const summary = page.getByTestId("import-summary");
  await summary.waitFor();
  const s = await summary.innerText();
  assert(/7 rows/.test(s) && /2 ready/.test(s) && /2 duplicates/.test(s) && /3 with errors/.test(s), `dry run summary: ${s.replace(/\s+/g, " ")}`);
  const { count: before } = await admin.from("apartment_residents").select("id", { count: "exact", head: true }).eq("society_id", societyId);
  assert(before === 1, "dry run wrote nothing");
  assert(await page.getByText('Tower "Tower Z" not found').isVisible(), "unknown tower reported");
  assert(await page.getByText('"12345" is not a valid mobile number').isVisible(), "bad phone reported");
  await page.getByRole("button", { name: "Import 2 residents" }).click();
  await page.getByTestId("import-done").waitFor();
  const { data: imported } = await admin.from("apartment_residents").select("full_name, phone, occupancy").eq("society_id", societyId).order("full_name");
  assert(imported.length === 3, "2 rows imported");
  const rahul = imported.find((r) => r.full_name === "Rahul Iyer");
  assert(rahul?.phone === "+919820011112" && rahul.occupancy === "family_member", "phone normalised and occupancy parsed (tower matched by code, flat case-insensitive)");

  console.log("Move out");
  await page.goto("/admin/residents");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Actions for Early Bird" }).click();
  await page.getByRole("menuitem", { name: "Mark moved out" }).click();
  await toast("Marked as moved out");
  const { data: mem } = await admin.from("society_members").select("status").eq("society_id", societyId).eq("user_id", earlyId).single();
  assert(mem.status === "inactive", "moved-out resident's membership is inactive");
  await page.goto("/admin/residents?view=former");
  await page.getByRole("cell", { name: /^Early Bird/ }).first().waitFor();
  assert(true, "former residents tab lists them");

  console.log("Vendors & technicians");
  await page.goto("/admin/vendors");
  await page.getByRole("button", { name: "Add vendor" }).first().click();
  await page.fill("#v-name", "Spark Services");
  await page.fill("#v-gst", "27abcde1234f1z");
  await page.locator("[role=dialog] button[type=submit]").click();
  await page.getByText("GSTIN is 15 characters").waitFor();
  assert(true, "invalid GSTIN rejected");
  await page.fill("#v-gst", "27abcde1234f1z5");
  await page.locator("[role=dialog] button[type=submit]").click();
  await toast("Spark Services added");

  await page.goto("/admin/technicians");
  await page.getByRole("button", { name: "Add technician" }).first().click();
  await page.fill("#t-name", "Suresh Patil");
  await page.fill("#t-phone", "98000 10001");
  await page.getByRole("button", { name: "Electrician", exact: true }).click();
  await page.locator("[role=dialog] button[type=submit]").click();
  await toast("Suresh Patil added");
  const { data: tech } = await admin.from("technicians").select("id, phone, technician_skills(category_id)").eq("society_id", societyId).single();
  assert(tech.phone === "+919800010001" && tech.technician_skills.length === 1, "technician saved with normalised phone and skill");

  // Duplicate mobile is refused with a clear message.
  await page.getByRole("button", { name: "Add technician" }).first().click();
  await page.fill("#t-name", "Someone Else");
  await page.fill("#t-phone", "+91 98000 10001");
  await page.locator("[role=dialog] button[type=submit]").click();
  await toast("already exists");
  assert(true, "duplicate technician mobile refused");
  await page.keyboard.press("Escape");

  await page.goto(`/admin/technicians/${tech.id}`);
  await page.getByRole("switch", { name: "Works on Mon" }).click();
  await page.getByRole("switch", { name: "Works on Tue" }).click();
  await page.getByRole("button", { name: "Save hours" }).click();
  await toast("Working hours saved");
  const { count: hrs } = await admin.from("technician_availability").select("id", { count: "exact", head: true }).eq("technician_id", tech.id);
  assert(hrs === 2, "custom weekly hours saved (Mon, Tue)");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  await page.fill("#l-from", today);
  await page.fill("#l-to", today);
  await page.fill("#l-why", "Family function");
  await page.getByRole("button", { name: "Add leave" }).click();
  await toast("Leave added");
  await page.goto("/admin/technicians");
  await page.getByText("On leave today").waitFor();
  assert(true, "technician list shows leave today");

  const tcsv = join(dir, "technicians.csv");
  writeFileSync(tcsv, ["Name,Mobile,Skills,Vendor", "Imran Shaikh,9800010002,\"Plumber, Carpenter\",Spark Services", "Dup Suresh,+919800010001,Electrician,", "Odd Skill,9800010003,Astrology,"].join("\n"));
  await page.goto("/admin/technicians/import");
  await page.setInputFiles("[data-testid=import-file]", tcsv);
  await summary.waitFor();
  const ts = await summary.innerText();
  assert(/1 ready/.test(ts) && /1 duplicate/.test(ts) && /1 with errors/.test(ts), `technician dry run: ${ts.replace(/\s+/g, " ")}`);
  await page.getByRole("button", { name: "Import 1 technician" }).click();
  await page.getByTestId("import-done").waitFor();
  const { data: imran } = await admin.from("technicians").select("kind, vendor_id, technician_skills(category_id)").eq("society_id", societyId).eq("full_name", "Imran Shaikh").single();
  assert(imran.kind === "vendor" && imran.vendor_id && imran.technician_skills.length === 2, "imported vendor technician with two skills");

  console.log("Services & pricing");
  await page.goto("/admin/services");
  await page.getByRole("button", { name: "Add service" }).first().click();
  await page.fill("#c-name", "Lift Maintenance");
  await page.getByRole("button", { name: "cog" }).click().catch(() => {});
  await page.getByRole("button", { name: "home", exact: true }).click();
  await page.locator("[role=dialog] button[type=submit]").click();
  await toast("Lift Maintenance added");
  const { data: lift } = await admin.from("service_categories").select("id, slug, icon, display_order, service_subcategories(name, is_other)").eq("society_id", societyId).eq("name", "Lift Maintenance").single();
  assert(lift.slug === "lift-maintenance" && lift.icon === "home" && lift.service_subcategories.some((x) => x.is_other), "category created with slug, icon and an Other option");
  const liftRow = page.locator("li", { hasText: "Lift Maintenance" });
  await liftRow.waitFor();
  await liftRow.getByRole("button", { name: "Move up" }).click();
  const moved = await until(async () => (await admin.from("service_categories").select("display_order").eq("id", lift.id).single()).data.display_order < lift.display_order);
  if (!moved) console.log("toasts:", await page.locator("[data-sonner-toast]").allInnerTexts());
  assert(moved, "category moved up");
  if (!moved) console.log("toasts:", await page.locator("[data-sonner-toast]").allInnerTexts());
  await page.getByRole("switch", { name: "Lift Maintenance offered" }).click();
  const off = await until(async () => (await admin.from("service_categories").select("is_active").eq("id", lift.id).single()).data.is_active === false);
  assert(off, "category switched off");

  await page.getByRole("link", { name: /Lift Maintenance/ }).click();
  await page.getByRole("button", { name: "Add issue type" }).click();
  await page.fill("#s-name", "Lift stuck");
  await page.locator("[role=dialog] button[type=submit]").click();
  await toast("Lift stuck added");

  await page.goto("/admin/pricing");
  await page.getByRole("button", { name: "Set price for Electrician" }).click();
  await page.fill("#p-amt", "0");
  await page.locator("[role=dialog] button[type=submit]").click();
  await page.getByText("Enter an amount").waitFor();
  assert(true, "fixed price needs an amount");
  await page.fill("#p-amt", "299");
  await page.locator("[role=dialog] button[type=submit]").click();
  await toast("Price saved");
  await page.getByTestId("price-Electrician").waitFor();
  assert((await page.getByTestId("price-Electrician").innerText()).includes("299"), "Electrician shows ₹299");
  // Change it: old rule kept inactive.
  await page.getByRole("button", { name: "Set price for Electrician" }).click();
  await page.selectOption("#p-type", "quotation");
  await page.fill("#p-amt", "150");
  await page.locator("[role=dialog] button[type=submit]").click();
  await page.getByTestId("price-Electrician").filter({ hasText: "Quote" }).waitFor();
  const { data: rules } = await admin.from("service_pricing").select("pricing_type, is_active").eq("society_id", societyId);
  assert(rules.length === 2 && rules.filter((r) => r.is_active).length === 1 && rules.find((r) => r.is_active).pricing_type === "quotation", "price change keeps history with one active rule");

  console.log("Settings");
  await page.goto("/admin/settings?tab=scheduling");
  await page.getByRole("button", { name: "Sat" }).click();
  await page.fill("#w-start", "10:00");
  await page.getByRole("button", { name: "Save scheduling" }).click();
  await toast("Scheduling settings saved");
  const { data: st } = await admin.from("society_settings").select("working_days, work_start").eq("society_id", societyId).single();
  assert(JSON.stringify(st.working_days) === "[1,2,3,4,5]" && st.work_start.startsWith("10:00"), "scheduling saved (Mon–Fri from 10:00)");

  await page.goto("/admin/settings?tab=holidays");
  const nextYear = new Date().getFullYear() + 1;
  await page.fill("#h-date", `${nextYear}-01-26`);
  await page.fill("#h-name", "Republic Day");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await toast("Holiday added");

  await page.goto("/admin/settings?tab=team");
  await page.getByRole("button", { name: "Add team member" }).click();
  await page.fill("#i-email", `desk-${run}@tt.test`);
  await page.locator("[role=dialog] button[type=submit]").click();
  await toast("Invitation sent");
  await page.locator("li", { hasText: `desk-${run}@tt.test` }).waitFor();
  assert(true, "helpdesk invited and listed");
  assert(!(await page.getByRole("button", { name: /Remove Society administrator from Asha/ }).count()), "cannot remove own admin role");

  await page.goto("/admin/settings?tab=roles");
  const box = page.getByRole("checkbox", { name: "Helpdesk / reception: reports.view" });
  const was = await box.isChecked();
  await box.click();
  const toggled = await until(async () => {
    const { data: hd } = await admin.from("roles").select("id, role_permissions(permission_key)").eq("society_id", societyId).eq("key", "helpdesk").single();
    return hd.role_permissions.some((x) => x.permission_key === "reports.view") === !was;
  });
  assert(toggled, "helpdesk permission toggled");
  const { count: audits } = await admin.from("audit_logs").select("id", { count: "exact", head: true }).eq("society_id", societyId).in("action", ["role.permission_granted", "role.permission_revoked", "society_settings.update", "society_holidays.insert"]);
  assert(audits >= 3, "settings and permission changes are audited");

  console.log("\nPhase 2 (setup) e2e: PASSED");
} catch (e) {
  await page.screenshot({ path: "/tmp/claude-0/s/847780914970/scratchpad/phase2-fail.png" }).catch(() => {});
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
