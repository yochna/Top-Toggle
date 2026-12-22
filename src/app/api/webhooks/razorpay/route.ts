import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { deliverAlertsSoon } from "@/lib/push/worker";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseWebhook, verifyWebhookSignature } from "@/lib/payments/razorpay";
import { paymentsConfig, recordRefundResult, settlePayment } from "@/lib/payments/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_BODY = 256 * 1024;

/**
 * Razorpay webhook. Nothing is read from the body until its signature checks
 * out. Each event is handled once; a 5xx makes Razorpay deliver it again.
 */
export async function POST(req: Request) {
  const cfg = paymentsConfig();
  if (!cfg?.webhookSecret) return NextResponse.json({ error: "not configured" }, { status: 503 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return NextResponse.json({ error: "too large" }, { status: 413 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "too large" }, { status: 413 });
  if (!verifyWebhookSignature(raw, req.headers.get("x-razorpay-signature"), cfg.webhookSecret)) return NextResponse.json({ error: "bad signature" }, { status: 401 });
  const event = parseWebhook(raw);
  if (!event) return NextResponse.json({ error: "bad payload" }, { status: 400 });

  // The event-id header is not covered by the signature, so key on the signed body as well.
  const digest = createHash("sha256").update(raw).digest("hex").slice(0, 32);
  const eventId = `${(req.headers.get("x-razorpay-event-id") ?? "none").slice(0, 100)}:${digest}`;
  const db = createAdminClient();
  const { data: fresh, error } = await db.rpc("tt_gateway_event_begin", { p_event_id: eventId, p_type: event.type });
  if (error) return NextResponse.json({ error: "try again" }, { status: 500 });
  if (!fresh) return NextResponse.json({ ok: true, repeat: true });
  deliverAlertsSoon();

  const finish = (e: string | null) => db.rpc("tt_gateway_event_finish", { p_event_id: eventId, p_error: e });
  try {
    if (["payment.authorized", "payment.captured", "payment.failed", "order.paid"].includes(event.type) && event.payment) {
      const s = await settlePayment(cfg, event.payment, "webhook");
      if (s.state === "rejected") {
        // Signed but not ours, or it doesn't match the order. Kept for staff to look at; a retry won't help.
        console.error("[webhooks/razorpay] not applied", event.type, event.payment.id, s.error);
        await finish(`${event.payment.id}: ${s.error}`);
        return NextResponse.json({ ok: true, applied: false });
      }
    } else if (["refund.created", "refund.processed", "refund.failed"].includes(event.type) && event.refund) {
      try {
        await recordRefundResult(null, event.refund);
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (code !== "22023") throw e; // includes "unknown payment": its capture may still be on the way
        await finish(`${event.refund.id}: ${(e as Error).message}`);
        return NextResponse.json({ ok: true, applied: false });
      }
    } else if (event.type.startsWith("payment.dispute.")) {
      if (!event.dispute) {
        await finish("dispute event could not be read");
        return NextResponse.json({ ok: true, applied: false });
      }
      const d = event.dispute;
      const { error: de } = await db.rpc("tt_gateway_dispute", {
        p_dispute_id: d.id, p_payment_id: d.paymentId, p_amount_paise: d.amount, p_status: d.status, p_reason: d.reason, p_respond_by: d.respondBy,
      });
      if (de) throw new Error(`${d.id}: ${de.message}`); // "unknown payment" included: its capture may still be on the way
    }
    await finish(null);
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[webhooks/razorpay]", event.type, msg);
    await finish(msg);
    return NextResponse.json({ error: "try again" }, { status: 500 });
  }
}
