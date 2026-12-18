import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { getAdminSupabaseClient } from "@/lib/supabase/server";
import { amountMatches, isUuid, makeInvoiceNo } from "@/lib/security/helpers";

/**
 * Razorpay Webhook Handler
 * Reference: BLUEPRINT.md Section 8 & Section 19.2
 * "payment.captured webhook is the only way Job.status becomes Paid in automated flow"
 */
export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const webhookSignature = req.headers.get("x-razorpay-signature");
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

    // 1. Mandatory Razorpay Webhook Signature Verification
    if (!webhookSecret) {
      console.error("❌ RAZORPAY_WEBHOOK_SECRET environment variable is missing.");
      return NextResponse.json(
        { error: "Webhook secret is not configured on the server" },
        { status: 500 }
      );
    }

    if (!webhookSignature) {
      console.warn("⚠️ Razorpay webhook rejected: missing x-razorpay-signature header");
      return NextResponse.json(
        { error: "Missing x-razorpay-signature header" },
        { status: 400 }
      );
    }

    const expectedSignature = crypto
      .createHmac("sha256", webhookSecret)
      .update(rawBody)
      .digest("hex");

    const isSignatureValid =
      expectedSignature.length === webhookSignature.length &&
      crypto.timingSafeEqual(
        Buffer.from(expectedSignature, "utf8"),
        Buffer.from(webhookSignature, "utf8")
      );

    if (!isSignatureValid) {
      console.warn("⚠️ Razorpay webhook rejected: invalid signature");
      return NextResponse.json(
        { error: "Invalid webhook signature" },
        { status: 400 }
      );
    }

    const event = JSON.parse(rawBody);
    const eventType = event.event;

    // 2. Handle payment.captured or order.paid
    if (eventType === "payment.captured" || eventType === "order.paid") {
      const paymentEntity = event.payload?.payment?.entity || {};
      const orderEntity = event.payload?.order?.entity || {};

      // Job ID passed in notes during order/link creation
      const jobId =
        paymentEntity.notes?.job_id ||
        orderEntity.notes?.job_id ||
        paymentEntity.notes?.jobId;

      const amount = (paymentEntity.amount || 0) / 100; // Razorpay amounts in paise
      const razorpayPaymentId = paymentEntity.id;
      const razorpayOrderId = paymentEntity.order_id || orderEntity.id;
      const method = paymentEntity.method === "upi" ? "UPI" : "Razorpay";

      if (!isUuid(jobId) || !razorpayPaymentId || !(amount > 0)) {
        // Signed but unusable (no job reference). Acknowledge so Razorpay stops retrying; log for follow-up.
        console.warn("Razorpay webhook ignored: missing/invalid job id, payment id or amount", {
          eventType,
          razorpayPaymentId,
        });
        return NextResponse.json({ received: true, ignored: true });
      }

      const supabase = getAdminSupabaseClient();

      // Idempotency: Razorpay retries, and sends BOTH payment.captured and order.paid
      // for one payment. A payment id may be recorded once (unique index backs this up).
      const { data: already } = await (supabase.from("payment") as any)
        .select("id")
        .eq("razorpay_payment_id", razorpayPaymentId)
        .maybeSingle();
      if (already) return NextResponse.json({ received: true, duplicate: true });

      const { data: job, error: jobError } = await (supabase.from("job") as any)
        .select("id, status, final_amount, estimate_amount, parts_amount, handling_fee")
        .eq("id", jobId)
        .maybeSingle();
      if (jobError) {
        console.error("Razorpay webhook: job lookup failed:", jobError.message);
        return NextResponse.json({ error: "Temporary failure" }, { status: 500 }); // Razorpay will retry
      }

      if (!job) {
        // payment.job_id is NOT NULL, so this cannot be stored. Acknowledge (retrying will not help) and make noise.
        console.error(
          `⚠️ Razorpay payment ${razorpayPaymentId} (₹${amount}) references unknown job ${jobId} — reconcile/refund manually.`
        );
        return NextResponse.json({ received: true, ignored: true });
      }

      // What this job should have cost, if we know.
      let expected: number | null = null;
      if (job?.final_amount != null && Number(job.final_amount) > 0) {
        expected = Number(job.final_amount);
      } else if (job?.estimate_amount != null && Number(job.estimate_amount) > 0) {
        expected =
          Number(job.estimate_amount) + Number(job.parts_amount || 0) + Number(job.handling_fee || 0);
      }

      const terminal = ["Paid", "Closed", "Cancelled"].includes(String(job?.status));
      const verified = !terminal && amountMatches(amount, expected);

      // Always record the money that arrived. Only a verified payment is "completed" and moves the job.
      const note = terminal
        ? `NEEDS REVIEW: job already ${job.status}`
        : expected === null
        ? "NEEDS REVIEW: no expected amount on job to verify against"
        : verified
        ? `Webhook automated capture: ${eventType}`
        : `NEEDS REVIEW: amount mismatch (paid ₹${amount}, expected ₹${expected})`;

      const { error: insertError } = await (supabase.from("payment") as any).insert({
        job_id: jobId,
        amount,
        method,
        status: verified ? "completed" : "captured",
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: razorpayPaymentId,
        invoice_no: makeInvoiceNo(),
        notes: note,
      });

      if (insertError) {
        if ((insertError as any).code === "23505") {
          return NextResponse.json({ received: true, duplicate: true }); // lost a race with a parallel delivery
        }
        console.error("Razorpay webhook: payment insert failed:", insertError.message);
        return NextResponse.json({ error: "Temporary failure" }, { status: 500 }); // Razorpay will retry
      }

      if (verified) {
        const { error: updateError } = await (supabase.from("job") as any)
          .update({ status: "Paid", final_amount: amount })
          .eq("id", jobId);
        if (updateError) {
          console.error("Razorpay webhook: job update failed:", updateError.message);
          return NextResponse.json({ error: "Temporary failure" }, { status: 500 });
        }
        console.log(`✅ Job ${jobId} transitioned to 'Paid' via verified Razorpay webhook.`);
      } else {
        console.error(`⚠️ Razorpay payment ${razorpayPaymentId} recorded but NOT applied: ${note}`);
      }
    }

    return NextResponse.json({ received: true });
  } catch (err: any) {
    console.error("Error processing Razorpay webhook:", err);
    return NextResponse.json({ error: "Webhook handling failed" }, { status: 400 });
  }
}
