"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CreditCard, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { fmtDateTime, inr } from "@/lib/bookings";
import { useAction } from "@/lib/use-action";
import { checkOnlinePayment, confirmOnlinePayment, startOnlinePayment } from "@/lib/actions/payments";

export type OnlinePayments = {
  open_order: boolean;
  attempts: { status: "failed" | "captured"; amount: number; instrument: string | null; error: string | null; at: string; transaction_id: string | null; test: boolean }[];
  refunds: { id: string; status: "requested" | "pending" | "processed" | "failed"; amount: number; reason: string; at: string }[];
};

type RazorpayReply = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };
type RazorpayCtor = new (o: Record<string, unknown>) => { open: () => void; on: (e: string, cb: () => void) => void };

const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";
function loadCheckout(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error("checkout missing")));
    s.onerror = () => {
      s.remove();
      reject(new Error("checkout blocked"));
    };
    document.body.appendChild(s);
  });
}

/** Opens Razorpay's own checkout. The result it hands back is only a hint; the server verifies it. */
export function PayOnlineButton({ bookingId, due, test }: { bookingId: string; due: number; test: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const router = useRouter();

  async function pay() {
    setBusy("Opening…");
    try {
      const Razorpay = await loadCheckout();
      const r = await startOnlinePayment(bookingId);
      if (!r.ok || !r.data) {
        toast.error(r.ok ? "Could not start the payment." : r.error);
        return setBusy(null);
      }
      const o = r.data;
      let reported = false;
      new Razorpay({
        key: o.keyId,
        order_id: o.orderId,
        amount: o.amountPaise,
        currency: "INR",
        name: "Tap & Toggle",
        description: `Job ${o.reference}`,
        prefill: { name: o.name ?? undefined, contact: o.phone ?? undefined },
        theme: { color: "#176B43" },
        handler: async (res: RazorpayReply) => {
          reported = true;
          setBusy("Confirming…");
          const c = await confirmOnlinePayment({ orderId: res.razorpay_order_id, paymentId: res.razorpay_payment_id, signature: res.razorpay_signature }).catch(() => null);
          if (c?.ok) toast.success(c.message);
          else toast.warning(c?.error ?? "We couldn't check the payment just now. Don't pay again; refresh in a minute.");
          setBusy(null);
          router.refresh();
        },
        modal: {
          ondismiss: () => {
            if (reported) return;
            setBusy(null);
            router.refresh();
          },
        },
      }).open();
    } catch {
      toast.error("The payment window couldn't load. Check your connection and try again.");
      setBusy(null);
    }
  }

  return (
    <div className="space-y-1.5">
      <Button size="lg" className="w-full" loading={!!busy} onClick={pay}><CreditCard />{busy ?? `Pay ${inr(due)} online`}</Button>
      {test && <p className="text-center text-xs font-medium text-amber-800">Test mode: no real money moves.</p>}
    </div>
  );
}

export function CheckPaymentButton({ bookingId }: { bookingId: string }) {
  const { pending, run } = useAction();
  return <Button size="sm" variant="ghost" loading={pending} onClick={() => run(() => checkOnlinePayment(bookingId))}><RefreshCw />Paid but not showing? Check again</Button>;
}

const REFUND = { requested: ["Refund requested", "amber"], pending: ["Refund on its way", "amber"], processed: ["Refunded", "green"], failed: ["Refund failed", "red"] } as const;

/** Failed attempts and refund progress. Successful payments are in the ledger with their receipt. */
export function OnlineHistory({ online }: { online: OnlinePayments }) {
  const failed = online.attempts.filter((x) => x.status === "failed").slice(0, 3);
  const refunds = online.refunds.filter((r) => r.status !== "processed");
  if (!failed.length && !refunds.length) return null;
  return (
    <ul className="divide-y rounded-xl border text-sm">
      {refunds.map((r) => (
        <li key={r.id} className="flex items-center gap-3 px-3 py-2.5"><span className="flex-1">{inr(r.amount)}<span className="block text-xs text-muted-foreground">{fmtDateTime(r.at)} · {r.reason}</span></span><Badge tone={REFUND[r.status][1]}>{REFUND[r.status][0]}</Badge></li>
      ))}
      {failed.map((f, i) => (
        <li key={i} className="flex items-center gap-3 px-3 py-2.5"><span className="flex-1">{inr(f.amount)}<span className="block text-xs text-muted-foreground">{fmtDateTime(f.at)} · {f.error ?? "Did not go through"}</span></span><Badge tone="red">Failed</Badge></li>
      ))}
    </ul>
  );
}
