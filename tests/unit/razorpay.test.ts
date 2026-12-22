import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { parsePayment, parseRefund, parseWebhook, razorpayClient, readRazorpayConfig, verifyCheckoutSignature, verifyWebhookSignature } from "../../src/lib/payments/razorpay.ts";

const sign = (m: string, k: string) => createHmac("sha256", k).update(m).digest("hex");
const REQ = "11111111-1111-4111-8111-111111111111";
const pay = { id: "pay_1", order_id: "order_1", amount: 5000, currency: "INR", status: "captured", method: "upi" };

test("config needs both keys and takes the mode from the key", () => {
  assert.equal(readRazorpayConfig({}), null);
  assert.equal(readRazorpayConfig({ RAZORPAY_KEY_ID: "rzp_test_a" }), null);
  assert.equal(readRazorpayConfig({ RAZORPAY_KEY_ID: "bad", RAZORPAY_KEY_SECRET: "s" }), null);
  assert.equal(readRazorpayConfig({ RAZORPAY_KEY_ID: "rzp_test_a", RAZORPAY_KEY_SECRET: "s" })?.mode, "test");
  assert.equal(readRazorpayConfig({ RAZORPAY_KEY_ID: "rzp_live_a", RAZORPAY_KEY_SECRET: "s", VERCEL_ENV: "production" })?.mode, "live");
});

test("test keys are refused in production unless allowed on purpose", () => {
  const env = { RAZORPAY_KEY_ID: "rzp_test_a", RAZORPAY_KEY_SECRET: "s", VERCEL_ENV: "production" };
  assert.equal(readRazorpayConfig(env), null);
  assert.equal(readRazorpayConfig({ ...env, RAZORPAY_ALLOW_TEST_MODE: "true" })?.mode, "test");
});

test("checkout signature covers order and payment", () => {
  const s = sign("order_1|pay_1", "secret");
  assert.ok(verifyCheckoutSignature("order_1", "pay_1", s, "secret"));
  assert.ok(!verifyCheckoutSignature("order_2", "pay_1", s, "secret"));
  assert.ok(!verifyCheckoutSignature("order_1", "pay_2", s, "secret"));
  assert.ok(!verifyCheckoutSignature("order_1", "pay_1", s, "other"));
  for (const bad of [undefined, null, "", "zz", s.slice(1), {}]) assert.ok(!verifyCheckoutSignature("order_1", "pay_1", bad, "secret"));
});

test("webhook signature covers the exact raw body", () => {
  const raw = '{"event":"payment.captured"}';
  assert.ok(verifyWebhookSignature(raw, sign(raw, "wh"), "wh"));
  assert.ok(!verifyWebhookSignature(`${raw} `, sign(raw, "wh"), "wh"));
  assert.ok(!verifyWebhookSignature(raw, sign(raw, ""), ""));
});

test("parses payments, refunds and events, and rejects malformed ones", () => {
  assert.equal(parsePayment(pay)?.amount, 5000);
  assert.equal(parsePayment({ ...pay, amount: "5000" }), null);
  assert.equal(parsePayment({ ...pay, status: "great" }), null);
  const r = { id: "rfnd_1", payment_id: "pay_1", amount: 100, status: "processed", notes: { refund_request: REQ } };
  assert.equal(parseRefund(r)?.requestId, REQ);
  assert.equal(parseRefund({ ...r, notes: [] })?.requestId, null);
  assert.equal(parseRefund({ ...r, notes: { refund_request: "x" } })?.requestId, null);
  const e = parseWebhook(JSON.stringify({ event: "payment.captured", payload: { payment: { entity: pay } } }));
  assert.equal(e?.payment?.id, "pay_1");
  assert.equal(parseWebhook("nope"), null);
  assert.equal(parseWebhook("[]"), null);
});

test("disputes are read from their own events only", () => {
  const entity = { id: "disp_Abc12345", payment_id: "pay_1", amount: 5000, status: "open", reason_code: "goods_not_received", respond_by: 1798000000 };
  const d = (event: string, e: unknown = entity) => parseWebhook(JSON.stringify({ event, payload: { dispute: { entity: e }, payment: { entity: pay } } }))?.dispute;
  assert.equal(d("payment.dispute.created")?.status, "open");
  assert.equal(d("payment.dispute.lost")?.status, "lost");
  assert.equal(d("payment.dispute.created")?.respondBy, new Date(1798000000_000).toISOString());
  assert.equal(d("payment.captured"), null);
  assert.equal(d("payment.dispute.created", { ...entity, amount: "5000" }), null);
  assert.equal(d("payment.dispute.created", { ...entity, id: "pay_1" }), null);
  assert.equal(d("constructor"), null);
});

const reply = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });

test("client sends server amounts with basic auth, and checks the order it gets back", async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const f = (async (url: string, init: RequestInit) => {
    seen = { url, init };
    return new Response(JSON.stringify({ id: "order_9", amount: 5000, currency: "INR" }));
  }) as unknown as typeof fetch;
  const r = await razorpayClient({ keyId: "k", keySecret: "s" }, f).createOrder({ amountPaise: 5000, receipt: "TT-1", notes: {} });
  assert.deepEqual(r, { ok: true, data: { id: "order_9" } });
  assert.equal(seen!.url, "https://api.razorpay.com/v1/orders");
  assert.equal((seen!.init.headers as Record<string, string>).Authorization, `Basic ${Buffer.from("k:s").toString("base64")}`);
  const wrong = await razorpayClient({ keyId: "k", keySecret: "s" }, f).createOrder({ amountPaise: 6000, receipt: "TT-1", notes: {} });
  assert.equal(wrong.ok, false);
});

test("refund uses the request id as its idempotency key", async () => {
  let headers: Record<string, string> = {};
  const f = (async (_: string, init: RequestInit) => {
    headers = init.headers as Record<string, string>;
    return new Response(JSON.stringify({ id: "rfnd_1", payment_id: "pay_1", amount: 100, status: "pending", notes: { refund_request: REQ } }));
  }) as unknown as typeof fetch;
  const r = await razorpayClient({ keyId: "k", keySecret: "s" }, f).refund({ paymentId: "pay_1", amountPaise: 100, requestId: REQ });
  assert.equal(r.ok && r.data.status, "pending");
  assert.equal(headers["X-Refund-Idempotency"], REQ);
});

test("only a clear refusal counts as failed; timeouts and server errors stay unknown", async () => {
  const c = (f: unknown) => razorpayClient({ keyId: "k", keySecret: "s" }, f as typeof fetch).fetchPayment("pay_1");
  const definite = async (f: unknown) => { const r = await c(f); return !r.ok && r.definite; };
  assert.equal(await definite(reply(400, { error: { description: "bad" } })), true);
  for (const s of [408, 409, 429, 500, 502]) assert.equal(await definite(reply(s, {})), false);
  assert.equal(await definite(async () => { throw new Error("timeout"); }), false);
  assert.equal(await definite(reply(200, { odd: true })), false);
});
