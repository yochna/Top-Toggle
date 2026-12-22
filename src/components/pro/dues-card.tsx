import { Clock } from "lucide-react";
import { inr } from "@/lib/bookings";
import type { MyDues } from "@/lib/dues";
import { UpiPay } from "@/components/billing/upi";
import { DuesForm } from "./dues-form";

/** Our share of visit charges the Pro collected: pay it, or see that it's being checked. */
export function DuesCard({ dues }: { dues: MyDues }) {
  if (dues.to_pay > 0 && dues.upi_id) {
    return (
      <section className="space-y-4 rounded-2xl border border-amber-200 bg-amber-50/60 p-4" aria-labelledby="dues-title">
        <div>
          <h2 id="dues-title" className="font-display text-lg font-bold">Pay {inr(dues.to_pay)} to take your next job</h2>
          <p className="mt-1 text-sm text-amber-900">
            {dues.rejected ? "We couldn't find an earlier payment, so we'll check this one before you can take new jobs." : "This is our share of the visit charge you collected. Jobs you already have aren't affected."}
          </p>
        </div>
        <div className="rounded-xl bg-card p-4"><UpiPay upiId={dues.upi_id} name={dues.name} amount={dues.to_pay} note="Visit share" /></div>
        <DuesForm />
      </section>
    );
  }
  if (dues.blocked) {
    return (
      <section className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-4 text-sm" role="status">
        <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden />
        <div><h2 className="font-medium">We&apos;re checking your {inr(dues.checking)} payment</h2><p className="mt-0.5 text-amber-900">You can take new jobs once it&apos;s confirmed. You&apos;ll get an alert.</p></div>
      </section>
    );
  }
  return null;
}
