/**
 * The business rules agreed before launch, on screen: booking without having
 * rated, rating before paying, a job taken back after the Pro came and the
 * second Pro's share, a phone change during a job, a society that closes, a new
 * safety check, and the alert limits. Local Supabase only.
 */
import { createRequire } from "node:module";
import { APP, admin, assert, launch, resetRateLimits, until } from "./lib.mjs";
import { createUser, login, userClient } from "./lib-seed.mjs";
import { addressArgs, arrive, book, finish, freeSlots, makeStaff, must, payVisit, proApplies, requireLocal, societyApproves, statusIs } from "./lib-flow.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");

requireLocal();
const run = `r${Date.now().toString(36)}`, pw = `E2e-pass-${run}`, pincode = `6${String(Date.now()).slice(-5)}`, shots = process.env.E2E_SHOTS;
const mail = (n) => `${n}-${run}@tt.test`;
await resetRateLimits();
const people = ["owner", "cust", "pro", "pro2", "sadmin", "sadmin2"];
const ids = Object.fromEntries(await Promise.all(people.map(async (n) => [n, await createUser(mail(n), pw, `T ${n}`)])));
await makeStaff(ids.owner, "super_admin");
must(await admin.from("service_areas").insert({ pincode, area_name: `E2E ${run}`, city: "Pune" }));
const cat = must(await admin.from("service_categories").select("id").eq("slug", "electrician").single()).id;
const subs = must(await admin.from("service_subcategories").select("id").eq("category_id", cat).eq("is_active", true).eq("is_other", false)).map((s) => s.id);
const api = Object.fromEntries(await Promise.all(people.map(async (n) => [n, await userClient(mail(n), pw)])));
const society = async (name, who) => {
  const id = must(await api.owner.rpc("save_society", { p_id: null, p_name: `${name} ${run}`, p_area: "E2E", p_city: "Pune", p_pincode: pincode, p_address: null, p_active: true }));
  must(await api.owner.rpc("set_society_admin", { p_society_id: id, p_email: mail(who), p_active: true }));
  return id;
};
const [one, two] = [await society("Oak", "sadmin"), await society("Pine", "sadmin2")];
const phone = (n) => `+91${n}${String(Date.now()).slice(-8)}`;
const pro = await proApplies(api.pro, ids.pro, { name: "Ravi Joshi", phone: phone(91), skills: [cat], pincode });
const pro2 = await proApplies(api.pro2, ids.pro2, { name: "Sunil More", phone: phone(92), skills: [cat], pincode });
const m1 = must(await api.pro.rpc("apply_to_society", { p_society_id: one }));
await societyApproves(api.sadmin, m1);
await societyApproves(api.sadmin, must(await api.pro2.rpc("apply_to_society", { p_society_id: one })));
await societyApproves(api.sadmin2, must(await api.pro2.rpc("apply_to_society", { p_society_id: two })));
for (const w of ["pro", "pro2"]) must(await api[w].rpc("set_my_availability", { p_availability: "available" }));
const address = must(await api.cust.rpc("save_address", { ...addressArgs(pincode), p_society_id: one }));
const slots = await freeSlots(api.cust, cat, address);
const request = (k) => book(api.cust, { address, category: cat, sub: subs[k % subs.length], text: `Rule job number ${k}`, ...slots[k * 3], fee: 50, society: one });
const give = async (id, p) => must(await api.owner.rpc("assign_booking", { p_booking_id: id, p_pro_id: p.id, p_note: null }));
const row = async (id) => must(await admin.from("bookings").select("*").eq("id", id).single());

const browser = await launch(chromium);
const open = async (who, desktop) => {
  const page = await (await browser.newContext({ baseURL: APP, ...(desktop ? { viewport: { width: 1280, height: 900 } } : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }) })).newPage();
  await login(page, mail(who), pw);
  await page.waitForURL((u) => u.pathname !== "/login");
  return page;
};
const snap = (page, name) => shots ? page.screenshot({ path: `${shots}/rules-${name}.png`, fullPage: true }) : null;
try {
  const [cust, staff, tech] = [await open("cust"), await open("owner", true), await open("pro")];

  // --- Rating comes before paying, not before asking ---------------------------
  const first = await request(0);
  await give(first, pro); await payVisit(api.cust, api.owner, first); await arrive(api.pro, api.cust, first); await finish(api.pro, api.cust, first);
  assert(await statusIs(first, "closed"), "a visit is finished and not rated yet");
  await cust.goto(`${APP}/app/jobs/${first}`);
  await cust.getByRole("heading", { name: "How was your visit?" }).waitFor();
  assert(await cust.getByRole("link", { name: "Book again" }).isVisible(), "Book again is offered before rating");
  const next = await request(1);
  await cust.goto(`${APP}/app/jobs/${next}`);
  await cust.getByRole("heading", { name: "While you wait, rate your last visit" }).waitFor();
  assert(true, "a new request goes through, and the page asks for the rating meanwhile");
  await staff.goto(`${APP}/admin/jobs/${next}`);
  await staff.getByText("The customer still has to rate").waitFor();
  assert(true, "staff see what the booking waits for");
  await give(next, pro);
  await cust.reload();
  await cust.getByRole("heading", { name: "First, rate your last visit" }).waitFor();
  await snap(cust, "rate-first");
  assert(!(await cust.getByText("UPI transaction number").count()) && (await cust.locator("main").innerText()).includes("pay the visit charge right away"), "after approval the rating comes first, with the reason, and no payment form yet");
  await cust.getByRole("radio", { name: "2 stars" }).click();
  assert(await cust.getByRole("button", { name: "Submit rating" }).isDisabled(), "2 stars still needs a reason");
  await cust.getByLabel("What went wrong?").fill("Left before testing the switch");
  await cust.getByRole("button", { name: "Submit rating" }).click();
  await cust.getByRole("heading", { name: "First, rate your last visit" }).waitFor({ state: "detached" });
  await cust.getByText("₹50", { exact: true }).first().waitFor();
  assert(true, "rated on the same page, and now the visit charge can be paid");
  await payVisit(api.cust, api.owner, next);

  // --- A phone change in the middle of a job -------------------------------------
  await tech.goto(`${APP}/pro/profile`);
  const newPhone = phone(93);
  await tech.getByLabel("New number").fill(newPhone);
  await tech.getByLabel("Why now?").fill("My phone was stolen");
  await tech.getByRole("button", { name: "Ask our team to change it" }).click();
  await tech.getByText("Our team will call you to check it's really you").waitFor();
  await snap(tech, "phone-asked");
  assert((await admin.from("pros").select("phone").eq("id", pro.id).single()).data.phone !== newPhone, "asking doesn't change the number");
  await staff.goto(`${APP}/admin/pros/${pro.id}`);
  await staff.getByRole("button", { name: "Change the number" }).click();
  await staff.getByLabel("Reason").fill("Video call, face matches the photo ID");
  await snap(staff, "phone-decide");
  await staff.getByRole("dialog").getByRole("button", { name: "Change the number" }).click();
  assert(await until(async () => must(await admin.from("pros").select("phone").eq("id", pro.id).single()).phone === newPhone), "staff change it after checking");
  assert((await api.owner.rpc("assign_booking", { p_booking_id: await request(2), p_pro_id: pro.id, p_note: null })).error, "no new jobs until the society has called the new number");
  await arrive(api.pro, api.cust, next);
  assert((await row(next)).status === "arrived", "the visit that was already promised goes on");

  // --- Taken back after the Pro came ---------------------------------------------
  await staff.goto(`${APP}/admin/jobs/${next}`);
  await staff.getByRole("button", { name: "Take the job back" }).click();
  await staff.getByLabel("Reason").fill("Wrong tools for this work");
  await staff.getByRole("dialog").getByRole("button", { name: "Take the job back" }).click();
  assert(await statusIs(next, "open"), "staff take the job back after the Pro came");
  await give(next, pro2);
  assert((await row(next)).visit_payment_status === "paid", "the customer isn't asked to pay again");
  await arrive(api.pro2, api.cust, next);
  await staff.goto(`${APP}/admin/payouts`);
  await staff.getByRole("heading", { name: "Second Pro on one booking" }).waitFor();
  assert((await staff.locator("main").innerText()).includes("Wrong tools for this work"), "finance sees the second Pro's share with the reason");
  await snap(staff, "second-share");
  const share = staff.getByRole("listitem").filter({ hasText: "after Ravi Joshi" });
  assert(Number(must(await api.pro2.rpc("my_payouts")).owed) === 0, "nothing is owed before the decision");
  await share.getByRole("button", { name: /^Pay/ }).click();
  await share.waitFor({ state: "detached" });
  assert(Number(must(await api.pro2.rpc("my_payouts")).owed) === 30 && Number(must(await api.pro.rpc("my_payouts")).owed) === 60, "each Pro is owed one share for this visit");

  // --- A society that closes --------------------------------------------------------
  const moved = await request(3);
  must(await api.owner.rpc("save_society", { p_id: one, p_name: `Oak ${run}`, p_area: "E2E", p_city: "Pune", p_pincode: pincode, p_address: null, p_active: false }));
  assert((await row(moved)).society_id === one && (await row(moved)).status === "open", "closing a society leaves its booking alone");
  await staff.goto(`${APP}/admin/jobs/${moved}`);
  await staff.getByRole("heading", { name: `Oak ${run} has closed` }).waitFor();
  await snap(staff, "society-closed");
  assert((await api.owner.rpc("assign_booking", { p_booking_id: moved, p_pro_id: pro2.id, p_note: null })).error, "no Pro can be given it yet");
  await staff.getByRole("button", { name: "Allow another society's Pro" }).click();
  await staff.getByLabel("Reason").fill("Customer agreed by phone");
  await staff.getByRole("dialog").getByRole("button", { name: "Allow another society's Pro" }).click();
  await staff.getByText("which has closed. A Pro from another society was allowed").waitFor();
  await give(moved, pro2);
  assert((await row(moved)).original_society_id === one, "after the decision a Pro from an open society can be chosen, and the original society is kept");
  await cust.goto(`${APP}/app/notifications`);
  await cust.locator("main").getByText("a Pro from another society").first().waitFor();
  assert(true, "the customer is told");
  await cust.goto(`${APP}/app/jobs/${moved}`);
  await cust.getByRole("heading", { name: "Progress" }).waitFor();
  assert(!(await cust.locator("main").innerText()).includes("agreed by phone"), "the customer doesn't see our internal reason");

  // --- A new safety check, and the alert limits ---------------------------------------
  await staff.goto(`${APP}/admin/societies`);
  await staff.getByRole("button", { name: "Add a check" }).click();
  await staff.getByLabel("Name").fill(`Police ${run}`);
  await staff.getByRole("dialog").getByText("About safety or identity").click();
  await snap(staff, "new-check");
  await staff.getByRole("button", { name: "Save check" }).click();
  const item = await until(async () => must(await admin.from("verification_items").select("key, is_critical").eq("label", `Police ${run}`).maybeSingle()));
  assert(item?.is_critical, "a safety check is added on screen");
  await payVisit(api.cust, api.owner, moved);
  assert(/safety check/.test((await api.pro2.rpc("transition_booking", { p_booking_id: moved, p_to: "on_the_way" })).error?.message ?? "") && (await row(moved)).status === "assigned", "the promised visit waits for it, and isn't cancelled");
  must(await api.owner.rpc("save_verification_item", { p_key: item.key, p_label: `Police ${run}`, p_help: "", p_required: false, p_active: false, p_order: 990, p_critical: false }));
  await staff.goto(`${APP}/admin/settings`);
  const late = staff.getByLabel("Pro not there after (min)");
  const before = await late.inputValue();
  await late.fill("45");
  await snap(staff, "alert-limits");
  await staff.getByRole("button", { name: "Save settings" }).click();
  assert(await until(async () => must(await admin.from("app_settings").select("late_alert_minutes").single()).late_alert_minutes === 45), "alert limits are saved from Settings");
  must(await admin.from("app_settings").update({ late_alert_minutes: Number(before) }).eq("id", true));
  console.log("RULES E2E PASSED");
} finally {
  await browser.close();
}
