/** Simple jobs approved without our team: switched on in Settings, booked on the site, then paid as usual. Local Supabase only. */
import { createRequire } from "node:module";
import { APP, admin, assert, launch, resetRateLimits } from "./lib.mjs";
import { createUser, login, userClient } from "./lib-seed.mjs";
import { addressArgs, freeSlots, makeStaff, must, photoFile, proApplies, requireLocal, societyApproves, tryBook } from "./lib-flow.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
requireLocal();
await resetRateLimits();
const run = `a${Date.now().toString(36)}`, pw = `E2e-pass-${run}`, pincode = `6${String(Date.now()).slice(-5)}`, shots = process.env.E2E_SHOTS;
const mail = (n) => `${n}-${run}@tt.test`, people = ["owner", "cust", "second", "pro", "sadmin"];
const ids = Object.fromEntries(await Promise.all(people.map(async (n) => [n, await createUser(mail(n), pw, `T ${n}`)])));
await makeStaff(ids.owner, "super_admin");
must(await admin.from("service_areas").insert({ pincode, area_name: `E2E ${run}`, city: "Pune" }));
const cat = must(await admin.from("service_categories").select("id, name").eq("slug", "plumber").single());
const priced = must(await admin.from("service_pricing").select("amount, service_subcategories!inner(id, name, is_active, is_other)").eq("category_id", cat.id).eq("pricing_type", "fixed").eq("is_active", true).eq("service_subcategories.is_active", true).order("amount"));
const issues = priced.map((p) => ({ ...p.service_subcategories, amount: Number(p.amount) })).filter((i) => !i.is_other);
assert(issues.length >= 2, `plumbing has problems with a fixed price (${issues.map((i) => i.name).join(", ")})`);
const [tap, next] = issues;
const api = Object.fromEntries(await Promise.all(people.map(async (n) => [n, await userClient(mail(n), pw)])));
const society = must(await api.owner.rpc("save_society", { p_id: null, p_name: `Quick View ${run}`, p_area: "E2E", p_city: "Pune", p_pincode: pincode, p_address: null, p_active: true }));
must(await api.owner.rpc("set_society_admin", { p_society_id: society, p_email: mail("sadmin"), p_active: true }));
const { id: proId } = await proApplies(api.pro, ids.pro, { name: "Kiran Quick", phone: `+9197${String(Date.now()).slice(-8)}`, skills: [cat.id], pincode });
await societyApproves(api.sadmin, must(await api.pro.rpc("apply_to_society", { p_society_id: society })));
must(await api.pro.rpc("set_my_availability", { p_availability: "available" }));
const [address, address2] = await Promise.all(["cust", "second"].map(async (n) => must(await api[n].rpc("save_address", addressArgs(pincode)))));
const row = async (id) => must(await admin.from("bookings").select("status, pro_id, auto_approved, visit_payment_status, reference").eq("id", id).single());
const off = { auto_approve: false, auto_approve_max: 500, auto_approve_known_only: true, auto_approve_issues: [] };

const browser = await launch(chromium);
try {
  const errors = [];
  const open = async (n, width) => {
    const p = await (await browser.newContext({ baseURL: APP, viewport: { width, height: 860 } })).newPage();
    p.setDefaultTimeout(10_000);
    p.on("pageerror", (e) => errors.push(e.message));
    await login(p, mail(n), pw);
    await p.waitForURL((u) => !u.pathname.startsWith("/login"));
    return p;
  };
  const [owner, cust] = await Promise.all([open("owner", 1280), open("cust", 390)]);

  // --- Switched on by the admin -------------------------------------------------
  await owner.goto("/admin/settings");
  const form = owner.locator("#auto-approve");
  assert(!(await form.getByRole("switch", { name: "Automatic approval" }).isChecked()), "it is off to begin with");
  await form.getByRole("switch", { name: "Automatic approval" }).click();
  await form.getByRole("button", { name: "Save automatic approval" }).click();
  await form.getByText("Choose at least one problem").waitFor();
  assert(!must(await admin.from("app_settings").select("auto_approve").single()).auto_approve, "and can't be on for nothing");
  for (const i of [tap, next]) await form.getByRole("group").locator("div", { has: owner.getByText(cat.name, { exact: true }) }).last().getByLabel(i.name).check();
  await form.getByLabel("Highest price").fill(String(next.amount));
  await form.getByRole("switch", { name: "Only customers we know" }).click();
  await form.getByText("2 problems within your limit").waitFor();
  if (shots) await form.screenshot({ path: `${shots}/auto-settings.png` });
  await form.getByRole("button", { name: "Save automatic approval" }).click();
  await owner.getByText("Automatic approval is on.").waitFor();
  const saved = must(await admin.from("app_settings").select("*").single());
  assert(saved.auto_approve && !saved.auto_approve_known_only && Number(saved.auto_approve_max) === next.amount && saved.auto_approve_issues.length === 2, "the admin turns it on for two problems");
  assert((await api.cust.from("app_settings").update(off).eq("id", true).select("id")).data?.length === 0, "a customer can't change it");

  // --- Booked on the site ---------------------------------------------------------
  const fill = async (p, text) => {
    await p.evaluate(() => sessionStorage.clear()); // start afresh, not from the last draft
    await p.goto("/app/book");
    await p.getByRole("button", { name: cat.name }).first().click();
    await p.locator('[aria-label="Problem"] button', { hasText: tap.name }).first().click();
    await p.fill("#desc", text);
    await p.getByTestId("photo-input").setInputFiles(photoFile("tap.png"));
    await p.getByText("One more from further back").waitFor();
    await p.getByRole("button", { name: /^continue/i }).click();
    await p.getByRole("button", { name: /^continue/i }).click();
    const standard = p.getByRole("radio", { name: /Standard/ });
    if (await standard.count()) await standard.click();
    await p.locator('[aria-label="Time"] button').first().click();
    await p.getByRole("button", { name: /^continue/i }).click();
    await p.getByRole("heading", { name: "Check and send" }).waitFor();
  };
  await fill(cust, "The tap gives me an electric shock when I touch it");
  await cust.getByText("Our team approves or rejects your request").waitFor();
  await cust.waitForTimeout(800);
  assert(!(await cust.getByText("Approved straight away").count()), "anything dangerous still goes to our team");
  await fill(cust, "The kitchen tap drips all night long");
  await cust.getByText("Approved straight away if a Pro is free").waitFor();
  assert(await cust.getByText("To cancel after that, you ask us").count() === 1, "the customer knows what it means before sending");
  assert(await cust.getByText("You can cancel free until we approve").count() === 0, "and isn't promised a free cancellation");
  if (shots) await cust.screenshot({ path: `${shots}/auto-review.png`, fullPage: true });
  await cust.getByRole("button", { name: "Send request" }).click();
  await cust.waitForURL(/\/app\/jobs\/[0-9a-f-]{36}/);
  const job = cust.url().match(/jobs\/([0-9a-f-]{36})/)[1];
  const b = await row(job);
  assert(b.status === "assigned" && b.pro_id === proId && b.auto_approved && b.visit_payment_status === "due", "the Pro has the job, and the visit charge is due");
  await cust.getByText("to confirm your visit").first().waitFor();
  assert(await cust.getByText("Approved automatically").count() === 1, "the customer's timeline says so");
  if (shots) await cust.screenshot({ path: `${shots}/auto-job.png`, fullPage: true });
  assert((await api.pro.rpc("transition_booking", { p_booking_id: job, p_to: "on_the_way", p_note: null })).error, "the Pro can't set off before it is paid");
  const told = must(await admin.from("notifications").select("user_id, title").eq("entity_id", job).eq("event", "booking.assigned"));
  assert(told.length === 2 && told.some((n) => n.user_id === ids.cust && /Pay ₹/.test(n.title)) && told.some((n) => n.user_id === ids.pro), "the customer is told to pay, and the Pro about the job");
  await owner.goto(`/admin/jobs/${job}`);
  await owner.getByText(/Approved automatically/).first().waitFor();

  // --- One unpaid visit at a time, and one Pro can't be in two places ----------------
  const [s1] = await freeSlots(api.second, cat.id, address2);
  const more = must(await tryBook(api.cust, { address, category: cat.id, sub: next.id, text: "The bathroom needs a look too", ...s1, fee: 50 }));
  assert(!more.approved && (await row(more.id)).status === "open", "a second one waits while the first is unpaid");
  await createUser(mail("third"), pw, "T third");
  const api3 = await userClient(mail("third"), pw);
  const address3 = must(await api3.rpc("save_address", addressArgs(pincode)));
  const s2 = (await freeSlots(api.second, cat.id, address2)).at(-1);
  const both = await Promise.all([tryBook(api.second, { address: address2, category: cat.id, sub: tap.id, text: "The tap drips all night", ...s2, fee: 50 }), tryBook(api3, { address: address3, category: cat.id, sub: tap.id, text: "The tap drips all day", ...s2, fee: 50 })]);
  const given = both.filter((r) => r.data?.approved);
  assert(given.length === 1, `two customers, one Pro, the same time: one gets the visit (${both.map((r) => r.error?.message ?? (r.data.approved ? "approved" : "waiting")).join(", ")})`);

  // --- Off again -----------------------------------------------------------------------
  await owner.goto("/admin/settings");
  await form.getByRole("switch", { name: "Automatic approval" }).click();
  await form.getByRole("button", { name: "Save automatic approval" }).click();
  await owner.getByText("Automatic approval is off.").waitFor();
  assert(must(await api.second.rpc("may_auto_approve", { p_issue: next.id, p_text: "The tap drips all night" })) === false, "switched off, everything waits for our team again");
  assert((await admin.from("audit_logs").select("id", { count: "exact", head: true }).eq("action", "booking.auto_approved").eq("entity_id", job)).count === 1, "the activity log has it");
  assert(!errors.length, `no page errors ${errors.join("; ")}`);
  console.log("Automatic approval e2e: ok");
} finally {
  await admin.from("app_settings").update(off).eq("id", true);
  await browser.close();
}
