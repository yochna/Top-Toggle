/** Photos: made small before sending, big ones refused, deleted once the job is over. And the moving parts of the home page. Local Supabase only. */
import { createRequire } from "node:module";
import { APP, admin, assert, launch, resetRateLimits } from "./lib.mjs";
import { createUser, login, userClient } from "./lib-seed.mjs";
import { addressArgs, must, PNG } from "./lib-flow.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
await resetRateLimits();
const run = Date.now().toString(36), pw = `E2e-pass-${run}`, mail = `photo-${run}@tt.test`, MB = 1024 * 1024;
const id = await createUser(mail, pw, "Photo Tester");
const api = await userClient(mail, pw);
const { data: area } = await admin.from("service_areas").select("pincode").limit(1).single();
must(await api.rpc("save_address", addressArgs(area.pincode)));
const browser = await launch(chromium);
try {
  const page = await (await browser.newContext({ baseURL: APP, viewport: { width: 390, height: 844 } })).newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, mail, pw);
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));

  // A 12-megapixel photo full of detail, upright, with a place and "turn me" hidden in it.
  const b64 = await page.evaluate(async () => {
    const c = document.createElement("canvas"); c.width = 4000; c.height = 3000;
    const g = c.getContext("2d"), d = g.createImageData(4000, 3000);
    for (let i = 0; i < d.data.length; i += 4) { const n = Math.random() * 90; d.data[i] = n + (i / 4 % 4000) / 30; d.data[i + 1] = n + i / 480000; d.data[i + 2] = n; d.data[i + 3] = 255; }
    g.putImageData(d, 0, 0);
    const b = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.95));
    return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1]); r.readAsDataURL(b); });
  });
  const raw = Buffer.from(b64, "base64");
  const tiff = Buffer.from("49492a0008000000010012010300010000000600000000000000", "hex"); // orientation 6
  const exif = Buffer.concat([Buffer.from("Exif\0\0"), tiff, Buffer.from("HIDDEN-PLACE")]);
  const big = Buffer.concat([raw.subarray(0, 2), Buffer.from([0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 255]), exif, raw.subarray(2)]);
  assert(big.length > 3 * MB, `the phone photo is big (${(big.length / MB).toFixed(1)} MB)`);

  await page.goto("/app/book");
  await page.getByRole("button", { name: "Electrician" }).click();
  await page.locator('[aria-label="Problem"] button').first().click();
  await page.fill("#desc", "The switch board sparks when I turn on the fan");
  await page.getByText("Start with one close to the problem.").waitFor();
  const input = page.getByTestId("photo-input");
  await input.setInputFiles({ name: "IMG_1.jpg", mimeType: "image/jpeg", buffer: big });
  await page.getByText("One more from further back").waitFor({ timeout: 30_000 });
  const folder = JSON.parse(await page.evaluate(() => Object.values(sessionStorage).find((v) => v.includes('"photos"')))).photos[0].path.split("/")[0];
  const [f] = must(await admin.storage.from("booking-media").list(folder));
  assert(f.metadata.size <= 500 * 1024 && f.metadata.mimetype === "image/jpeg", `it arrives under 500 KB (${Math.round(f.metadata.size / 1024)} KB)`);
  const stored = Buffer.from(await must(await admin.storage.from("booking-media").download(`${folder}/${f.name}`)).arrayBuffer());
  const size = await page.evaluate(async (b) => { const i = await createImageBitmap(new Blob([Uint8Array.from(atob(b), (x) => x.charCodeAt(0))], { type: "image/jpeg" })); return [i.width, i.height]; }, stored.toString("base64"));
  assert(size[1] > size[0] && size[1] >= 800, `still sharp and the right way up (${size.join(" x ")})`);
  assert(!stored.includes("HIDDEN-PLACE"), "without the hidden details, such as where it was taken");

  await input.setInputFiles({ name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(2 * MB, 7) });
  await page.getByText(/broken\.jpg didn't upload/).waitFor();
  await input.setInputFiles({ name: "small.png", mimeType: "image/png", buffer: PNG });
  await page.getByText("gives your Pro a clear picture").waitFor();
  assert(must(await admin.storage.from("booking-media").list(folder)).length === 2, "a file that can't be read is refused, a small one is fine");
  assert((await api.storage.from("booking-media").upload(`${folder}/${crypto.randomUUID()}.jpg`, raw, { contentType: "image/jpeg" })).error, "storage itself refuses a big photo");

  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/photos-step.png`, fullPage: true });

  // Send it, then finish the job eight days ago.
  await page.getByRole("button", { name: /^continue/i }).click();
  await page.getByRole("button", { name: /^continue/i }).click();
  await page.getByRole("radio", { name: /Urgent visit/ }).click();
  await page.getByRole("button", { name: /^continue/i }).click();
  await page.getByRole("button", { name: "Send urgent request" }).click();
  await page.waitForURL(/\/app\/jobs\/[0-9a-f-]{36}/);
  const job = page.url().match(/jobs\/([0-9a-f-]{36})/)[1];
  const files = async () => must(await admin.storage.from("booking-media").list(job)).length;
  const rows = async () => must(await admin.from("booking_attachments").select("id").eq("booking_id", job)).length;
  const cron = async () => { const r = await fetch(`${APP}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }); assert(r.status === 200, "the daily job runs"); return r.json(); };
  await cron();
  assert(await files() === 2 && await rows() === 2, "photos of a running job stay");
  must(await api.rpc("transition_booking", { p_booking_id: job, p_to: "cancelled", p_note: "Photo test" }));
  await cron();
  assert(await files() === 2, "and stay for the week after it");
  await page.goto(`/app/jobs/${job}`);
  assert(await page.getByText("Photos are deleted 7 days after the job is over").count() === 1, "the customer is told when they go");
  must(await admin.from("bookings").update({ cancelled_at: new Date(Date.now() - 8 * 86_400_000).toISOString() }).eq("id", job));
  const c = must(await api.rpc("raise_complaint", { p_booking_id: job, p_subject: "Photo test", p_description: "Keep the photos" }));
  await cron();
  assert(await files() === 2, "an open complaint keeps them");
  must(await admin.from("complaints").delete().eq("id", c.id));
  const done = await cron();
  assert(done.photos >= 2 && await files() === 0 && await rows() === 0, "then the files and their records are gone");
  await page.goto(`/app/jobs/${job}`);
  await page.getByText("The switch board sparks").first().waitFor({ state: "attached" });
  assert(!(await page.getByText("No photos yet").count()), "and the job page still opens");

  // The home page: steps follow the scroll, and a click jumps to one.
  const wide = await (await browser.newContext({ baseURL: APP, viewport: { width: 1280, height: 800 } })).newPage();
  wide.on("pageerror", (e) => errors.push(e.message));
  await wide.addInitScript(() => localStorage.setItem("tt-tour-seen", "1"));
  await wide.goto("/");
  const step = (name) => wide.locator("#how").getByRole("button", { name });
  await step(/Confirm the finished work/).click();
  await wide.locator('#how button[aria-expanded="true"]', { hasText: "Confirm the finished work" }).waitFor();
  assert(await wide.locator('#how button[aria-expanded="true"]').count() === 1, "one step is open at a time");
  await wide.getByText("You checked the work and gave the completion code. Now rate the visit.").waitFor();
  const q = wide.locator("#faq details").first();
  await q.locator("summary").click();
  await q.locator("p").waitFor();
  const calm = await (await browser.newContext({ baseURL: APP, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" })).newPage();
  await calm.goto("/#how");
  await calm.locator("#how").getByText("Pick the service, describe the problem").waitFor();
  assert(await calm.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "on a phone every step is open, and nothing sticks out");
  assert(!errors.length, `no page errors ${errors.join("; ")}`);
  console.log("Photos e2e: ok");
} finally {
  await browser.close();
}
