import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { parseWhatsAppWebhook, readWhatsAppConfig, sameSecret, sendWhatsAppText, verifyMetaSignature } from "../../src/lib/whatsapp/cloud.ts";
import { checkReply, describeBookings, parseCommand, say, type ChatBooking } from "../../src/lib/whatsapp/replies.ts";

const ENV = { WHATSAPP_PHONE_NUMBER_ID: "123", WHATSAPP_ACCESS_TOKEN: "t", WHATSAPP_APP_SECRET: "s", WHATSAPP_VERIFY_TOKEN: "v", WHATSAPP_API_VERSION: "v26.0" };
const cfg = readWhatsAppConfig(ENV)!;

test("needs every setting", () => {
  assert.ok(cfg);
  for (const k of Object.keys(ENV)) assert.equal(readWhatsAppConfig({ ...ENV, [k]: "" }), null, k);
  assert.equal(readWhatsAppConfig({ ...ENV, WHATSAPP_API_VERSION: "latest" }), null);
});

test("webhook signature", () => {
  const raw = '{"a":1}';
  const sig = `sha256=${createHmac("sha256", "s").update(raw).digest("hex")}`;
  assert.ok(verifyMetaSignature(raw, sig, "s"));
  assert.ok(!verifyMetaSignature(`${raw}x`, sig, "s"));
  assert.ok(!verifyMetaSignature(raw, sig.slice(7), "s"));
  assert.ok(!verifyMetaSignature(raw, null, "s"));
  assert.ok(sameSecret("v", "v") && !sameSecret("x", "v") && !sameSecret(null, "v") && !sameSecret("", ""));
});

const hook = (value: unknown) => JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value }] }] });
test("reads messages and receipts for our number only", () => {
  const value = {
    metadata: { phone_number_id: "123" },
    messages: [{ from: "919876543210", id: "wamid.1", type: "text", text: { body: " hi " } }, { from: "919876543210", id: "wamid.2", type: "image", image: { caption: "leak" } }, { from: "919876543210", id: "wamid.3", type: "reaction" }, { from: "bad", id: "x", type: "text", text: { body: "x" } }],
    statuses: [{ id: "wamid.9", status: "failed", errors: [{ code: 131047, title: "Re-engagement" }] }, { id: "wamid.8", status: "weird" }],
  };
  const r = parseWhatsAppWebhook(hook(value), "123")!;
  assert.deepEqual(r.messages, [{ id: "wamid.1", waId: "919876543210", text: "hi" }, { id: "wamid.2", waId: "919876543210", text: "[image] leak" }]);
  assert.deepEqual(r.statuses, [{ id: "wamid.9", status: "failed", error: "131047 Re-engagement" }]);
  assert.equal(parseWhatsAppWebhook(hook(value), "999")!.messages.length, 0);
  assert.equal(parseWhatsAppWebhook("{}", "123"), null);
  assert.equal(parseWhatsAppWebhook("x", "123"), null);
});

test("sends through the official API and reports failures", async () => {
  let url = "";
  const ok = await sendWhatsAppText(cfg, "919876543210", "hello", (async (u: string) => { url = u; return new Response(JSON.stringify({ messages: [{ id: "wamid.x" }] })); }) as unknown as typeof fetch);
  assert.deepEqual(ok, { ok: true, id: "wamid.x" });
  assert.equal(url, "https://graph.facebook.com/v26.0/123/messages");
  const bad = await sendWhatsAppText(cfg, "1", "x", (async () => new Response(JSON.stringify({ error: { code: 131047, message: "window closed" } }), { status: 400 })) as unknown as typeof fetch);
  assert.ok(!bad.ok && !bad.retryable && bad.error.includes("window closed"));
  const down = await sendWhatsAppText(cfg, "1", "x", (async () => { throw new Error("down"); }) as unknown as typeof fetch);
  assert.ok(!down.ok && down.retryable);
});

test("commands are exact, sentences are not", () => {
  assert.equal(parseCommand("STOP")?.type, "stop");
  assert.equal(parseCommand("Haan")?.type, "yes");
  assert.equal(parseCommand("yes please tell me the price"), null);
  assert.equal(parseCommand("don't stop the work"), null);
  assert.deepEqual(parseCommand("link ab12cd34"), { type: "link", code: "AB12CD34" });
  assert.deepEqual(parseCommand("Cancel TT-2026-00012 changed my mind"), { type: "cancel", reference: "TT-2026-00012", text: "changed my mind" });
  assert.equal(parseCommand("cancel my booking please"), null);
});

const APP = "https://top-toggle.vercel.app";
const base: ChatBooking = { reference: "TT-2026-00012", service: "Plumber", issue: "Leak", status: "open", when: "Mon 10 am", technician: null, pending_estimate: null, visit_charge: { amount: 50, status: "not due yet" }, payment: null, online_refunds: null, complaints: null, link: "/app/jobs/1" };
const ev = (...bookings: ChatBooking[]) => ({ bookings, text: JSON.stringify(bookings), appUrl: APP });
const none = { bookings: [], text: "hello", appUrl: APP };

test("invented claims are withheld", () => {
  for (const t of [
    "Your booking is confirmed!",
    "Don't worry, your booking has been confirmed.",
    "I've booked a plumber for you.",
    "I have cancelled your booking.",
    "We've refunded your money.",
    "A technician has been assigned.",
    "Your technician is on the way.",
    "Ravi has arrived.",
    "Your payment was received.",
    "Your refund has been processed.",
    "Your estimate has been approved.",
    "Your complaint has been registered.",
  ]) assert.ok(checkReply(t, none), t);
});

test("claims must match what the backend returned", () => {
  const onWay = { ...base, status: "on_the_way", technician: "Ravi" };
  assert.equal(checkReply("TT-2026-00012: Ravi is on the way.", ev(onWay)), null);
  assert.ok(checkReply("TT-2026-00012: Ravi has arrived.", ev(onWay)));
  assert.ok(checkReply("TT-2026-00012: a Pro has been assigned.", ev(base)));
  assert.ok(checkReply("Your refund has been processed.", ev({ ...base, online_refunds: [{ amount: 50, status: "pending" }] })));
  assert.equal(checkReply("Your refund has been processed.", ev({ ...base, online_refunds: [{ amount: 50, status: "processed" }] })), null);
  assert.ok(checkReply("Your estimate is approved.", ev({ ...base, status: "awaiting_approval", pending_estimate: 900 })));
  assert.equal(checkReply("Booking TT-2026-00012 is cancelled.", ev({ ...base, status: "cancelled" })), null);
});

test("with several bookings, a claim must name the right one", () => {
  const a = { ...base, status: "on_the_way", technician: "Ravi" };
  const b = { ...base, reference: "TT-2026-00013" };
  assert.ok(checkReply("Your Pro is on the way.", ev(a, b)));
  assert.ok(checkReply("TT-2026-00013: your Pro is on the way.", ev(a, b)));
  assert.equal(checkReply("TT-2026-00012: your Pro is on the way.", ev(a, b)), null);
});

test("prices, references and links must come from a lookup", () => {
  assert.ok(checkReply("That costs ₹299.", none));
  assert.ok(checkReply("That costs Rs. 1,299.", { ...none, text: "price 299" }));
  assert.equal(checkReply("That costs ₹1,299.", { ...none, text: '"price":"₹1,299"' }), null);
  assert.ok(checkReply("See TT-2026-99999.", none));
  assert.ok(checkReply("Pay at https://evil.test/pay", none));
  assert.ok(checkReply("Pay at https://top-toggle.vercel.app.evil.test/pay", none));
  assert.equal(checkReply(`Book at ${APP}/app/book`, none), null);
});

test("explanations are not claims", () => {
  for (const t of [
    "Once a Pro is assigned, you'll see their name in the app.",
    "Your booking is not confirmed yet. Confirm it on the booking page.",
    "The visit charge applies only after your Pro has arrived.",
    "Has your Pro arrived?",
    "Your booking will be confirmed on that page.",
    "Every Pro is checked by our team before taking jobs.",
  ]) assert.equal(checkReply(t, none), null, t);
});

test("our own templates pass the same check", () => {
  const b = { ...base, status: "in_progress", technician: "Ravi", payment: { status: "pending", due: 550, paid: 0, refunded: 0 } };
  const text = describeBookings([b], APP);
  assert.match(text, /work in progress/);
  assert.match(text, /₹550/);
  assert.ok(!/platform|commission/i.test(text));
  assert.equal(checkReply(text, ev(b)), null);
  assert.ok(!say.menu(false).includes("STATUS"));
});
