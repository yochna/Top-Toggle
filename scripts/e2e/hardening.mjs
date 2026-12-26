/**
 * Security and business rules through the real app and API: sign-in links,
 * roles, privacy, suspension, missed visits, complaints, disputes, email retry.
 * Local Supabase only. The provider parts run with FAKE_PROVIDERS_FILE set.
 */
import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { APP, admin, assert, latestLink, resetRateLimits, until, launch } from "./lib.mjs";
import { createUser, login, userClient } from "./lib-seed.mjs";
import { addressArgs, afterPhoto, arrive, book, freeSlots, payVisit, societyApproves, tryGive } from "./lib-flow.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");

if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(process.env.NEXT_PUBLIC_SUPABASE_URL || "")) {
  console.error("Refusing to run: NEXT_PUBLIC_SUPABASE_URL is not a local Supabase.");
  process.exit(1);
}
const FAKE = process.env.FAKE_PROVIDERS_FILE;
const shots = process.env.E2E_SHOTS;
const run = Date.now().toString(36), pw = `E2e-pass-${run}`, pincode = `5${String(Date.now()).slice(-5)}`;
const mail = (n) => `${n}-${run}@tt.test`;
const must = ({ data, error }) => { if (error) throw error; return data; };
// A mistyped function, table or column name is a broken test, not a refusal.
const refused = async (p, what) => { const { data, error } = await p; if (/^PGRST|^42(P01|703|883)/.test(error?.code ?? "")) throw error; assert(error || (Array.isArray(data) && !data.length), what); };
await resetRateLimits();

const people = ["owner", "ops", "support", "finance", "pro1", "pro2", "flakycust", "stranger", "sadmin"];
const ids = Object.fromEntries(await Promise.all(people.map(async (n) => [n, await createUser(mail(n), pw, `T ${n}`)])));
const roles = must(await admin.from("roles").select("id, key"));
for (const [who, key] of [["owner", "super_admin"], ["ops", "operations"], ["support", "support"], ["finance", "finance"]]) {
  must(await admin.from("staff_members").insert({ user_id: ids[who] }));
  must(await admin.from("staff_roles").insert({ user_id: ids[who], role_id: roles.find((r) => r.key === key).id }));
}
must(await admin.from("service_areas").insert({ pincode, area_name: `E2E ${run}`, city: "Pune" }));
const cat = must(await admin.from("service_categories").select("id").eq("slug", "electrician").single()).id;
const subs = must(await admin.from("service_subcategories").select("id").eq("category_id", cat).eq("is_active", true).eq("is_other", false).limit(3)).map((x) => x.id);
const api = Object.fromEntries(await Promise.all(people.map(async (n) => [n, await userClient(mail(n), pw)])));

const society = must(await api.owner.rpc("save_society", { p_id: null, p_name: `Hill View ${run}`, p_area: "E2E", p_city: "Pune", p_pincode: pincode, p_address: null, p_active: true }));
must(await api.owner.rpc("set_society_admin", { p_society_id: society, p_email: mail("sadmin"), p_active: true }));
for (const [i, n] of ["pro1", "pro2"].entries()) {
  const pid = must(await api[n].rpc("save_pro_profile", { p_full_name: `T ${n}`, p_phone: `+9198${run.length}${i}${String(Date.now()).slice(-6)}`.slice(0, 13), p_bio: null, p_experience_years: 2, p_skills: [cat], p_base_area: "E2E", p_base_pincode: pincode, p_base_lat: null, p_base_lng: null, p_radius_km: 10, p_service_pincodes: null, p_bank_upi_id: `${n}@upi` }));
  const path = `${ids[n]}/id.png`;
  must(await api[n].storage.from("pro-documents").upload(path, Buffer.from("89504e470d0a1a0a", "hex"), { contentType: "image/png" }));
  const doc = must(await api[n].rpc("add_pro_document", { p_kind: "id_proof", p_path: path }));
  must(await api[n].rpc("submit_pro_application"));
  if (i === 0) {
    await refused(api[n].rpc("review_pro", { p_pro_id: pid, p_action: "approve", p_note: null }), "a Pro can't approve themselves");
    await refused(api.support.rpc("review_pro", { p_pro_id: pid, p_action: "approve", p_note: null }), "support can't approve a Pro");
    await refused(api.finance.from("pro_documents").select("id"), "finance can't list ID documents");
    const wrong = await api[n].storage.from("pro-documents").upload(`${ids[n]}/x.exe`, Buffer.from("MZ"), { contentType: "application/x-msdownload" });
    assert(wrong.error, "an executable can't be uploaded");
    const big = await api[n].storage.from("pro-photos").upload(`${ids[n]}/big.png`, Buffer.alloc(9 * 1024 * 1024), { contentType: "image/png" });
    assert(big.error, "an oversized photo can't be uploaded");
    const pub = await api.stranger.storage.from("pro-photos").upload(`${ids.stranger}/a.png`, Buffer.from("x"), { contentType: "image/png" });
    assert(pub.error, "a customer can't use the public photo bucket");
  }
  must(await api.ops.rpc("review_pro_document", { p_document_id: doc, p_state: "verified", p_note: null }));
  must(await api.ops.rpc("review_pro", { p_pro_id: pid, p_action: "approve", p_note: null }));
  const membership = must(await api[n].rpc("apply_to_society", { p_society_id: society }));
  if (i === 0) {
    await refused(api.support.rpc("society_decide", { p_membership_id: membership, p_action: "approve", p_reason: null }), "support can't approve for a society");
    await refused(api.sadmin.rpc("society_decide", { p_membership_id: membership, p_action: "approve", p_reason: null }), "a society can't approve before its checks are done");
    await refused(api.sadmin.rpc("society_set_check", { p_membership_id: membership, p_item: "identity_document", p_state: "rejected", p_note: null }), "a failed check needs a reason");
  }
  await societyApproves(api.sadmin, membership);
  must(await api[n].rpc("set_my_availability", { p_availability: "available" }));
  ids[`${n}Id`] = pid;
}

const cust = api.flakycust;
const address = must(await cust.rpc("save_address", addressArgs(pincode, { p_contact_name: "Hidden Name", p_line2: "77 Secret Lane" })));
const visitFee = 50;
const slots = await freeSlots(cust, cat, address);
// Three separate problems: the same one twice in a row is refused as a double tap.
const post = (i, text) => book(cust, { address, category: cat, sub: subs[i], text, ...slots[i], fee: visitFee });
const [j1, j2, j3] = [await post(0, "Fan one is very loud"), await post(1, "Fan two is very loud"), await post(2, "Fan three is very loud")];
const assign = (id, n) => tryGive(api.ops, id, ids[`${n}Id`]);
const approve = (c, id) => c.rpc("approve_booking", { p_booking_id: id, p_note: null });
const job = async (id) => must(await admin.from("bookings").select("status, pro_id").eq("id", id).single());

// Privacy before and after, and who may approve.
for (const n of ["pro1", "pro2"]) await refused(api[n].from("bookings").select("address").eq("id", j1), "a Pro can't read a waiting request");
assert((await api.pro1.rpc("claim_booking", { p_booking_id: j1 })).error, "or take one");
await refused(approve(api.pro1, j1), "or approve one for themselves");
await refused(approve(cust, j1), "nor can the customer");
await refused(approve(api.sadmin, j1), "nor a society admin");
await refused(api.ops.rpc("assign_booking", { p_booking_id: j1, p_pro_id: ids.pro1Id, p_note: null }), "and our own team can't pick the Pro");
const race = await Promise.all([approve(api.ops, j1), approve(api.ops, j1)]);
assert(race.filter((r) => !r.error && r.data.assigned).length === 1, "two of our team approve at once: one approval counts");
const win = must(await admin.from("bookings").select("pro_id").eq("id", j1).single()).pro_id === ids.pro1Id ? "pro1" : "pro2", lose = win === "pro1" ? "pro2" : "pro1";
assert(must(await api[win].rpc("job_contact", { p_booking_id: j1 }))?.phone === "+919812345678", "that Pro gets the contact");
assert(must(await api[lose].rpc("job_contact", { p_booking_id: j1 })) === null, "the other Pro doesn't");
await refused(cust.rpc("transition_booking", { p_booking_id: j1, p_to: "cancelled", p_note: "Fixed it" }), "an approved booking isn't cancelled by the customer alone");
must(await cust.rpc("request_cancellation", { p_booking_id: j1, p_reason: "Fixed it myself" }));
const asked = must(await admin.from("cancellation_requests").select("id").eq("booking_id", j1).single()).id;
await refused(cust.rpc("decide_cancellation", { p_id: asked, p_approve: true, p_note: "Yes", p_refund: true }), "the customer can't decide their own request");
must(await api.ops.rpc("decide_cancellation", { p_id: asked, p_approve: true, p_note: "Cancelled for you", p_refund: true }));
assert(must(await api[win].rpc("job_contact", { p_booking_id: j1 })) === null, "contact is gone once cancelled");
await refused(api[win].rpc("transition_booking", { p_booking_id: j1, p_to: "on_the_way" }), "a cancelled job can't be travelled to");
await refused(assign(j1, lose), "or given to someone else");

// Suspension frees unstarted jobs and stops everything; reinstating brings the Pro back.
must(await assign(j2, "pro1"));
must(await api.ops.rpc("review_pro", { p_pro_id: ids.pro1Id, p_action: "suspend", p_note: "Under review" }));
assert((await job(j2)).status === "open", "a suspended Pro's job goes back to our team");
await refused(assign(j3, "pro1"), "a suspended Pro can't be given a job");
must(await api.ops.rpc("review_pro", { p_pro_id: ids.pro1Id, p_action: "reinstate", p_note: null }));
const member = must(await admin.from("society_pros").select("id").eq("pro_id", ids.pro1Id).single()).id;
must(await api.sadmin.rpc("society_decide", { p_membership_id: member, p_action: "suspend", p_reason: "New address to check" }));
await refused(assign(j3, "pro1"), "nor one whose society paused the approval");
must(await api.sadmin.rpc("society_decide", { p_membership_id: member, p_action: "reinstate", p_reason: null }));
must(await api.pro1.rpc("set_my_availability", { p_availability: "available" }));
must(await assign(j3, "pro1"));
assert((await job(j3)).status === "assigned", "a reinstated Pro can work again");
await payVisit(cust, api.finance, j3);

// Staff boundaries, straight at the API.
await refused(api.support.from("service_pricing").update({ amount: 1 }).neq("id", "00000000-0000-0000-0000-000000000000").select(), "support can't change prices");
await refused(api.ops.rpc("record_refund", { p_booking_id: j3, p_amount: 10, p_reason: "goodwill", p_reference: null }), "operations can't refund");
await refused(api.support.from("staff_roles").insert({ user_id: ids.support, role_id: roles.find((r) => r.key === "super_admin").id }).select(), "support can't promote themselves");
await refused(api.support.rpc("review_visit_payment", { p_id: must(await admin.from("visit_payments").select("id").eq("booking_id", j3).single()).id, p_received: false, p_note: "No" }), "support can't decide payments");
await refused(api.support.from("app_settings").update({ business_upi_id: "thief@upi" }).eq("id", true).select(), "support can't change the business UPI ID");
assert(must(await api.support.rpc("pro_payout", { p_pro_id: ids.pro1Id })) === null && must(await api.finance.rpc("pro_payout", { p_pro_id: ids.pro1Id }))?.upi_id === "pro1@upi", "payout IDs: finance yes, support no");

// --- Browser ---------------------------------------------------------------
const browser = await launch(chromium);
const errors = [];
const open = async () => {
  const p = await (await browser.newContext({ baseURL: APP, viewport: { width: 390, height: 844 } })).newPage();
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) errors.push(m.text()); });
  return p;
};
const signedIn = async (n) => { const p = await open(); await login(p, mail(n), pw); await p.waitForURL((u) => !u.pathname.startsWith("/login")); return p; };
try {
  const headers = (await fetch(`${APP}/login`)).headers;
  assert(/frame-ancestors 'none'/.test(headers.get("content-security-policy")) && headers.get("x-content-type-options") === "nosniff" && !headers.get("x-powered-by"), "security headers are sent");
  assert(["microphone", "geolocation", "camera"].every((f) => headers.get("permissions-policy").includes(`${f}=(self)`)), "our own pages may use the microphone, location and camera");
  const [custPage, supPage, finPage] = await Promise.all([signedIn("flakycust"), signedIn("support"), signedIn("finance")]);

  // Links made by somebody else.
  const session = (await api.stranger.auth.getSession()).data.session;
  const victim = await open();
  for (const path of ["/auth/callback", "/auth/complete"]) {
    await victim.goto(`${path}#access_token=${session.access_token}&refresh_token=${session.refresh_token}&type=magiclink`);
    await victim.waitForTimeout(300);
    await victim.goto("/app");
    assert(new URL(victim.url()).pathname === "/login", `${path}: tokens in a link don't sign anyone in`);
  }
  await victim.goto("/auth/callback?token_hash=abc&type=magiclink&next=/app");
  assert(victim.url().includes("/login?error=link"), "token_hash links are refused");
  await victim.goto("/login?next=/%09/evil.test");
  await victim.fill("#email", mail("stranger")); await victim.fill("#password", pw);
  await victim.click("form:has(#password) button[type=submit]");
  await victim.waitForURL((u) => !u.pathname.startsWith("/login"));
  assert(new URL(victim.url()).origin === new URL(APP).origin, "sign-in never sends people to another site");

  // Reset: works only where it was asked for, and signs other devices out.
  const after = Date.now() - 1000, asker = await open();
  await asker.goto("/forgot-password"); await asker.fill("#email", mail("stranger")); await asker.getByRole("button", { name: /send/i }).click();
  const link = await latestLink(mail("stranger"), { after });
  const thief = await open();
  const probe = await fetch(link, { redirect: "manual" });
  const back = probe.headers.get("location");
  await thief.goto(back);
  assert(new URL(thief.url()).pathname === "/login", "a reset link opened in another browser doesn't sign in");
  await asker.goto(back); await asker.waitForURL(/reset-password/);
  await asker.fill("#password", `${pw}-new`); await asker.fill("#confirm", `${pw}-new`); await asker.getByRole("button", { name: /update password/i }).click();
  await asker.waitForURL((u) => !u.pathname.startsWith("/reset"));
  assert((await userClient(mail("stranger"), pw).then(() => false, () => true)), "the old password stops working");
  assert((await api.stranger.auth.refreshSession()).error, "other devices are signed out");

  // Roles in the console.
  for (const [p, path, ok, what] of [[supPage, "/admin/dues", false, "support can't open Pro dues"], [supPage, "/admin/settings", false, "support can't open Settings"], [finPage, "/admin/payments", true, "finance opens Payments"], [finPage, "/admin/team", false, "finance can't open Team"]]) {
    await p.goto(path);
    const opened = async () => new URL(p.url()).pathname === path && !(await p.getByText(/don.t have (access|permission)/i).count());
    if (ok) await p.waitForTimeout(1500); // long enough for a refusal to show
    assert(ok ? await opened() : await until(async () => !(await opened()), { timeout: 10000 }), what);
  }
  assert((await supPage.request.get("/admin/reports/export?type=payments")).status() === 403, "support can't export payments");
  await supPage.goto(`/admin/pros/${ids.pro1Id}`);
  await supPage.getByText("Hidden for your role").waitFor();
  assert(!(await supPage.content()).includes("pro1@upi"), "support never receives a Pro's UPI ID");
  await supPage.goto(`/admin/jobs/${j3}`); await supPage.getByText("77 Secret Lane").first().waitFor();
  assert(await until(async () => must(await admin.from("audit_logs").select("id").eq("action", "viewed.job").eq("entity_id", j3).eq("actor_id", ids.support)).length === 1), "opening a customer's address is logged");

  // A visit nobody came to.
  must(await admin.from("bookings").update({ preferred_start: new Date(Date.now() - 3 * 3600e3).toISOString(), preferred_end: new Date(Date.now() - 3600e3).toISOString() }).eq("id", j3));
  must(await admin.rpc("tt_sweep_jobs"));
  assert(must(await admin.from("notifications").select("id").eq("user_id", ids.flakycust).eq("event", "booking.missed")).length === 1, "the customer is told about a missed visit");
  await custPage.goto(`/app/jobs/${j3}`);
  await custPage.getByRole("heading", { name: "Has your Pro come?" }).waitFor();
  if (shots) await custPage.screenshot({ path: `${shots}/missed.png`, fullPage: true });
  await custPage.getByRole("button", { name: "Choose a new time" }).click();
  await custPage.getByRole("dialog").waitFor();
  await custPage.keyboard.press("Escape");
  await custPage.getByRole("button", { name: "Ask us to cancel" }).click();
  const sheet = custPage.getByRole("dialog");
  assert(await sheet.getByRole("button", { name: "Send request" }).isDisabled(), "asking to cancel needs a reason");
  await sheet.getByRole("textbox").fill("Nobody came");
  await sheet.getByRole("button", { name: "Send request" }).click();
  const missed = await until(async () => (await admin.from("cancellation_requests").select("id").eq("booking_id", j3).maybeSingle()).data?.id);
  must(await api.ops.rpc("decide_cancellation", { p_id: missed, p_approve: true, p_note: "Sorry nobody came", p_refund: true }));
  assert((await job(j3)).status === "cancelled" && must(await admin.from("bookings").select("visit_payment_status").eq("id", j3).single()).visit_payment_status === "refund_due", "a missed visit is cancelled and the customer is owed their money");

  // Finished job → refund → complaint → free revisit.
  must(await assign(j2, "pro2"));
  await payVisit(cust, api.finance, j2);
  must(await api.pro2.rpc("transition_booking", { p_booking_id: j2, p_to: "on_the_way" }));
  const digits = must(await cust.rpc("my_arrival_code", { p_booking_id: j2 })), bad = digits === "1111" ? "2222" : "1111";
  await refused(api.pro1.rpc("confirm_arrival_code", { p_booking_id: j2, p_code: digits }), "the right code from the wrong Pro does nothing");
  for (let i = 0; i < 5; i++) await api.pro2.rpc("confirm_arrival_code", { p_booking_id: j2, p_code: bad });
  await api.pro2.rpc("confirm_arrival_code", { p_booking_id: j2, p_code: digits });
  assert((await job(j2)).status === "on_the_way", "five wrong codes lock it, even for the right one");
  await refused(api.pro2.rpc("office_confirm_arrival", { p_booking_id: j2, p_note: "I am here" }), "the Pro can't confirm it as our team would");
  must(await api.ops.rpc("office_confirm_arrival", { p_booking_id: j2, p_note: "Called the customer, the Pro is at the door" }));
  assert((await job(j2)).status === "arrived", "after calling the customer our team can confirm it, with a note");
  must(await api.pro2.rpc("transition_booking", { p_booking_id: j2, p_to: "in_progress" }));
  await refused(api.pro2.rpc("transition_booking", { p_booking_id: j2, p_to: "work_completed" }), "no photos, not finished");
  await afterPhoto(api.pro2, j2);
  must(await api.pro2.rpc("transition_booking", { p_booking_id: j2, p_to: "work_completed" }));
  const last = must(await cust.rpc("my_completion_code", { p_booking_id: j2 })).code;
  await refused(api.pro1.rpc("confirm_completion", { p_booking_id: j2, p_code: last }), "another Pro can't complete it");
  await refused(api.pro2.from("booking_completion_codes").select("*"), "or read the code");
  must(await api.pro2.rpc("confirm_completion", { p_booking_id: j2, p_code: last }));
  assert((await job(j2)).status === "closed", "the customer's code completes it");
  must(await api.finance.rpc("record_refund", { p_booking_id: j2, p_amount: 20, p_reason: "Goodwill", p_reference: null }));
  await refused(api.finance.rpc("record_refund", { p_booking_id: j2, p_amount: 5000, p_reason: "Too much", p_reference: null }), "a refund can't be more than was paid");
  const complaint = must(await cust.rpc("raise_complaint", { p_booking_id: j2, p_subject: "Still loud", p_description: "The fan is loud again", p_wants_revisit: true }));
  const s = slots[3];
  const revisit = must(await api.support.rpc("create_revisit", { p_complaint_id: complaint.id, p_date: s.day, p_slot: s.slot }));
  assert(Number(must(await admin.from("bookings").select("visit_fee").eq("id", revisit.id).single()).visit_fee) === 0, "a revisit is free");
  await custPage.goto(`/app/complaints/${complaint.id}`); await custPage.getByText("Still loud").first().waitFor();
  assert(true, "the customer follows the complaint in the app");

  if (FAKE && existsSync(FAKE)) {
    // Signed dispute webhook. The job was paid in cash, so attach a gateway payment first.
    const post = (event, entity, key = process.env.RAZORPAY_WEBHOOK_SECRET) => {
      const raw = JSON.stringify({ event, payload: { dispute: { entity } } });
      return fetch(`${APP}/api/webhooks/razorpay`, { method: "POST", body: raw, headers: { "x-razorpay-signature": createHmac("sha256", key).update(raw).digest("hex"), "x-razorpay-event-id": `evt_${run}` } });
    };
    const paid = must(await admin.from("gateway_payments").select("gateway_payment_id, amount_paise").not("transaction_id", "is", null).order("created_at", { ascending: false }).limit(1));
    if (paid.length) {
      const d = { id: `disp_${run}000`, payment_id: paid[0].gateway_payment_id, amount: paid[0].amount_paise, status: "open", reason_code: "goods_not_received" };
      assert((await post("payment.dispute.created", d, "wrong")).status === 401, "a forged dispute is refused");
      assert((await post("payment.dispute.created", d)).ok && (await post("payment.dispute.created", d)).ok && (await post("payment.dispute.lost", d)).ok, "signed dispute events are accepted");
      await finPage.goto("/admin/payments"); await finPage.getByRole("heading", { name: "Payment disputes" }).waitFor();
      assert(must(await admin.from("gateway_disputes").select("status").eq("gateway_dispute_id", d.id).single()).status === "lost", "finance sees the dispute and its last state");
    } else console.log("  – dispute webhook skipped: run marketplace.mjs first to create an online payment");

    if (process.env.RESEND_API_KEY) {
      // One email the provider refuses once, ten minutes after its alert.
      const { email_daily_limit } = must(await admin.from("alert_worker").select("email_daily_limit").single());
      must(await admin.from("alert_worker").update({ email_daily_limit: 1_000_000 }).eq("id", true));
      await admin.from("notification_delivery_logs").update({ status: "skipped" }).eq("status", "queued");
      must(await admin.rpc("tt_notify", { p_user_id: ids.flakycust, p_event: "test.mail", p_title: `Retry ${run}`, p_body: "Hello", p_link: "/app", p_entity: "x", p_entity_id: null, p_dedupe: `retry-${run}` }));
      const row = async () => must(await admin.from("notification_delivery_logs").select("id, status, attempts, error, notifications!inner(dedupe_key)").eq("notifications.dedupe_key", `retry-${run}`).eq("channel", "email").single());
      const work = () => fetch(`${APP}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
      assert((await row()).status === "queued" && (await work()).ok && (await row()).attempts === 0, "the app and the phone get ten minutes first");
      must(await admin.from("notification_delivery_logs").update({ next_attempt_at: new Date(Date.now() - 1000).toISOString() }).eq("id", (await row()).id));
      await work();
      // An open page may have sent it a moment earlier: wait for the answer, whoever asked.
      const first = await until(async () => { const r = await row(); return r.error ? r : null; }, { timeout: 8000 }) ?? await row();
      assert(first.status === "queued" && first.attempts === 1 && first.error, "a refused email waits for another try and isn't called sent");
      must(await admin.from("notification_delivery_logs").update({ next_attempt_at: new Date(Date.now() - 1000).toISOString() }).eq("id", first.id));
      await Promise.all([work(), work()]);
      assert(await until(async () => (await row()).status === "sent", { timeout: 8000 }), "the next try goes out");
      await work();
      assert(JSON.parse(readFileSync(FAKE, "utf8")).mails.filter((m) => m.key === first.id).length === 1, "once, even with two workers");
      must(await admin.from("alert_worker").update({ email_daily_limit }).eq("id", true));
    }
  }
  assert(!errors.length, `no page or content-policy errors${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : ""}`);
  console.log("Hardening e2e: ok");
} finally {
  await browser.close();
}
