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

const people = ["owner", "ops", "support", "finance", "pro1", "pro2", "flakycust", "stranger"];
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
  must(await api[n].rpc("set_my_availability", { p_availability: "available" }));
  ids[`${n}Id`] = pid;
}

const cust = api.flakycust;
const address = must(await cust.rpc("save_address", { p_id: null, p_label: "Home", p_contact_name: "Hidden Name", p_contact_phone: "+919812345678", p_line1: "77 Secret Lane", p_line2: null, p_landmark: null, p_area: "E2E", p_city: "Pune", p_state: "MH", p_pincode: pincode, p_lat: null, p_lng: null, p_source: "none" }));
const visitFee = 50;
const day = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
const slots = must(await cust.rpc("booking_slots", { p_from: day(4), p_days: 9 })).filter((s) => s.available);
const post = async (i, text) => {
  const s = slots[i];
  const r = await cust.rpc("create_booking", { p_address_id: address, p_category_id: cat, p_subcategory_id: subs[i], // the same problem twice in a row is refused as a double tap
    p_description: text, p_priority: "normal", p_date: s.day, p_slot: s.slot.slice(0, 5), p_idempotency_key: null, p_accepted_visit_fee: visitFee });
  return must(r).id;
};
const [j1, j2, j3] = [await post(0, "Fan one is loud"), await post(1, "Fan two is loud"), await post(2, "Fan three is loud")];
const job = async (id) => must(await admin.from("bookings").select("status, pro_id").eq("id", id).single());

// Privacy before and after, and two Pros at once through the public API.
const pool = JSON.stringify(must(await api.pro1.rpc("open_jobs")));
assert(pool.includes(j1) && !/Secret|Hidden Name|9812345678/.test(pool), "open jobs show no address, name or phone");
await refused(api.pro1.from("bookings").select("address").eq("id", j1), "a Pro can't read the row before taking it");
const race = await Promise.all([api.pro1.rpc("claim_booking", { p_booking_id: j1 }), api.pro2.rpc("claim_booking", { p_booking_id: j1 })]);
assert(race.filter((r) => !r.error).length === 1, "two Pros tap at once: one gets the job");
const win = race[0].error ? "pro2" : "pro1", lose = win === "pro1" ? "pro2" : "pro1";
assert(/taken|gone|available|another/i.test(race.find((r) => r.error).error.message), "the other gets a plain answer");
assert(must(await api[win].rpc("job_contact", { p_booking_id: j1 }))?.phone === "+919812345678", "the winner gets the contact");
assert(must(await api[lose].rpc("job_contact", { p_booking_id: j1 })) === null, "the other Pro doesn't");
must(await cust.rpc("transition_booking", { p_booking_id: j1, p_to: "cancelled", p_note: "Fixed it" }));
assert(must(await api[win].rpc("job_contact", { p_booking_id: j1 })) === null, "contact is gone once cancelled");
await refused(api[win].rpc("mark_arrived", { p_booking_id: j1 }), "a cancelled job can't be arrived at or charged");
await refused(api[lose].rpc("claim_booking", { p_booking_id: j1 }), "or claimed");

// Suspension frees unstarted jobs and stops everything; reinstating brings the Pro back.
must(await api.pro1.rpc("claim_booking", { p_booking_id: j2 }));
must(await api.ops.rpc("review_pro", { p_pro_id: ids.pro1Id, p_action: "suspend", p_note: "Under review" }));
assert((await job(j2)).status === "open", "a suspended Pro's job goes back to the pool");
await refused(api.pro1.rpc("claim_booking", { p_booking_id: j3 }), "a suspended Pro can't claim");
must(await api.ops.rpc("review_pro", { p_pro_id: ids.pro1Id, p_action: "reinstate", p_note: null }));
must(await api.pro1.rpc("set_my_availability", { p_availability: "available" }));
must(await api.pro1.rpc("claim_booking", { p_booking_id: j3 }));
assert((await job(j3)).status === "assigned", "a reinstated Pro can work again");

// Staff boundaries, straight at the API.
await refused(api.support.from("service_pricing").update({ amount: 1 }).neq("id", "00000000-0000-0000-0000-000000000000").select(), "support can't change prices");
await refused(api.ops.rpc("record_refund", { p_booking_id: j3, p_amount: 10, p_reason: "goodwill", p_reference: null }), "operations can't refund");
await refused(api.support.from("staff_roles").insert({ user_id: ids.support, role_id: roles.find((r) => r.key === "super_admin").id }).select(), "support can't promote themselves");
await refused(api.support.from("app_settings").update({ business_upi_id: "thief@upi" }).eq("id", true).select(), "support can't change the business UPI ID");
assert(must(await api.support.rpc("pro_payout", { p_pro_id: ids.pro1Id })) === null && must(await api.finance.rpc("pro_payout", { p_pro_id: ids.pro1Id }))?.upi_id === "pro1@upi", "payout IDs: finance yes, support no");

// --- Browser ---------------------------------------------------------------
const browser = await launch(chromium);
const errors = [];
const open = async () => {
  const p = await (await browser.newContext({ baseURL: APP, viewport: { width: 390, height: 844 } })).newPage();
  p.setDefaultTimeout(15000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) errors.push(m.text()); });
  return p;
};
const signedIn = async (n) => { const p = await open(); await login(p, mail(n), pw); await p.waitForURL((u) => !u.pathname.startsWith("/login")); return p; };
try {
  const headers = (await fetch(`${APP}/login`)).headers;
  assert(/frame-ancestors 'none'/.test(headers.get("content-security-policy")) && headers.get("x-content-type-options") === "nosniff" && !headers.get("x-powered-by"), "security headers are sent");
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
    await p.goto(path); await p.waitForTimeout(400);
    assert((new URL(p.url()).pathname === path && !(await p.getByText(/don.t have (access|permission)/i).count())) === ok, what);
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
  await custPage.getByText("Hasn't your Pro come?").waitFor();
  if (shots) await custPage.screenshot({ path: `${shots}/missed.png`, fullPage: true });
  await custPage.getByRole("button", { name: "Reschedule" }).click();
  await custPage.getByRole("dialog").waitFor();
  await custPage.keyboard.press("Escape");
  await custPage.getByRole("button", { name: "Cancel job" }).click();
  const sheet = custPage.getByRole("dialog");
  assert(await sheet.getByRole("button", { name: "Cancel job" }).isDisabled(), "cancelling needs a reason");
  await sheet.getByRole("textbox").fill("Nobody came");
  await sheet.getByRole("button", { name: "Cancel job" }).click();
  assert(await until(async () => (await job(j3)).status === "cancelled"), "and can be cancelled free after the time has passed");
  assert(Number(must(await admin.from("payments").select("amount_payable").eq("booking_id", j3).maybeSingle())?.amount_payable ?? 0) === 0, "a missed visit costs nothing");

  // Finished job → refund → complaint → free revisit.
  must(await api.pro2.rpc("claim_booking", { p_booking_id: j2 }));
  must(await api.pro2.rpc("mark_arrived", { p_booking_id: j2 }));
  const digits = must(await cust.rpc("my_arrival_code", { p_booking_id: j2 })), bad = digits === "1111" ? "2222" : "1111";
  await api.pro2.rpc("confirm_arrival_code", { p_booking_id: j2, p_code: bad });
  assert(must(await admin.from("visit_fees").select("status").eq("booking_id", j2).single()).status === "claimed", "a wrong code charges nothing");
  must(await api.pro2.rpc("confirm_arrival_code", { p_booking_id: j2, p_code: digits }));
  must(await api.pro2.rpc("record_payment", { p_booking_id: j2, p_amount: visitFee, p_method: "cash" }));
  must(await api.pro2.rpc("transition_booking", { p_booking_id: j2, p_to: "in_progress" }));
  must(await api.pro2.rpc("transition_booking", { p_booking_id: j2, p_to: "work_completed" }));
  must(await cust.rpc("transition_booking", { p_booking_id: j2, p_to: "closed" }));
  must(await api.finance.rpc("record_refund", { p_booking_id: j2, p_amount: 20, p_reason: "Goodwill", p_reference: null }));
  await refused(api.finance.rpc("record_refund", { p_booking_id: j2, p_amount: 5000, p_reason: "Too much", p_reference: null }), "a refund can't be more than was paid");
  const complaint = must(await cust.rpc("raise_complaint", { p_booking_id: j2, p_subject: "Still loud", p_description: "The fan is loud again", p_wants_revisit: true }));
  const s = slots[3];
  const revisit = must(await api.support.rpc("create_revisit", { p_complaint_id: complaint.id, p_date: s.day, p_slot: s.slot.slice(0, 5) }));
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
      // One email the provider refuses once.
      await admin.from("notification_delivery_logs").update({ status: "skipped" }).eq("status", "queued");
      must(await admin.rpc("tt_notify", { p_user_id: ids.flakycust, p_event: "test.mail", p_title: `Retry ${run}`, p_body: "Hello", p_link: "/app", p_entity: "x", p_entity_id: null, p_dedupe: `retry-${run}` }));
      const row = async () => must(await admin.from("notification_delivery_logs").select("id, status, attempts, error, notifications!inner(dedupe_key)").eq("notifications.dedupe_key", `retry-${run}`).eq("channel", "email").single());
      const work = () => fetch(`${APP}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
      await work();
      // An open page may have sent it a moment earlier: wait for the answer, whoever asked.
      const first = await until(async () => { const r = await row(); return r.error ? r : null; }, { timeout: 8000 }) ?? await row();
      assert(first.status === "queued" && first.attempts === 1 && first.error, "a refused email waits for another try and isn't called sent");
      must(await admin.from("notification_delivery_logs").update({ next_attempt_at: new Date(Date.now() - 1000).toISOString() }).eq("id", first.id));
      await Promise.all([work(), work()]);
      assert(await until(async () => (await row()).status === "sent", { timeout: 8000 }), "the next try goes out");
      await work();
      assert(JSON.parse(readFileSync(FAKE, "utf8")).mails.filter((m) => m.key === first.id).length === 1, "once, even with two workers");
    }
  }
  assert(!errors.length, `no page or content-policy errors${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : ""}`);
  console.log("Hardening e2e: ok");
} finally {
  await browser.close();
}
