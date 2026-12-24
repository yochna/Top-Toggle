import { Clock } from "lucide-react";
import { inr } from "@/lib/bookings";
import type { MyDues } from "@/lib/dues";
import { UpiPay } from "@/components/billing/upi";
import { DuesForm, type DueOption } from "./dues-form";

function options(dues: MyDues): DueOption[] {
  const pay = (amount: number, note: string) => <UpiPay upiId={dues.upi_id!} name={dues.name} amount={amount} note={note} />;
  return [
    ...(dues.to_pay > 0 ? [{ ahead: false, title: `Pay ${inr(dues.to_pay)}`, hint: "For your last visit", pay: pay(dues.to_pay, "Visit share") }] : []),
  ];
}

/** Our share of visit charges the Pro collected: pay it, or see that it's being checked. */
export function DuesCard({ dues }: { dues: MyDues }) {
  if (dues.to_pay > 0 && dues.upi_id) {
    return (
      <section className="space-y-4 rounded-2xl border border-amber-200 bg-amber-50/60 p-4" aria-labelledby="dues-title">
        <div>
          <h2 id="dues-title" className="font-display text-lg font-bold">Pay {inr(dues.to_pay)} to take your next job</h2>
          <p className="mt-1 text-sm text-amber-900">
            {dues.rejected ? "We couldn't find an earlier payment, so we'll check this one before you get new jobs." : "This is our share of the visit charge you collected. Jobs you already have aren't affected."}
          </p>
        </div>
        <DuesForm options={options(dues)} />
      </section>
    );
  }
  if (dues.blocked) {
    return (
      <section className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-4 text-sm" role="status">
        <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden />
        <div><h2 className="font-medium">We&apos;re checking your {inr(dues.checking)} payment</h2><p className="mt-0.5 text-amber-900">You can get new jobs once it&apos;s confirmed. You&apos;ll get an alert.</p></div>
      </section>
    );
  }
  return null;
}

/** Money a Pro paid ahead before customers started paying the visit charge to us. */
export function PaidAhead({ dues }: { dues: MyDues }) {
  return (
    <>
      {dues.balance > 0 && (
        <p className="rounded-2xl border bg-card px-4 py-3 text-sm">
          <span className="font-medium">{inr(dues.balance)} paid ahead.</span> <span className="text-muted-foreground">Customers now pay the visit charge to us, so you don&apos;t need this. Ask us to send it back.</span>
        </p>
      )}
    </>
  );
}
