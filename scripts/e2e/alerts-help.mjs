/**
 * Phone alerts, live alerts in the open app, and the help chat.
 * Local Supabase only. The push and AI parts run with FAKE_PROVIDERS_FILE set.
 */
import { createECDH, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { APP, admin, assert, resetRateLimits, until, launch } from "./lib.mjs";
import { createUser, login, userClient } from "./lib-seed.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(process.env.NEXT_PUBLIC_SUPABASE_URL || "")) { console.error("Refusing to run: not a local Supabase."); process.exit(1); }
const FAKE = process.env.FAKE_PROVIDERS_FILE, shots = process.env.E2E_SHOTS;
const run = Date.now().toString(36), pw = `E2e-pass-${run}`, mail = `alert-${run}@tt.test`, staffMail = `alertstaff-${run}@tt.test`;
const must = ({ data, error }) => { if (error) throw error; return data; };
await resetRateLimits();
const [id, staffId] = await Promise.all([createUser(mail, pw, "Isha Alert"), createUser(staffMail, pw, "Team Alert")]);
must(await admin.from("staff_members").insert({ user_id: staffId }));
must(await admin.from("staff_roles").insert({ user_id: staffId, role_id: must(await admin.from("roles").select("id").eq("key", "support").single()).id }));
const notify = (user, title, link, key) => admin.rpc("tt_notify", { p_user_id: user, p_event: "booking.assigned", p_title: title, p_body: "Test body", p_link: link, p_entity: null, p_entity_id: null, p_dedupe: `${key}:${run}` }).then(must);
const api = await userClient(mail, pw);

const browser = await launch(chromium);
try {
  const page = await (await browser.newContext({ baseURL: APP, viewport: { width: 390, height: 844 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (n) => shots && page.screenshot({ path: `${shots}/${n}.png` });

  // A visitor: free answers without an account.
  await page.goto("/");
  await page.getByRole("button", { name: "Need help? Open the chat" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Visit charge" }).click();
  await page.getByText(/₹50.*UPI/s).first().waitFor();
  await shot("60-help-visitor");
  const ask = (body, headers = {}) => fetch(`${APP}/api/help`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  assert((await ask({ topic: "prices" }, { "sec-fetch-site": "cross-site" })).status === 403, "another site can't use the help chat");
  assert((await ask({ message: "x".repeat(501) })).status === 400, "a very long message is refused");
  assert(/112/.test((await (await ask({ message: "there is a gas leak" })).json()).text), "danger gets the emergency number, before anything else");
  assert(/Sign in/.test((await (await ask({ topic: "status" })).json()).text), "job status needs an account");

  await login(page, mail, pw);
  await page.waitForURL(/\/app/);

  // Live alerts: badge and message without reloading.
  await page.getByText("What needs repair?").first().waitFor();
  assert(await until(() => page.evaluate(() => sessionStorage.getItem("tt-alerts-seen/app"))), "the open app checks for alerts");
  await notify(id, "A Pro took your job", "/app/account", "live");
  await page.evaluate(() => window.dispatchEvent(new Event("tt-alerts-recheck")));
  await page.getByText("A Pro took your job").waitFor();
  await page.locator('nav[aria-label="Primary"] a[href="/app/notifications"]', { hasText: "1" }).waitFor();
  await shot("61-live-alert");
  assert(true, "a new alert shows in the open app with a badge");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page.waitForURL(/\/app\/account/);
  assert(await until(async () => must(await admin.from("notifications").select("read_at").eq("user_id", id).eq("dedupe_key", `live:${run}`).single()).read_at), "the alert is marked read");
  assert((await fetch(`${APP}/api/alerts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ portal: "/app", path: "/app" }) })).status === 401, "alerts need a signed-in person");

  // Help as a customer.
  await page.goto("/app");
  await page.getByRole("button", { name: "Need help? Open the chat" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Where is my Pro?" }).click();
  await page.getByText("You haven't booked anything yet.").waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Talk to a person" }).last().click();
  assert(!(await page.getByRole("dialog").getByRole("link", { name: /call/i }).count()) && !(await page.getByRole("dialog").locator('a[href^="tel:"]:not([href="tel:112"])').count()), "there is no Call option in the help chat");
  await page.getByPlaceholder("Message to our team").fill("Please help me with my kitchen tap");
  await page.getByRole("dialog").getByRole("button", { name: "Send to our team" }).click();
  await page.getByText(/Our team has your message/).waitFor();
  await shot("62-help-person");
  const saved = must(await admin.from("site_feedback").select("reference, message, kind").eq("user_id", id).single());
  assert(saved.kind === "support" && saved.message.startsWith("Please help me with my kitchen tap"), "the request is saved for our team");
  assert(await page.getByText(new RegExp(saved.reference)).count(), "and the customer gets its reference");
  assert(await until(async () => must(await admin.from("notifications").select("id").eq("user_id", staffId).eq("event", "feedback.received")).length === 1), "our team is told");

  // The assistant knows which screen of the booking form is open.
  const screen = { screen: "booking", step: "issue", service: "Electrician", issue: "Fan not working", description: "", photos: 0, urgent: false, urgentAvailable: true, when: null, missing: ["Add a photo"] };
  const onStep = async (message, context = screen) => (await (await ask({ message, context })).json()).text;
  assert(/photo/i.test(await onStep("Why am I being asked for this image?")), "asked on the photo step, it explains the photo");
  assert(/urgent/i.test(await onStep("Do I need an urgent booking?")) && !/guarantee|within \d+ min/i.test(await onStep("Do I need an urgent booking?")), "it helps decide on urgent without promising a time");
  if (FAKE && process.env.GEMINI_API_KEY && !process.env.WHATSAPP_AI_MODEL) {
    const chat = (message, history = []) => page.evaluate((b) => fetch("/api/help", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.json()), { message, history });
    const sent = () => JSON.parse(readFileSync(FAKE, "utf8")).gemini;
    const secret = "SECRET-JOB-LINE";
    assert((await chat("tap drips, call 98765 43210 or isha@tt.test", [{ sender: "customer", body: "hello TT-2612-0001" }, { sender: "assistant", body: secret }])).text === "Tighten the tap gently, or book a Pro.", "Gemini answers a free question");
    const wire = JSON.stringify(sent().at(-1));
    assert(wire.includes("tap drips, call [number] or [contact]") && !/43210|isha|TT-2612|Isha Alert/i.test(wire) && !wire.includes(secret) && !wire.includes(process.env.GEMINI_API_KEY), "no personal details, job details or key in what it is sent");
    assert(/haven't booked/.test((await chat("what about my booking")).text), "job questions are answered by our own code");
    assert(!/received/.test((await chat("am I paid")).text), "a claim it can't know is withheld");
    assert(/visit charge|₹50/.test((await chat("crash: what is the visit charge")).text), "past the free limit the built-in answers take over");
    assert(/48–72 hours|our team/i.test((await chat("I am furious")).text), "it can pass the chat to our team");
  }
  if (FAKE) {
    const pushes = () => JSON.parse(readFileSync(FAKE, "utf8")).pushes ?? [];
    const phone = createECDH("prime256v1"), auth = randomBytes(16);
    const p256dh = phone.generateKeys().toString("base64url");
    const save = (path) => api.rpc("save_push_subscription", { p_endpoint: `https://fcm.googleapis.com/fcm/send/${path}-${run}`, p_p256dh: p256dh, p_auth: auth.toString("base64url") }).then(must);
    await save("ok"); await save("gone");
    await notify(id, "Your Pro is on the way", "/app/jobs", "push");
    // Any action by anyone sends what is waiting, right after its own response.
    await page.goto("/app/notifications");
    await page.getByRole("button", { name: "Mark all read" }).waitFor();
    await notify(id, "Second alert", "/app/jobs", "push2");
    await page.evaluate(() => fetch("/api/help", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ person: "Second question about my tap" }) }));
    const mine = await until(() => { const l = pushes().filter((p) => p.path.endsWith(`ok-${run}`)); return l.length >= 2 ? l : null; });
    const open = (p) => JSON.parse(require("http_ece").decrypt(Buffer.from(p.body, "base64"), { version: "aes128gcm", privateKey: phone, authSecret: auth.toString("base64url") }).toString());
    const got = mine.map(open);
    assert(got.some((m) => m.title === "Your Pro is on the way" && m.link === "/app/jobs"), "the phone can open the message and it says what happened");
    assert(/^vapid t=.+, ?k=.+/i.test(mine[0].headers.Authorization), "the message is signed as this site");
    assert(must(await admin.from("push_subscriptions").select("endpoint").eq("user_id", id)).length === 1, "a phone that has gone is forgotten");
    assert(await until(async () => { const r = must(await admin.from("notification_delivery_logs").select("status, notifications!inner(user_id)").eq("channel", "push").eq("notifications.user_id", id)); return r.length === 2 && r.every((x) => x.status === "sent"); }), "both alerts are recorded as sent");
    assert(must(await admin.from("push_keys").select("id")).length === 1, "one key pair for the site");
    await shot("63-alerts-list");

    // Nobody has the site open: the database itself wakes it. E2E_WAKE_URL is the app as the database container sees it.
    const wake = (headers = {}) => fetch(`${APP}/api/alerts/deliver`, { method: "POST", headers }).then((r) => r.status);
    assert(await wake() === 401 && await wake({ authorization: "Bearer wrong" }) === 401, "only our database can start a delivery");
    if (process.env.E2E_WAKE_URL) {
      await page.goto("about:blank");
      const before = must(await admin.from("alert_worker").select("url, email_on, email_daily_limit").single());
      must(await admin.from("alert_worker").update({ url: process.env.E2E_WAKE_URL, email_on: true, email_daily_limit: 1_000_000 }).eq("id", true));
      try {
        await notify(id, "Sent with the site closed", "/app/jobs", "wake");
        assert(must(await admin.rpc("tt_wake_alerts")) === true, "a waiting alert wakes the site");
        assert(await until(() => pushes().filter((p) => p.path.endsWith(`ok-${run}`)).map(open).some((m) => m.title === "Sent with the site closed")), "the phone gets it with the site closed");
        // Email: only for an alert that reached neither the app nor a phone.
        must(await admin.from("push_subscriptions").delete().eq("user_id", id));
        await notify(id, "Missed everywhere", "/app/jobs", "mail");
        const mails = async () => must(await admin.from("notification_delivery_logs").select("id, status, error, notifications!inner(user_id, title)").eq("channel", "email").eq("notifications.user_id", id));
        must(await admin.from("notification_delivery_logs").update({ next_attempt_at: new Date(Date.now() - 1000).toISOString() }).in("id", (await mails()).filter((m) => m.status === "queued").map((m) => m.id)));
        await admin.rpc("tt_wake_alerts").then(must);
        assert(await until(async () => (await mails()).some((m) => m.notifications.title === "Missed everywhere" && m.status === "sent")), "a missed alert is emailed");
        assert((await mails()).some((m) => m.notifications.title === "Sent with the site closed" && m.status === "skipped"), "one shown on the phone is not");
      } finally { must(await admin.from("alert_worker").update(before).eq("id", true)); }
    } else console.log("  - E2E_WAKE_URL is not set, so the database call was skipped");
  }
  assert(!errors.length, `no page errors ${errors.join("; ")}`);
  assert((await (await fetch(`${APP}/sw.js`)).text()).includes("notificationclick"), "the alert worker is served");
  console.log("alerts and help: all checks passed");
} finally {
  await browser.close();
}
