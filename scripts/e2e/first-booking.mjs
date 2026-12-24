/** A brand-new customer books an urgent visit, adding an address on the way. Local Supabase only. */
import { createRequire } from "node:module";
import { APP, admin, assert, launch } from "./lib.mjs";
import { createUser, login } from "./lib-seed.mjs";
import { PNG } from "./lib-flow.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const email = `first-${Date.now()}@tt.test`, pw = "E2e-pass-123456", shots = process.env.E2E_SHOTS;
const id = await createUser(email, pw, "Nila Rao");
const { data: area } = await admin.from("service_areas").select("pincode").limit(1).single();
const browser = await launch(chromium);
try {
  const page = await (await browser.newContext({ baseURL: APP, viewport: { width: 390, height: 844 } })).newPage();
  page.setDefaultTimeout(8000);
  const snap = async (n) => { if (shots) { await page.waitForTimeout(600); await page.screenshot({ path: `${shots}/first-${n}.png`, fullPage: true }); } };
  const next = () => page.getByRole("button", { name: /^continue/i }).click();
  await login(page, email, pw);
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/app/book");
  await page.getByRole("button", { name: "Electrician" }).click();
  await snap("issues");
  await page.locator('[aria-label="Problem"] button').first().click();
  await page.fill("#desc", "The switch board sparks when I turn on the fan");
  await page.getByTestId("photo-input").setInputFiles({ name: "board.png", mimeType: "image/png", buffer: PNG });
  await page.locator('button:has-text("Continue"):not([disabled])').waitFor();
  await next();
  await page.getByRole("link", { name: "Add your address" }).waitFor();
  assert(!(await page.getByRole("button", { name: /^continue/i }).count()), "with no address, adding one is the only step");
  await page.getByRole("link", { name: "Add your address" }).click();
  for (const [k, v] of Object.entries({ flatNo: "9", building: "Rose Court", area: "Camp", city: "Pune", pincode: String(area.pincode), contactPhone: "9876543211" })) await page.fill(`#addr-${k}`, v);
  await page.getByRole("button", { name: /save/i }).click();
  await page.waitForURL(/\/app\/book/);
  await next();
  await page.getByRole("radio", { name: /Urgent visit/ }).click();
  await snap("emergency");
  await next();
  await page.getByText("Nothing to pay now").waitFor();
  await snap("review");
  await page.getByRole("button", { name: "Send urgent request" }).click();
  await page.waitForURL(/\/app\/jobs\/[0-9a-f-]{36}/);
  const { data: job } = await admin.from("bookings").select("priority, description, status, visit_fee").eq("customer_id", id).single();
  assert(job.priority === "emergency" && job.status === "open" && job.description.startsWith("The switch board") && Number(job.visit_fee) === 150, "urgent request sent with its description and the ₹150 charge");
  await snap("posted");
  await page.goto("/app");
  await page.getByRole("heading", { name: "Your booking" }).waitFor();
  await snap("home");
  console.log("First booking e2e: ok");
} finally {
  await browser.close();
}
