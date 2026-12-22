import "server-only";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { razorpayClient, readRazorpayConfig, type GatewayPayment, type GatewayRefund, type RazorpayConfig } from "./razorpay";

/** Online payment needs the gateway keys and the service key that records verified results. */
export function paymentsConfig(): RazorpayConfig | null {
  return hasServiceRole() ? readRazorpayConfig(process.env) : null;
}

export type Settled =
  | { state: "captured"; receiptId: string | null; receiptNumber?: string }
  | { state: "failed"; error: string }
  | { state: "pending" }
  /** The order is not ours, or the amount/currency/mode does not match it. Never recorded as paid. */
  | { state: "rejected"; error: string };

/**
 * Records what Razorpay says about a payment. Callers must have got `p` from a
 * signed webhook or from Razorpay's API, never from the browser. Safe to repeat.
 */
export async function settlePayment(cfg: RazorpayConfig, p: GatewayPayment, source: "checkout" | "webhook" | "reconcile"): Promise<Settled> {
  if (!p.orderId) return { state: "rejected", error: "payment has no order" };
  const db = createAdminClient();
  let pay = p;
  if (pay.status === "authorized") {
    // Held but not taken. Webhooks can arrive late, so look at the current state first.
    const rz = razorpayClient(cfg);
    const now = await rz.fetchPayment(p.id);
    if (!now.ok) throw new Error(`fetch payment: ${now.error}`);
    pay = now.data;
    if (pay.status === "authorized") {
      const { data: order } = await db.from("gateway_orders").select("amount_paise").eq("gateway_order_id", pay.orderId ?? "").maybeSingle();
      if (!order || order.amount_paise !== pay.amount || pay.currency !== "INR") return { state: "rejected", error: "payment does not match an order" };
      const done = await rz.capture(pay);
      if (!done.ok) throw new Error(`capture: ${done.error}`);
      pay = done.data;
    }
  }
  if (pay.status === "failed") {
    const error = pay.error ?? "The payment did not go through.";
    const r = await db.rpc("tt_gateway_fail", { p_gateway_order_id: pay.orderId, p_gateway_payment_id: pay.id, p_amount_paise: pay.amount, p_instrument: pay.method, p_error: error, p_source: source });
    if (r.error) throw new Error(r.error.message);
    return { state: "failed", error };
  }
  // "refunded" was captured first; the capture still belongs in the books and the refund is recorded separately.
  if (pay.status !== "captured" && pay.status !== "refunded") return { state: "pending" };
  const { data, error } = await db.rpc("tt_gateway_capture", {
    p_gateway_order_id: pay.orderId, p_gateway_payment_id: pay.id, p_amount_paise: pay.amount, p_currency: pay.currency,
    p_instrument: pay.method, p_mode: cfg.mode, p_source: source,
  });
  if (error) {
    if (error.code === "P0002" || error.code === "22023") return { state: "rejected", error: error.message };
    throw new Error(error.message);
  }
  const r = data as { receipt_id: string | null; receipt_number?: string };
  return { state: "captured", receiptId: r.receipt_id, receiptNumber: r.receipt_number };
}

/** Looks at every payment on an order; a capture wins over earlier failures. */
export async function settleOrder(cfg: RazorpayConfig, gatewayOrderId: string, source: "checkout" | "reconcile"): Promise<Settled> {
  const r = await razorpayClient(cfg).orderPayments(gatewayOrderId);
  if (!r.ok) throw new Error(`order payments: ${r.error}`);
  let out: Settled = { state: "pending" };
  for (const p of r.data) {
    const s = await settlePayment(cfg, { ...p, orderId: p.orderId ?? gatewayOrderId }, source);
    if (s.state === "captured" || out.state !== "captured") out = s;
  }
  return out;
}

export async function recordRefundResult(requestId: string | null, r: GatewayRefund) {
  const { error } = await createAdminClient().rpc("tt_gateway_refund_result", {
    p_id: requestId ?? r.requestId, p_gateway_refund_id: r.id, p_gateway_payment_id: r.paymentId, p_amount_paise: r.amount, p_status: r.status, p_error: null,
  });
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
}

type RefundRow = { id: string; gateway_payment_id: string; gateway_refund_id?: string | null; amount_paise: number };
/** Sends (or re-sends) one refund request. The row id is the idempotency key, so a repeat cannot pay out twice. */
export async function sendRefund(cfg: RazorpayConfig, row: RefundRow): Promise<{ state: "pending" | "processed" | "failed" | "unknown"; error?: string }> {
  const rz = razorpayClient(cfg);
  const res = row.gateway_refund_id ? await rz.fetchRefund(row.gateway_refund_id) : await rz.refund({ paymentId: row.gateway_payment_id, amountPaise: row.amount_paise, requestId: row.id });
  if (!res.ok) {
    if (!res.definite || row.gateway_refund_id) return { state: "unknown", error: res.error };
    const { error } = await createAdminClient().rpc("tt_gateway_refund_result", {
      p_id: row.id, p_gateway_refund_id: null, p_gateway_payment_id: null, p_amount_paise: null, p_status: "failed", p_error: res.error,
    });
    if (error) throw new Error(error.message);
    return { state: "failed", error: res.error };
  }
  await recordRefundResult(row.id, res.data);
  return { state: res.data.status };
}

/** Catches payments and refunds whose webhook never arrived. Run from the scheduled worker. */
export async function reconcileGateway(limit = 20) {
  const cfg = paymentsConfig();
  if (!cfg) return { configured: false as const };
  const db = createAdminClient();
  let captured = 0, refunds = 0, errors = 0;
  const { data: orders, error } = await db.rpc("tt_gateway_orders_to_check", { p_mode: cfg.mode, p_limit: limit });
  if (error) throw new Error(error.message);
  for (const o of (orders ?? []) as { gateway_order_id: string }[]) {
    try {
      const s = await settleOrder(cfg, o.gateway_order_id, "reconcile");
      if (s.state === "captured") captured++;
      if (s.state === "rejected") errors++;
    } catch (e) {
      errors++;
      console.error("[payments/reconcile] order", o.gateway_order_id, e instanceof Error ? e.message : e);
    }
  }
  const { data: open, error: e2 } = await db
    .from("gateway_refunds")
    .select("id, gateway_payment_id, gateway_refund_id, amount_paise, gateway_payments!inner(gateway_orders!inner(mode))")
    .in("status", ["requested", "pending"])
    .eq("gateway_payments.gateway_orders.mode", cfg.mode)
    .lt("created_at", new Date(Date.now() - 5 * 60_000).toISOString())
    .order("updated_at")
    .limit(limit);
  if (e2) throw new Error(e2.message);
  for (const r of (open ?? []) as unknown as RefundRow[]) {
    try {
      if ((await sendRefund(cfg, r)).state === "processed") refunds++;
    } catch (e) {
      errors++;
      console.error("[payments/reconcile] refund", r.id, e instanceof Error ? e.message : e);
    }
  }
  return { configured: true as const, mode: cfg.mode, checked: orders?.length ?? 0, captured, refunds, errors };
}
