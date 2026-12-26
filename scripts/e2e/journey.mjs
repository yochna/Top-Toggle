/**
 * What real people do that a straight run doesn't: Back, Forward, reload, double
 * taps, a lost connection, an old tab. Then every alert of one whole visit: the
 * right people, once each. Local Supabase only.
 */
import { createRequire } from "node:module";
import { APP, admin, launch, resetRateLimits, until } from "./lib.mjs";
import { createUser, login, userClient } from "./lib-seed.mjs";
import { addressArgs, afterPhoto, book, freeSlots, giveTo, makeStaff, must, photoFile, proApplies, requireLocal, societyApproves, tryBook, upiNumber } from "./lib-flow.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");

requireLocal();
const run = `j${Date.now().toString(36)}`, pw = `E2e-pass-${run}`;
/** One no earlier run used, so only this run's Pros serve it. */
const pincode = await until(async () => {
  const p = `4${String(Math.floor(Math.random() * 1e5)).padStart(5, "0")}`;
  return must(await admin.from("service_areas").select("pincode").eq("pincode", p)).length ? null : p;
});
const mail = (n) => `${n}-${run}@tt.test`;
// Every check runs, so one failure doesn't hide the next.
const failed = [];
const check = (ok, what) => { console.log(`  ${ok ? "✓" : "✗"} ${what}`); if (!ok) failed.push(what); };
await resetRateLimits();
const people = ["owner", "cust", "other", "pro", "pro2", "sadmin"];
const ids = Object.fromEntries(await Promise.all(people.map(async (n) => [n, await createUser(mail(n), pw, `T ${n}`)])));
await makeStaff(ids.owner, "super_admin");
must(await admin.from("service_areas").insert({ pincode, area_name: `E2E ${run}`, city: "Pune" }));
must(await admin.from("app_settings").update({ business_upi_id: "tapandtoggle@okbank" }).eq("id", true));
const cat = must(await admin.from("service_categories").select("id").eq("slug", "plumber").single()).id;
const subs = must(await admin.from("service_subcategories").select("id").eq("category_id", cat).eq("is_active", true).eq("is_other", false).limit(8)).map((x) => x.id);
const sub = subs[0];
const api = Object.fromEntries(await Promise.all(people.map(async (n) => [n, await userClient(mail(n), pw)])));
const society = must(await api.owner.rpc("save_society", { p_id: null, p_name: `Journey ${run}`, p_area: "E2E", p_city: "Pune", p_pincode: pincode, p_address: null, p_active: true }));
must(await api.owner.rpc("set_society_admin", { p_society_id: society, p_email: mail("sadmin"), p_active: true }));
const pros = {};
for (const [i, n] of ["pro", "pro2"].entries()) {
  pros[n] = (await proApplies(api[n], ids[n], { name: `Journey ${i ? "Two" : "One"}`, phone: `+91${8 + i}2${String(Date.now()).slice(-8)}`, skills: [cat], pincode })).id;
  await societyApproves(api.sadmin, must(await api[n].rpc("apply_to_society", { p_society_id: society })));
  must(await api[n].rpc("set_my_availability", { p_availability: "available" }));
}
const [address, address2] = await Promise.all(["cust", "other"].map(async (n) => must(await api[n].rpc("save_address", addressArgs(pincode)))));
const slots = await freeSlots(api.cust, cat, address);
const mine = async () => must(await admin.from("bookings").select("id, description, status, visit_payment_status").eq("customer_id", ids.cust));

const browser = await launch(chromium);
const errors = [];
const open = async (n, size = { width: 390, height: 844 }) => {
  const p = await (await browser.newContext({ baseURL: APP, viewport: size })).newPage();
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(`${n}: ${e.message}`));
  if (n) { await login(p, mail(n), pw); await p.waitForURL((u) => !u.pathname.startsWith("/login")); }
  return p;
};
const stepNow = async (p) => Number((await p.getByText(/^Step \d of 5$/).textContent({ timeout: 1000 }).catch(() => "0"))?.match(/\d/)?.[0] ?? 0);
/** Is it on this step, or does it get there within a moment? */
const onStep = async (p, n) => !!(await until(async () => await stepNow(p) === n, { timeout: 4000 }));
const next = (p) => p.getByRole("button", { name: "Continue" }).click();
const sent = { timeout: 15000 };
/** Fills the form as far as "Check and send". */
async function fill(p, text, day = 0) {
  await p.goto(`/app/book?service=${cat}&issue=${subs[1 + day]}`);
  await p.fill("#desc", text);
  await p.getByTestId("photo-input").setInputFiles(photoFile("tap.png"));
  await p.locator('button:has-text("Continue"):not([disabled])').waitFor();
  await next(p); await next(p);
  await p.getByRole("radio", { name: /Standard visit/ }).click();
  await p.locator('[role="option"]:not([disabled])').nth(3 + day).click();
  await p.getByRole("radiogroup", { name: "Time" }).getByRole("radio").first().click();
  await next(p);
  await p.getByRole("button", { name: "Send request" }).waitFor();
}
const send = (p) => p.getByRole("button", { name: "Send request" });
const onJob = (p) => p.waitForURL(/\/app\/jobs\/[0-9a-f-]{36}/, sent).then(() => true, () => false);

/** First visit, second visit, and the button. Then the phone menu and the desktop header. */
async function visitor() {
  const ctx = await browser.newContext({ baseURL: APP, viewport: { width: 390, height: 844 }, firstVisit: true });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(`visitor: ${e.message}`));
  const tour = p.getByRole("dialog").filter({ hasText: "Step 1 of 4" });
  await p.goto("/");
  check(await tour.waitFor().then(() => true, () => false), "a first visit opens the App Tour");
  if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/tour.png` });
  for (let i = 0; i < 3; i++) await p.keyboard.press("Tab");
  check(await p.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), "the keyboard stays inside it");
  for (let i = 2; i <= 4; i++) { await p.getByRole("button", { name: "Next" }).click(); await p.getByText(`Step ${i} of 4`).waitFor(); }
  check(await p.getByRole("dialog").getByRole("link", { name: "Book a repair" }).isVisible(), "its last step leads to booking");
  await p.keyboard.press("Escape");
  await p.getByRole("dialog").waitFor({ state: "hidden" });
  await p.reload();
  await p.waitForTimeout(2200);
  check(!await p.getByRole("dialog").isVisible(), "the next visit doesn't open it");
  await p.getByRole("button", { name: "App Tour" }).click();
  check(await tour.waitFor().then(() => true, () => false), "the App Tour button plays it again from the start");
  await p.getByRole("button", { name: "Skip" }).click();
  for (const width of [390, 820, 1024, 1280, 1440]) {
    await p.setViewportSize({ width, height: 900 });
    await p.goto("/");
    if (width < 768) await p.getByRole("button", { name: "Open menu" }).click();
    const link = (width < 768 ? p.getByRole("dialog") : p.locator("header")).getByRole("link", { name: "Society Admin Login" });
    const fits = await link.isVisible() && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll("header a, header button")].every((e) => e.offsetHeight < 60));
    if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/head-${width}.png` });
    if (width === 1440) await link.click(); else { check(fits, `Society Admin Login is there and fits at ${width}px`); continue; }
    check(fits && await p.waitForURL(/\/login\?.*society/).then(() => true, () => false), "and on a computer it opens the society sign-in");
  }
  await ctx.close();
}

async function customer() {
  const p = await open("cust");
  // --- Back, Forward and reload while filling in the form -------------------------
  await fill(p, "Back button drip");
  await p.goBack();
  check(await onStep(p, 4), "the phone's Back button goes one step back, not out of the form");
  await p.goForward().catch(() => {});
  if (!await onStep(p, 5)) await fill(p, "Back button drip");
  await p.reload();
  check(await onStep(p, 5) && await p.getByText("Back button drip").isVisible() && await until(() => send(p).isEnabled(), { timeout: 5000 }), "a reload keeps everything, ready to send");
  await p.goto("/app"); await p.goBack();
  check(await onStep(p, 5) && await p.getByText("Back button drip").isVisible().catch(() => false), "leaving and coming Back keeps it too");
  // --- Sending -------------------------------------------------------------------
  await p.context().setOffline(true);
  await send(p).click({ timeout: 3000 }).catch(() => {});
  const told = await p.getByText(/Check your connection/).first().waitFor().then(() => true, () => false);
  check(await send(p).isVisible().catch(() => false), "no connection: the form stays, with everything in it");
  check(told, "and says it is the connection");
  await p.context().setOffline(false);
  if (!await send(p).isVisible().catch(() => false)) { await p.goto("/app/book"); await send(p).waitFor(); }
  // The request arrives, but the answer never does.
  let dropped = 0;
  await p.route("**/app/book*", async (r) => {
    if (r.request().method() !== "POST" || dropped || !(r.request().postData() ?? "").includes("idempotencyKey")) return r.fallback();
    dropped++; await r.fetch().catch(() => {}); await r.abort();
  });
  await send(p).click();
  await until(() => dropped, { timeout: 8000 });
  await p.waitForTimeout(1200);
  await p.unroute("**/app/book*");
  if (!await send(p).isVisible().catch(() => false)) { await p.goto("/app/book"); await send(p).waitFor(); }
  await until(() => send(p).isEnabled(), { timeout: 5000 });
  const shows = await send(p).isEnabled();
  if (shows) await send(p).click();
  const landed = await onJob(p);
  check(dropped === 1 && shows && landed && (await mine()).filter((b) => b.description.includes("Back button drip")).length === 1, "answer lost on the way: sending again gives the same booking, not a second one");
  const first = (await mine()).find((b) => b.description.includes("Back button drip"));
  await p.goBack().catch(() => {});
  await p.waitForTimeout(800);
  check(!await p.getByText("Back button drip").first().isVisible().catch(() => false) || !/\/app\/book/.test(p.url()), "Back after sending doesn't bring the sent form up again");
  // Opened from the rate card, then an alert arrives and the page refreshes itself.
  await fill(p, "Refreshed by an alert", 5);
  const keyNow = () => p.evaluate(() => JSON.parse(sessionStorage.getItem("tt-booking-draft-v2") ?? "{}").key);
  const key = await keyNow();
  await p.evaluate(() => window.dispatchEvent(new Event("tt-alerts-recheck")));
  await p.waitForTimeout(800);
  must(await admin.from("notifications").insert({ user_id: ids.cust, event: "test.mail", title: "News while booking", body: "x", link: "/app/jobs", entity: "bookings", entity_id: first.id, dedupe_key: `${run}-news` }));
  await p.evaluate(() => window.dispatchEvent(new Event("tt-alerts-recheck")));
  await p.getByText("News while booking").first().waitFor();
  await p.waitForTimeout(1500);
  check(!!key && await keyNow() === key, "a form opened from the rate card keeps its booking key when the page refreshes itself");
  await until(() => send(p).isEnabled(), { timeout: 5000 });
  await send(p).click({ timeout: 3000 }).catch(() => {});
  await onJob(p);
  check((await mine()).some((b) => b.description.includes("Refreshed by an alert")), "and is still accepted, with its photo");
  await fill(p, "Double tap leak", 1);
  await send(p).dblclick();
  await onJob(p);
  await p.waitForTimeout(500);
  check((await mine()).filter((b) => b.description.includes("Double tap leak")).length === 1, "a double tap on Send makes one booking");

  // --- Paying ----------------------------------------------------------------------
  await giveTo(api.owner, first.id, pros.pro);
  await p.goto(`/app/jobs/${first.id}`);
  await p.fill("#visit-ref", "12345");
  const pay = p.locator("form:has(#visit-ref) button[type=submit]");
  check(await pay.isDisabled(), "a short UPI number can't be sent");
  await p.fill("#visit-ref", upiNumber());
  await p.context().setOffline(true);
  await pay.click();
  await p.getByText(/Check your connection/).first().waitFor().catch(() => {});
  check(await p.locator("#visit-ref").isVisible().catch(() => false), "no connection while paying: the number typed is still there");
  await p.context().setOffline(false);
  if (!await p.locator("#visit-ref").isVisible().catch(() => false)) { await p.goto(`/app/jobs/${first.id}`); await p.fill("#visit-ref", upiNumber()); }
  await pay.dblclick();
  await until(async () => must(await admin.from("visit_payments").select("id").eq("booking_id", first.id)).length);
  await p.waitForTimeout(500);
  check(must(await admin.from("visit_payments").select("id").eq("booking_id", first.id)).length === 1, "a double tap sends one payment to check");

  // --- An old tab ----------------------------------------------------------------
  const v = must(await admin.from("visit_payments").select("id").eq("booking_id", first.id).single()).id;
  must(await api.owner.rpc("review_visit_payment", { p_id: v, p_received: true, p_note: null }));
  const w = await open("pro");
  await w.goto(`/pro/jobs/${first.id}`);
  const go = w.getByRole("button", { name: "Start travelling" }).first();
  await go.waitFor();
  must(await api.owner.rpc("transition_booking", { p_booking_id: first.id, p_to: "cancelled", p_note: "Customer called us" }));
  await go.click();
  const yes = w.getByRole("dialog").getByRole("button").first();
  if (await yes.isVisible().catch(() => false)) await yes.click();
  await w.waitForTimeout(1500);
  check((await mine()).find((b) => b.id === first.id).status === "cancelled", "a cancelled job can't be started from the Pro's old page");
  const said = await w.locator("body").innerText();
  check(!/something went wrong/i.test(said) && !said.includes("Secret Heights"), "the Pro sees a plain page, without the customer's address");
  await Promise.all([p.context().close(), w.context().close()]);
}

/** Title of each alert a person got about one booking. */
const got = async (who, id) => must(await admin.from("notifications").select("event, title, dedupe_key, read_at").eq("user_id", ids[who]).eq("entity_id", id).order("created_at"));
async function alerts() {
  const key = "cust", at = { address, category: cat, sub, text: "Alerts for one whole visit", ...slots[8], fee: 50 };
  const id = await book(api[key], at);
  const count = async (who, event) => (await got(who, id)).filter((x) => x.event === event).length;
  const seen = {};
  const only = async (what, event, want) => {
    const n = Object.fromEntries(await Promise.all(["cust", "pro", "pro2", "other", "sadmin"].map(async (w) => [w, await count(w, event)])));
    seen[what] = n;
    const bad = Object.keys(n).filter((w) => n[w] !== (want.includes(w) ? 1 : 0));
    check(!bad.length, `${what}: ${want.join(" and ")} once, nobody else${bad.length ? ` (${JSON.stringify(n)})` : ""}`);
  };
  await only("1 booking received", "booking.received", ["cust"]);
  await giveTo(api.owner, id, pros.pro);
  await only("2 approved and 3 Pro chosen", "booking.assigned", ["cust", "pro"]);
  // Payment: not found first, then confirmed.
  const pay = async (ok) => {
    must(await api.cust.rpc("submit_visit_payment", { p_booking_id: id, p_reference: upiNumber(), p_proof_path: null }));
    const v = must(await admin.from("visit_payments").select("id").eq("booking_id", id).eq("status", "submitted").single()).id;
    must(await api.owner.rpc("review_visit_payment", { p_id: v, p_received: ok, p_note: ok ? null : "Not in our account" }));
    return v;
  };
  await pay(false);
  await only("5 payment not found", "visit_payment.rejected", ["cust"]);
  check((await api.pro.rpc("transition_booking", { p_booking_id: id, p_to: "on_the_way" })).error?.code === "P0001", "a refused payment doesn't let the Pro set off");
  const v = await pay(true);
  await only("5 payment confirmed", "payment.recorded", ["cust"]);
  await only("5 the Pro may set off", "visit_payment.confirmed", ["pro"]);
  check(!!(await api.owner.rpc("review_visit_payment", { p_id: v, p_received: true, p_note: null })).error && must(await admin.from("payment_transactions").select("id, payments!inner(booking_id)").eq("payments.booking_id", id)).length === 1, "confirming twice records the money once");
  must(await api.pro.rpc("transition_booking", { p_booking_id: id, p_to: "on_the_way" }));
  must(await api.pro.rpc("transition_booking", { p_booking_id: id, p_to: "on_the_way" }));
  await only("4 on the way, even when tapped twice", "booking.on_the_way", ["cust"]);
  must(await api.pro.rpc("confirm_arrival_code", { p_booking_id: id, p_code: must(await api.cust.rpc("my_arrival_code", { p_booking_id: id })) }));
  await only("4 arrived", "booking.arrived", ["cust"]);
  must(await api.pro.rpc("transition_booking", { p_booking_id: id, p_to: "in_progress" }));
  return { id, only };
}
/** Nobody gets out of a stage, or into one, that isn't theirs. */
async function cancelling() {
  const make = async (i) => book(api.other, { address: address2, category: cat, sub, text: `Cancel at stage ${i}`, ...slots[12 + i * 4], fee: 50 });
  const cancel = (id) => api.other.rpc("transition_booking", { p_booking_id: id, p_to: "cancelled", p_note: "Changed my mind" });
  const pay = async (id) => {
    must(await api.other.rpc("submit_visit_payment", { p_booking_id: id, p_reference: upiNumber(), p_proof_path: null }));
    must(await api.owner.rpc("review_visit_payment", { p_id: must(await admin.from("visit_payments").select("id").eq("booking_id", id).eq("status", "submitted").single()).id, p_received: true, p_note: null }));
  };
  const a = await make(0);
  const taken = slots[12];
  const same = await tryBook(api.cust, { address, category: cat, sub: subs[3], text: "Same time, before cancel", ...taken, fee: 50 });
  check(!!same.data, `${same.error?.message ?? ""} two Pros, so the same time can be booked twice`);
  check(!!(await tryBook(api.cust, { address, category: cat, sub: subs[5] ?? subs[3], text: "Third at the same time", ...taken, fee: 50 })).error, "but not three times");
  check(!(await cancel(a)).error, "before approval: cancelled at once");
  check(!!(await tryBook(api.cust, { address, category: cat, sub: subs[4], text: "After the cancel", ...taken, fee: 50 })).data, "and the time is free again");
  const b = await make(1);
  await giveTo(api.owner, b, pros.pro2);
  const stages = [];
  const no = async (s) => stages.push([s, !!(await cancel(b)).error]);
  await no("approved"); await pay(b); await no("paid");
  // The other customer's payment can't be put on this booking, nor this one's money on theirs.
  check((await api.cust.rpc("submit_visit_payment", { p_booking_id: b, p_reference: upiNumber(), p_proof_path: null })).error?.code === "42501", "nobody can pay on someone else's booking");
  must(await api.pro2.rpc("transition_booking", { p_booking_id: b, p_to: "on_the_way" })); await no("on the way");
  must(await api.pro2.rpc("confirm_arrival_code", { p_booking_id: b, p_code: must(await api.other.rpc("my_arrival_code", { p_booking_id: b })) })); await no("arrived");
  must(await api.pro2.rpc("transition_booking", { p_booking_id: b, p_to: "in_progress" })); await no("working");
  await afterPhoto(api.pro2, b);
  must(await api.pro2.rpc("transition_booking", { p_booking_id: b, p_to: "work_completed" })); await no("work done");
  must(await api.pro2.rpc("confirm_completion", { p_booking_id: b, p_code: must(await api.other.rpc("my_completion_code", { p_booking_id: b })).code })); await no("completed");
  check(stages.length === 7 && stages.every((s) => s[1]), `after approval the customer can't cancel alone at any stage (${stages.filter((s) => !s[1]).map((s) => s[0]).join() || stages.map((s) => s[0]).join(", ")})`);
  must(await api.other.rpc("submit_review", { p_booking_id: b, p_rating: 5, p_comment: null }));
  // Our team cancels a paid visit: refund due, then refunded, then not again.
  const c = await make(2);
  await giveTo(api.owner, c, pros.pro2); await pay(c);
  must(await api.owner.rpc("transition_booking", { p_booking_id: c, p_to: "cancelled", p_note: "Pro is not well" }));
  check(must(await admin.from("bookings").select("visit_payment_status").eq("id", c).single()).visit_payment_status === "refund_due", "a paid visit our team cancels is owed back");
  const n = Object.fromEntries(await Promise.all(["other", "pro2", "cust", "pro"].map(async (w) => [w, (await got(w, c)).filter((x) => x.event === "booking.cancelled").length])));
  check(n.other === 1 && n.pro2 === 1 && !n.cust && !n.pro, "9 cancelled: the customer and their Pro once, nobody else");
}
async function finishAlerts({ id, only }) {
  const e = await api.pro.rpc("submit_estimate", { p_booking_id: id, p_description: "Washer is worn out", p_items: [{ kind: "material", description: "New washer", quantity: 1, unit_price: 120 }] });
  if (e.error) return void check(false, `estimate could not be sent (${e.error.message})`);
  await only("6 estimate sent", "estimate.submitted", ["cust"]);
  const eid = e.data;
  check(!!(await api.pro.rpc("decide_estimate", { p_estimate_id: eid, p_approve: true, p_note: null })).error, "the Pro can't approve their own estimate");
  must(await api.cust.rpc("decide_estimate", { p_estimate_id: eid, p_approve: true, p_note: null }));
  await only("6 estimate approved", "estimate.approved", ["pro"]);
  const st = must(await admin.from("bookings").select("status").eq("id", id).single()).status;
  if (st !== "in_progress") must(await api.pro.rpc("transition_booking", { p_booking_id: id, p_to: "in_progress" }));
  await afterPhoto(api.pro, id);
  must(await api.pro.rpc("transition_booking", { p_booking_id: id, p_to: "work_completed" }));
  await only("7 completion code", "completion.code", ["cust"]);
  must(await api.pro.rpc("confirm_completion", { p_booking_id: id, p_code: must(await api.cust.rpc("my_completion_code", { p_booking_id: id })).code }));
  const closed = (await got("cust", id)).filter((x) => x.event === "booking.closed").length;
  check(closed === 1, "7 completed: the customer once");
  must(await admin.from("bookings").update({ closed_at: new Date(Date.now() - 30 * 36e5).toISOString() }).eq("id", id));
  for (let i = 0; i < 2; i++) { const r = await admin.rpc("tt_sweep_jobs"); if (r.error) check(false, `timer: ${r.error.message}`); }
  await only("8 rating reminder, though the timer ran twice", "rating.reminder", ["cust"]);
  // Until this is rated, the next visit can't be paid for.
  must(await api.cust.rpc("submit_review", { p_booking_id: id, p_rating: 5, p_comment: null }));
  // Reading them.
  const p = await open("cust");
  const unread = async () => must(await admin.from("notifications").select("id").eq("user_id", ids.cust).is("read_at", null)).length;
  const before = await unread();
  await p.goto("/app/notifications");
  await p.getByRole("button", { name: /mark all/i }).click();
  check(before > 5 && await until(async () => await unread() === 0, { timeout: 8000 }), "all can be marked read, and the count goes to nothing");
  const others = must(await admin.from("notifications").select("id").eq("user_id", ids.pro).limit(1))[0].id;
  await api.cust.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", others);
  check(must(await admin.from("notifications").select("read_at").eq("id", others).single()).read_at === null, "nobody can mark another person's alert read");
  check(!!(await api.cust.from("notifications").insert({ user_id: ids.pro, event: "x", title: "Fake", body: "Fake", dedupe_key: run })).error, "or send one");
  await p.context().close();
}
try {
  const a = await alerts();
  for (const r of await Promise.allSettled([visitor(), finishAlerts(a).then(customer), cancelling()])) if (r.status === "rejected") check(false, `stopped: ${r.reason?.message ?? r.reason}`);
  check(!errors.length, `no page errors ${[...new Set(errors)].join("\n")}`);
  if (failed.length) throw new Error(`${failed.length} failed:\n${failed.join("\n")}`);
  console.log("Journey e2e: ok");
} finally {
  await browser.close();
}
