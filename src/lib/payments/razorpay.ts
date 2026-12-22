import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Minimal Razorpay client over the documented REST API. Pure (env and fetch are
 * passed in) so signatures, parsing and error handling can be unit tested.
 * Docs: https://razorpay.com/docs/api/ and https://razorpay.com/docs/webhooks/validate-test/
 */
export type RazorpayConfig = { keyId: string; keySecret: string; webhookSecret: string | null; mode: "test" | "live" };

/**
 * Null unless both keys are set and the key id has a known prefix. Test keys
 * are refused on the production site, where test money would otherwise mark
 * real jobs as paid; set RAZORPAY_ALLOW_TEST_MODE=true to override for a trial.
 */
export function readRazorpayConfig(env: Record<string, string | undefined>): RazorpayConfig | null {
  const keyId = env.RAZORPAY_KEY_ID?.trim();
  const keySecret = env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) return null;
  const mode = keyId.startsWith("rzp_live_") ? "live" : keyId.startsWith("rzp_test_") ? "test" : null;
  if (!mode) return null;
  if (mode === "test" && env.VERCEL_ENV === "production" && env.RAZORPAY_ALLOW_TEST_MODE !== "true") return null;
  return { keyId, keySecret, webhookSecret: env.RAZORPAY_WEBHOOK_SECRET?.trim() || null, mode };
}

function hmacMatches(message: string, secret: string, signature: unknown): boolean {
  if (typeof signature !== "string" || !/^[0-9a-f]{64}$/i.test(signature) || !secret) return false;
  return timingSafeEqual(createHmac("sha256", secret).update(message, "utf8").digest(), Buffer.from(signature, "hex"));
}

/** Checkout hands the browser a signature over "order|payment" made with the key secret. */
export const verifyCheckoutSignature = (orderId: string, paymentId: string, signature: unknown, keySecret: string) =>
  hmacMatches(`${orderId}|${paymentId}`, keySecret, signature);

/** Webhooks are signed over the raw request body with the webhook secret. */
export const verifyWebhookSignature = (rawBody: string, signature: unknown, webhookSecret: string) => hmacMatches(rawBody, webhookSecret, signature);

export type GatewayPayment = {
  id: string; orderId: string | null; amount: number; currency: string; status: "created" | "authorized" | "captured" | "refunded" | "failed"; method: string | null; error: string | null;
};
export type GatewayRefund = { id: string; paymentId: string; amount: number; status: "pending" | "processed" | "failed"; requestId: string | null };

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" && v ? v : null);

export function parsePayment(v: unknown): GatewayPayment | null {
  if (!isObj(v)) return null;
  const status = v.status as GatewayPayment["status"];
  if (!str(v.id)?.startsWith("pay_") || !Number.isInteger(v.amount) || !str(v.currency) || !["created", "authorized", "captured", "refunded", "failed"].includes(status)) return null;
  return { id: v.id as string, orderId: str(v.order_id), amount: v.amount as number, currency: v.currency as string, status, method: str(v.method), error: str(v.error_description) };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parseRefund(v: unknown): GatewayRefund | null {
  if (!isObj(v)) return null;
  const status = v.status as GatewayRefund["status"];
  if (!str(v.id)?.startsWith("rfnd_") || !str(v.payment_id) || !Number.isInteger(v.amount) || !["pending", "processed", "failed"].includes(status)) return null;
  const requestId = isObj(v.notes) ? str(v.notes.refund_request) : null;
  return { id: v.id as string, paymentId: v.payment_id as string, amount: v.amount as number, status, requestId: requestId && UUID.test(requestId) ? requestId : null };
}

export type GatewayDispute = { id: string; paymentId: string; amount: number; status: "open" | "under_review" | "action_required" | "won" | "lost" | "closed"; reason: string | null; respondBy: string | null };
const DISPUTE_EVENTS: Record<string, GatewayDispute["status"]> = {
  "payment.dispute.created": "open", "payment.dispute.under_review": "under_review", "payment.dispute.action_required": "action_required",
  "payment.dispute.won": "won", "payment.dispute.lost": "lost", "payment.dispute.closed": "closed",
};
/** The event name decides the state; the entity's own status can lag behind it. */
export function parseDispute(type: string, v: unknown): GatewayDispute | null {
  const status = Object.hasOwn(DISPUTE_EVENTS, type) ? DISPUTE_EVENTS[type] : null;
  if (!status || !isObj(v) || !str(v.id)?.startsWith("disp_") || !str(v.payment_id) || !Number.isInteger(v.amount)) return null;
  const by = typeof v.respond_by === "number" && v.respond_by > 0 ? new Date(v.respond_by * 1000).toISOString() : null;
  return { id: v.id as string, paymentId: v.payment_id as string, amount: v.amount as number, status, reason: str(v.reason_code) ?? str(v.reason_description), respondBy: by };
}

export type WebhookEvent = { type: string; payment: GatewayPayment | null; refund: GatewayRefund | null; dispute: GatewayDispute | null };
export function parseWebhook(rawBody: string): WebhookEvent | null {
  let j: unknown;
  try {
    j = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (!isObj(j) || !str(j.event)) return null;
  const payload = isObj(j.payload) ? j.payload : {};
  const entity = (k: string) => (isObj(payload[k]) ? (payload[k] as Json).entity : null);
  return { type: j.event as string, payment: parsePayment(entity("payment")), refund: parseRefund(entity("refund")), dispute: parseDispute(j.event as string, entity("dispute")) };
}

/** `definite` means Razorpay answered and refused; otherwise the outcome is unknown and must be checked. */
export type GatewayResult<T> = { ok: true; data: T } | { ok: false; error: string; definite: boolean };

export function razorpayClient(cfg: Pick<RazorpayConfig, "keyId" | "keySecret">, fetchImpl: typeof fetch = fetch) {
  const auth = `Basic ${Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString("base64")}`;

  async function call<T>(method: "GET" | "POST", path: string, parse: (v: unknown) => T | null, body?: Json, headers: Record<string, string> = {}): Promise<GatewayResult<T>> {
    try {
      const res = await fetchImpl(`https://api.razorpay.com/v1${path}`, {
        method,
        headers: { Authorization: auth, ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });
      const json: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        const e = isObj(json) && isObj(json.error) ? str(json.error.description) : null;
        return { ok: false, error: `${res.status} ${e ?? "Razorpay error"}`, definite: res.status >= 400 && res.status < 500 && ![408, 409, 429].includes(res.status) };
      }
      const data = parse(json);
      return data === null ? { ok: false, error: "Unexpected reply from Razorpay", definite: false } : { ok: true, data };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Network error", definite: false };
    }
  }

  const id = encodeURIComponent;
  return {
    /** Any signed read proves the keys work. */
    ping: () => call("GET", "/payments?count=1", (v) => (isObj(v) && Array.isArray(v.items) ? true : null)),
    createOrder: (o: { amountPaise: number; receipt: string; notes: Record<string, string> }) =>
      call("POST", "/orders", (v) => (isObj(v) && str(v.id)?.startsWith("order_") && v.amount === o.amountPaise && v.currency === "INR" ? { id: v.id as string } : null), {
        amount: o.amountPaise, currency: "INR", receipt: o.receipt.slice(0, 40), notes: o.notes,
      }),
    fetchPayment: (paymentId: string) => call("GET", `/payments/${id(paymentId)}`, parsePayment),
    capture: (p: { id: string; amount: number; currency: string }) => call("POST", `/payments/${id(p.id)}/capture`, parsePayment, { amount: p.amount, currency: p.currency }),
    orderPayments: (orderId: string) =>
      call("GET", `/orders/${id(orderId)}/payments`, (v) => (isObj(v) && Array.isArray(v.items) ? v.items.map(parsePayment).filter((p): p is GatewayPayment => p !== null) : null)),
    /** Repeating a call with the same requestId returns the first refund instead of making another. */
    refund: (r: { paymentId: string; amountPaise: number; requestId: string }) =>
      call("POST", `/payments/${id(r.paymentId)}/refund`, parseRefund, { amount: r.amountPaise, notes: { refund_request: r.requestId } }, { "X-Refund-Idempotency": r.requestId }),
    fetchRefund: (refundId: string) => call("GET", `/refunds/${id(refundId)}`, parseRefund),
  };
}
export type RazorpayClient = ReturnType<typeof razorpayClient>;
