"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/common";
import { rateLimit } from "@/lib/rate-limit";
import { razorpayClient, verifyCheckoutSignature } from "@/lib/payments/razorpay";
import { paymentsConfig, reconcileGateway, sendRefund, settleOrder, settlePayment, type Settled } from "@/lib/payments/service";

const OFF = "Online payment isn't available right now. Your job page shows how else you can pay.";
const CHECKING = "We're still checking this payment with the bank. Don't pay again; your receipt appears here once it's confirmed.";

function refresh() {
  for (const p of ["/app", "/pro", "/admin"]) revalidatePath(p, "layout");
}

export type Checkout = { keyId: string; orderId: string; amountPaise: number; reference: string; name: string | null; phone: string | null; test: boolean };

/** Starts a checkout for whatever is due. The amount is worked out in the database, never sent by the browser. */
export async function startOnlinePayment(bookingId: string): Promise<ActionResult<Checkout>> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(bookingId).success) return fail("Unknown job.");
  const cfg = paymentsConfig();
  if (!cfg) return fail(OFF);
  if (!(await rateLimit(`pay:${a.ctx.userId}`, 15, 10 * 60_000))) return fail("Too many attempts. Wait a few minutes.");
  const db = createAdminClient();
  // userId comes from the verified session; the function refuses other people's jobs.
  const { data, error } = await db.rpc("tt_gateway_prepare_order", { p_user_id: a.ctx.userId, p_booking_id: bookingId, p_mode: cfg.mode });
  if (error) return fromDbError(error, "Could not start the payment.");
  const o = data as { id: string; gateway_order_id: string | null; amount_paise: number; reference: string; name: string | null; phone: string | null };
  let orderId = o.gateway_order_id;
  if (!orderId) {
    const made = await razorpayClient(cfg).createOrder({ amountPaise: o.amount_paise, receipt: o.reference, notes: { order: o.id } });
    const { error: e2 } = await db.rpc("tt_gateway_attach_order", { p_id: o.id, p_gateway_order_id: made.ok ? made.data.id : null });
    if (!made.ok) {
      console.error("[payments] create order", made.error);
      return fail("Could not reach the payment service. Nothing was charged. Please try again.");
    }
    if (e2) return fromDbError(e2, "Could not start the payment.");
    orderId = made.data.id;
  }
  return { ok: true, data: { keyId: cfg.keyId, orderId, amountPaise: o.amount_paise, reference: o.reference, name: o.name, phone: o.phone, test: cfg.mode === "test" } };
}

function say(s: Settled): ActionResult {
  refresh();
  if (s.state === "captured") return { ok: true, message: s.receiptNumber ? `Payment received. Receipt ${s.receiptNumber}.` : "Payment received." };
  if (s.state === "failed") return fail(`${s.error} You can try again.`);
  if (s.state === "rejected") return fail("We could not match this payment to your job. Contact support and we'll sort it out.");
  return fail(CHECKING);
}

const callbackSchema = z.object({
  orderId: z.string().regex(/^order_[A-Za-z0-9]{6,40}$/),
  paymentId: z.string().regex(/^pay_[A-Za-z0-9]{6,40}$/),
  signature: z.string().regex(/^[0-9a-f]{64}$/i),
});

/** The browser reports a finished checkout. We check the signature, then ask Razorpay itself. */
export async function confirmOnlinePayment(input: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const cfg = paymentsConfig();
  if (!cfg) return fail(CHECKING);
  const p = callbackSchema.safeParse(input);
  if (!p.success || !verifyCheckoutSignature(p.data.orderId, p.data.paymentId, p.data.signature, cfg.keySecret)) return fail("This payment could not be verified. If money left your account, it will show here once the bank confirms it.");
  try {
    const pay = await razorpayClient(cfg).fetchPayment(p.data.paymentId);
    if (!pay.ok) return fail(CHECKING);
    if (pay.data.orderId !== p.data.orderId) return fail("This payment could not be verified.");
    return say(await settlePayment(cfg, pay.data, "checkout"));
  } catch (e) {
    console.error("[payments] confirm", e instanceof Error ? e.message : e);
    return fail(CHECKING);
  }
}

/** "I paid but it isn't showing": asks Razorpay about this customer's latest order. */
export async function checkOnlinePayment(bookingId: string): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(bookingId).success) return fail("Unknown job.");
  const cfg = paymentsConfig();
  if (!cfg) return fail(OFF);
  if (!(await rateLimit(`paycheck:${a.ctx.userId}`, 10, 10 * 60_000))) return fail("Wait a few minutes before checking again.");
  // RLS: a row comes back only if the caller can see the job.
  const { data: b } = await (await createClient()).from("bookings").select("id, customer_id").eq("id", bookingId).maybeSingle();
  if (!b || (b.customer_id !== a.ctx.userId && !a.ctx.can("payments.view"))) return fail("Unknown job.");
  const { data: orders, error } = await createAdminClient().from("gateway_orders").select("gateway_order_id").eq("booking_id", b.id).eq("mode", cfg.mode)
    .in("status", ["created", "abandoned"]).not("gateway_order_id", "is", null).order("created_at", { ascending: false }).limit(3);
  if (error) return fromDbError(error);
  try {
    let last: Settled = { state: "pending" };
    for (const o of orders ?? []) {
      last = await settleOrder(cfg, o.gateway_order_id as string, "reconcile");
      if (last.state === "captured") break;
    }
    if (last.state === "pending") return fail("The bank hasn't confirmed any payment for this job yet.");
    return say(last);
  } catch (e) {
    console.error("[payments] check", e instanceof Error ? e.message : e);
    return fail(CHECKING);
  }
}

const refundSchema = z.object({
  transactionId: uuidSchema,
  amount: z.coerce.number().positive().max(10_000_000).optional(),
  reason: z.string().trim().min(3, "Give a reason").max(300),
  visitFee: z.boolean().optional().default(false),
}).refine((v) => v.visitFee || v.amount, { path: ["amount"], message: "Enter the amount" });

function sayRefund(r: Awaited<ReturnType<typeof sendRefund>>): ActionResult {
  refresh();
  if (r.state === "processed") return { ok: true, message: "Refund processed." };
  if (r.state === "failed") return fail(`Razorpay refused the refund: ${r.error}`);
  return { ok: true, message: "Refund requested. It shows as processed once Razorpay confirms it." };
}

export async function refundOnlinePayment(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["payments.refund"] });
  if (!a.ok) return fail(a.error);
  const p = refundSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const cfg = paymentsConfig();
  if (!cfg) return fail("Razorpay is not configured, so the refund can't be sent.");
  const { data, error } = await (await createClient()).rpc("request_gateway_refund", { p_transaction_id: p.data.transactionId, p_amount: p.data.amount ?? 0, p_reason: p.data.reason, p_visit_fee: p.data.visitFee });
  if (error) return fromDbError(error, "Could not start the refund.");
  try {
    return sayRefund(await sendRefund(cfg, data as { id: string; gateway_payment_id: string; amount_paise: number }));
  } catch (e) {
    console.error("[payments] refund", e instanceof Error ? e.message : e);
    return sayRefund({ state: "unknown" });
  }
}

/** Re-sends or re-checks a refund that has no final answer yet. */
export async function retryOnlineRefund(refundId: string): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["payments.refund"] });
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(refundId).success) return fail("Unknown refund.");
  const cfg = paymentsConfig();
  if (!cfg) return fail("Razorpay is not configured.");
  const { data: row, error } = await createAdminClient().from("gateway_refunds").select("id, gateway_payment_id, gateway_refund_id, amount_paise, status").eq("id", refundId).maybeSingle();
  if (error || !row) return fail("Refund not found.");
  if (!["requested", "pending"].includes(row.status)) return fail(`This refund is already ${row.status}.`);
  try {
    return sayRefund(await sendRefund(cfg, row));
  } catch (e) {
    console.error("[payments] retry refund", e instanceof Error ? e.message : e);
    return fail("Could not reach Razorpay. Try again shortly.");
  }
}

/** Staff: check open orders and refunds with Razorpay now. */
export async function reconcileNow(): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["payments.record"] });
  if (!a.ok) return fail(a.error);
  if (!(await rateLimit("reconcile", 6, 10 * 60_000))) return fail("Checked very recently. Wait a few minutes.");
  try {
    const r = await reconcileGateway(20);
    if (!r.configured) return fail("Razorpay is not configured.");
    refresh();
    return { ok: true, message: `Checked ${r.checked} open order${r.checked === 1 ? "" : "s"}: ${r.captured} paid, ${r.refunds} refunds finished${r.errors ? `, ${r.errors} need another try` : ""}.` };
  } catch (e) {
    console.error("[payments] reconcile", e instanceof Error ? e.message : e);
    return fail("Could not finish the check. Try again shortly.");
  }
}
