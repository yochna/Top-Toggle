/**
 * The other ways a booking can go: urgent ₹150 paid online, rejection,
 * cancelling before and after approval, refunds, low ratings, one slot and two
 * customers, plus history filters, profile photo, feedback and the admin's day
 * filters. Local Supabase only.
 */
import { createRequire } from "node:module";
import { APP, admin, assert, resetRateLimits, until, launch } from "./lib.mjs";
import { createUser, login, userClient } from "./lib-seed.mjs";
import { FAKE, addressArgs, arrive, book, fake, finish, freeSlots, giveTo, hmac, makeStaff, must, payVisit, photoFile, proApplies, requireLocal, societyApproves, standInCheckout, statusIs, tryBook, upiNumber } from "./lib-flow.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");

requireLocal();
const run = `b${Date.now().toString(36)}`, pw = `E2e-pass-${run}`, pincode = `6${String(Date.now()).slice(-5)}`, shots = process.env.E2E_SHOTS;
const mail = (n) => `${n}-${run}@tt.test`;
await resetRateLimits();
const people = ["owner", "cust", "second", "pro", "sadmin"];
const ids = Object.fromEntries(await Promise.all(people.map(async (n) => [n, await createUser(mail(n), pw, `T ${n}`)])));
await makeStaff(ids.owner, "super_admin");
must(await admin.from("service_areas").insert({ pincode, area_name: `E2E ${run}`, city: "Pune" }));
must(await admin.from("app_settings").update({ business_upi_id: "tapandtoggle@okbank" }).eq("id", true));
const cat = must(await admin.from("service_categories").select("id").eq("slug", "plumber").single()).id;
const subs = must(await admin.from("service_subcategories").select("id").eq("category_id", cat).eq("is_active", true).eq("is_other", false).limit(4)).map((x) => x.id);
const api = Object.fromEntries(await Promise.all(people.map(async (n) => [n, await userClient(mail(n), pw)])));
const society = must(await api.owner.rpc("save_society", { p_id: null, p_name: `Lake View ${run}`, p_area: "E2E", p_city: "Pune", p_pincode: pincode, p_address: null, p_active: true }));
must(await api.owner.rpc("set_society_admin", { p_society_id: society, p_email: mail("sadmin"), p_active: true }));
const { id: proId } = await proApplies(api.pro, ids.pro, { name: "Kiran Rao", phone: `+9197${String(Date.now()).slice(-8)}`, skills: [cat], pincode });
await societyApproves(api.sadmin, must(await api.pro.rpc("apply_to_society", { p_society_id: society })));
must(await api.pro.rpc("set_my_availability", { p_availability: "available" }));
const [address, address2] = await Promise.all(["cust", "second"].map(async (n) => must(await api[n].rpc("save_address", addressArgs(pincode)))));
const row = async (id) => must(await admin.from("bookings").select("status, visit_fee, visit_payment_status, reference").eq("id", id).single());
const assign = (id) => giveTo(api.owner, id, proId);

const browser = await launch(chromium);
const errors = [];
const open = async (n, viewport = { width: 390, height: 844 }) => {
  const p = await (await browser.newContext({ baseURL: APP, viewport })).newPage();
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(e.message));
  if (n) { await login(p, mail(n), pw); await p.waitForURL((u) => !u.pathname.startsWith("/login")); }
  return p;
};
let k = 0;
const snap = async (p, name) => { if (shots) await p.screenshot({ path: `${shots}/b${String(++k).padStart(2, "0")}-${name}.png`, fullPage: true }); };
try {
  const [cust, owner, visitor] = await Promise.all([open("cust"), open("owner", { width: 1280, height: 900 }), open(null)]);

  // --- What the database refuses, whatever the page says ---------------------
  const slots = await freeSlots(api.cust, cat, address);
  const base = { address, category: cat, sub: subs[0], text: "Kitchen tap drips all night", ...slots[0], fee: 50 };
  const says = async (o, re, what) => { const r = await tryBook(api.cust, { ...base, ...o }); assert(r.error && re.test(r.error.message), `${what}${r.error && !re.test(r.error.message) ? ` (${r.error.message})` : ""}`); };
  await says({ photos: [] }, /photo/i, "no photo, no booking");
  await says({ text: "tap" }, /describe|description|tell us|more/i, "no real description, no booking");
  await says({ fee: 1 }, /charge/i, "a made-up visit charge is refused");
  await says({ day: new Date(Date.now() - 864e5).toISOString().slice(0, 10) }, /time|date|past/i, "a past day is refused");

  // --- Two customers, one Pro, the same time -----------------------------------
  const pair = await Promise.all([tryBook(api.cust, base), tryBook(api.second, { ...base, address: address2 })]);
  assert(pair.filter((r) => !r.error).length === 1, "two customers send the same last slot at once: one gets it");
  const first = pair.findIndex((r) => !r.error), won = first === 0 ? "cust" : "second";
  assert(pair[1 - first].error.code === "P0001", "the other is told in plain words");
  must(await api[won].rpc("transition_booking", { p_booking_id: pair[first].data.id, p_to: "cancelled", p_note: "Making room" }));

  // --- Rejected by our team ------------------------------------------------------
  const no = await book(api.cust, { ...base, ...slots[1] });
  await owner.goto(`/admin/jobs/${no}`);
  await owner.getByRole("button", { name: "Reject request" }).click();
  await owner.getByRole("dialog").getByRole("textbox").fill("We don't repair this kind of tap yet");
  await owner.getByRole("dialog").getByRole("button", { name: "Reject request" }).click();
  await statusIs(no, "cancelled");
  await cust.goto(`/app/jobs/${no}`);
  await cust.getByText("We couldn't accept this request").waitFor();
  assert(await cust.getByText("We don't repair this kind of tap yet").first().isVisible(), "a rejected request says why");
  await snap(cust, "rejected");

  // --- Cancelling after approval is a request ---------------------------------
  const late = await book(api.cust, { ...base, sub: subs[1], ...slots[2] });
  await assign(late);
  await payVisit(api.cust, api.owner, late);
  await cust.goto(`/app/jobs/${late}`);
  assert(!(await cust.getByRole("button", { name: "Cancel booking" }).count()), "once approved there is no cancel button");
  await cust.getByRole("button", { name: "Ask us to cancel" }).click();
  await cust.fill("#cancel-reason", "I have to travel that day");
  await cust.getByRole("button", { name: "Send request" }).click();
  await cust.getByText("We're looking at your cancellation request").waitFor();
  await snap(cust, "cancel-request");
  assert((await row(late)).status === "assigned", "asking doesn't cancel it");
  await owner.goto("/admin/jobs?show=cancel-requests&day=all");
  await owner.getByText((await row(late)).reference).first().waitFor();
  await owner.goto(`/admin/jobs/${late}`);
  await owner.getByLabel("Reply to the customer").fill("Cancelled, and your ₹50 is coming back");
  await snap(owner, "admin-cancel-request");
  await owner.getByRole("button", { name: "Cancel the booking" }).click();
  assert(await statusIs(late, "cancelled") && (await row(late)).visit_payment_status === "refund_due", "our team cancels it and owes the customer a refund");
  must(await api.owner.rpc("record_refund", { p_booking_id: late, p_amount: 50, p_reason: "Cancelled by request", p_reference: upiNumber() }));
  assert((await row(late)).visit_payment_status === "refunded", "the refund is recorded");
  await cust.reload();
  await cust.getByText("Your ₹50 visit charge has been refunded.").first().waitFor();
  assert(true, "and the customer sees it");
  await snap(cust, "refunded");

  // --- Urgent: ₹150 instead of ₹50 ----------------------------------------------
  await cust.goto("/app/book");
  await cust.getByRole("button", { name: "Plumber" }).click();
  await cust.locator('[aria-label="Problem"] button').nth(2).click();
  await cust.fill("#desc", "Water is spraying from the pipe under the sink");
  await cust.getByTestId("photo-input").setInputFiles(photoFile("leak.png"));
  const next = cust.getByRole("button", { name: /^continue/i });
  await until(() => next.isEnabled());
  await next.click();
  await cust.getByText("Secret Heights").first().waitFor();
  await next.click();
  await cust.getByRole("radio", { name: /Urgent visit/ }).click();
  assert(await cust.getByText(/The urgent charge is ₹150. It replaces the ₹50/).isVisible(), "the urgent charge is explained before anything is sent");
  await snap(cust, "urgent-when");
  await next.click();
  assert(/₹150/.test(await cust.locator("main").innerText()) && !/₹100|Pro gets|commission/i.test(await cust.locator("main").innerText()), "₹150 on the last step, without the split");
  await cust.getByRole("button", { name: "Send urgent request" }).click();
  await cust.waitForURL(/\/app\/jobs\/[0-9a-f-]{36}/);
  const hot = new URL(cust.url()).pathname.split("/").pop();
  assert(Number((await row(hot)).visit_fee) === 150, "the booking holds ₹150, not ₹50 and not ₹200");
  await assign(hot);
  await cust.reload();
  await snap(cust, "urgent-pay");
  if (FAKE) {
    await standInCheckout(cust, run);
    await cust.getByRole("button", { name: /Pay ₹150.* online/ }).click();
    assert(await until(async () => (await row(hot)).visit_payment_status === "paid"), "₹150 paid online counts only after our server checked it");
    const orders = Object.values(fake().orders).filter((o) => o.id === fake().payments[`pay_${run}000001`].order_id);
    assert(orders.length === 1 && orders[0].amount === 15000, "the amount comes from our server");
  } else await payVisit(api.cust, api.owner, hot);
  await arrive(api.pro, api.cust, hot);
  const split = must(await admin.from("visit_fees").select("platform_paise, pro_paise").eq("booking_id", hot).single());
  assert(split.platform_paise === 10000 && split.pro_paise === 5000, "our books split it ₹100 and ₹50");
  const wa = `9197${String(Date.now()).slice(-8)}`;
  must(await admin.from("whatsapp_contacts").insert({ wa_id: wa, user_id: ids.cust, linked_at: new Date().toISOString() }));
  await finish(api.pro, api.cust, hot);

  // --- WhatsApp thank-you: once, by approved template, with its real status -------
  const thanks = async () => (await admin.from("service_messages").select("status, provider_message_id").eq("booking_id", hot).maybeSingle()).data;
  if (FAKE && process.env.WHATSAPP_TEMPLATE_SERVICE_THANKS) {
    const cron = () => fetch(`${APP}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    await Promise.all([cron(), cron()]);
    assert(await until(async () => (await thanks())?.status === "sent"), "the thank-you goes out after the visit is complete");
    await cron();
    const sent = fake().sent.filter((m) => m.to === wa);
    assert(sent.length === 1 && sent[0].body === `template:${process.env.WHATSAPP_TEMPLATE_SERVICE_THANKS}`, "once, as the approved template");
    const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { metadata: { phone_number_id: process.env.WHATSAPP_PHONE_NUMBER_ID }, statuses: [{ id: sent[0].id, status: "delivered", recipient_id: wa }] } }] }] });
    await fetch(`${APP}/api/webhooks/whatsapp`, { method: "POST", headers: { "x-hub-signature-256": `sha256=${hmac(raw, process.env.WHATSAPP_APP_SECRET)}` }, body: raw });
    assert(await until(async () => (await thanks())?.status === "delivered"), "called delivered only when WhatsApp says so");
  } else console.log("  - WhatsApp thank-you skipped (template name not set)");

  // --- Low rating reaches our team ------------------------------------------------
  await cust.goto(`/app/jobs/${hot}`);
  await cust.getByRole("radio", { name: "2 stars" }).click();
  await cust.fill("#review-comment", `The pipe still leaks at night ${run}`);
  await cust.getByRole("button", { name: "Submit rating" }).click();
  await until(async () => (await admin.from("reviews").select("rating").eq("booking_id", hot).maybeSingle()).data);
  await owner.goto("/admin/feedback?view=ratings");
  await owner.locator("main").getByText(`The pipe still leaks at night ${run}`).waitFor();
  assert(true, "a low rating shows up for our team with its reason");
  await snap(owner, "admin-low-ratings");

  // --- History ------------------------------------------------------------------
  for (const [show, yes, hidden] of [["completed", hot, late], ["cancelled", late, hot]]) {
    await cust.goto(`/app/jobs?show=${show}`);
    assert(await cust.locator(`a[href="/app/jobs/${yes}"]`).count() && !(await cust.locator(`a[href="/app/jobs/${hidden}"]`).count()), `bookings: the ${show} list has only those`);
    await snap(cust, `history-${show}`);
  }
  await cust.goto("/app/jobs");
  await snap(cust, "history-all");
  assert(!JSON.stringify((await api.second.rpc("my_bookings", { p_filter: "all" })).data).includes((await row(hot)).reference), "somebody else's list never has them");

  // --- Profile photo ---------------------------------------------------------------
  await cust.goto("/app/account");
  await cust.locator("#photo-file").setInputFiles(photoFile("me.png"));
  await cust.getByAltText("Your profile photo").waitFor();
  await snap(cust, "account");
  const pic = must(await admin.from("profiles").select("avatar_path").eq("id", ids.cust).single()).avatar_path;
  assert(pic.startsWith(`${ids.cust}/`) && (await api.second.storage.from("avatars").createSignedUrl(pic, 60)).error, "the photo is private to them and our team");
  await cust.getByRole("button", { name: "Remove" }).click();
  await cust.getByAltText("Your profile photo").waitFor({ state: "detached" });
  assert(!must(await admin.from("profiles").select("avatar_path").eq("id", ids.cust).single()).avatar_path, "and can be removed");

  // --- Feedback from a visitor and a support request -----------------------------
  await visitor.goto("/");
  await visitor.locator("#feedback").scrollIntoViewIfNeeded();
  await visitor.getByRole("button", { name: "Send feedback" }).click();
  await visitor.getByText("Tell us a little more").first().waitFor();
  await visitor.fill("#feedback-message", `The page is easy to read ${run}`);
  await visitor.getByLabel("Screenshot", { exact: true }).setInputFiles(photoFile("screen.png"));
  await visitor.getByRole("button", { name: "Send feedback" }).click();
  await visitor.getByText("Our team will review your concern and aim to resolve it within 48–72 hours.").waitFor();
  const fb = must(await admin.from("site_feedback").select("id, reference, screenshot_path").like("message", `%${run}`).single());
  assert(await visitor.getByText(fb.reference).count() && fb.screenshot_path, "a visitor sends feedback with a screenshot and gets a reference");
  assert(!(await api.cust.from("site_feedback").select("id")).data?.length, "customers can't read other people's feedback");
  await cust.goto("/app/support");
  await cust.fill("#feedback-message", `I need my receipt again ${run}`);
  await cust.getByRole("button", { name: "Send request" }).click();
  await cust.getByText("Your message is with us").waitFor();
  await snap(cust, "support");
  const ask = must(await admin.from("site_feedback").select("id").eq("user_id", ids.cust).single()).id;
  // Oldest first, 25 to a page: earlier runs may have filled the first one.
  const waiting = must(await admin.from("site_feedback").select("id").neq("status", "resolved").order("created_at")).findIndex((f) => f.id === ask);
  await owner.goto(`/admin/feedback?page=${Math.floor(waiting / 25) + 1}`);
  await owner.selectOption(`#fs-${ask}`, "resolved");
  await owner.fill(`#fr-${ask}`, "Your receipt is under Bill and receipts");
  await snap(owner, "admin-feedback");
  await owner.locator("li", { has: owner.locator(`#fs-${ask}`) }).getByRole("button", { name: "Save" }).last().click();
  assert(await until(async () => (await admin.from("notifications").select("id").eq("user_id", ids.cust).like("event", "feedback%")).data?.length), "resolving it tells the customer");

  // --- The admin's day -----------------------------------------------------------
  const ref = (await row(hot)).reference;
  const listed = async (q) => { await owner.goto(`/admin/jobs?${q}`); await owner.getByRole("status").filter({ hasText: /^\d+ jobs?$/ }).waitFor(); return (await owner.locator("main").innerText()).includes(ref); };
  await owner.goto("/admin/jobs"); await snap(owner, "admin-jobs");
  assert(await listed(`q=${pincode}`), "today is what the admin sees first");
  assert(!(await listed(`day=yesterday&q=${pincode}`)), "yesterday doesn't include it");
  assert(await listed(`day=today&society=&category=${cat}&pro=${proId}&show=completed`) && !(await listed(`day=today&pro=${proId}&show=pending`)), "service, Pro and status filters work together");
  const past = new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10);
  assert(!(await listed(`from=${past}&to=${past}&q=${pincode}`)) && await listed(`from=${past}&to=2099-01-01&q=${pincode}`), "and so does a range of dates");
  for (const p of ["capacity", "insights", "reports", "complaints", "pros"]) { await owner.goto(`/admin/${p}`); await snap(owner, `admin-${p}`); assert(!(await owner.getByText(/something went wrong/i).count()), `/admin/${p} opens`); }

  assert(!errors.length, `no page errors ${errors.join(" | ")}`);
  console.log("Bookings e2e: ok");
} catch (e) {
  for (const c of browser.contexts()) for (const p of c.pages()) await snap(p, "FAIL").catch(() => {});
  throw e;
} finally {
  await browser.close();
}
