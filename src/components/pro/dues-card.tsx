import { Clock } from "lucide-react";
import { inr } from "@/lib/bookings";
import type { MyDues } from "@/lib/dues";
import { UpiPay } from "@/components/billing/upi";
import { Details } from "@/components/ui/details";
import { DuesForm, type DueOption } from "./dues-form";

const VISITS_AHEAD = 10; // tt_due_advance() in the database

function options(dues: MyDues): DueOption[] {
  const pay = (amount: number, note: string) => <UpiPay upiId={dues.upi_id!} name={dues.name} amount={amount} note={note} />;
  return [
    ...(dues.to_pay > 0 ? [{ ahead: false, title: `Pay ${inr(dues.to_pay)}`, hint: "For your last visit", pay: pay(dues.to_pay, "Visit share") }] : []),
    ...(dues.advance > 0 ? [{ ahead: true, title: `Pay ${inr(dues.advance)}`, hint: `For ${VISITS_AHEAD} visits, pay once`, pay: pay(dues.advance, `${VISITS_AHEAD} visits`) }] : []),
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
            {dues.rejected ? "We couldn't find an earlier payment, so we'll check this one before you can take new jobs." : "This is our share of the visit charge you collected. Jobs you already have aren't affected."}
          </p>
        </div>
        <DuesForm options={options(dues)} />
        {dues.advance > 0 && <p className="text-xs text-amber-900">If you pay for {VISITS_AHEAD} visits and stop early, we return what you haven&apos;t used.</p>}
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

/** Money paid ahead, and the way to add some before a visit falls due. */
export function PaidAhead({ dues }: { dues: MyDues }) {
  return (
    <>
      {dues.balance > 0 && (
        <p className="rounded-2xl border bg-card px-4 py-3 text-sm">
          <span className="font-medium">{inr(dues.balance)} paid ahead.</span> <span className="text-muted-foreground">{dues.covers > 0 ? `Covers your next ${dues.covers === 1 ? "visit" : `${dues.covers} visits`}. ` : ""}We return what you don&apos;t use if you stop.</span>
        </p>
      )}
      {dues.to_pay <= 0 && dues.advance > 0 && dues.checking <= 0 && dues.upi_id && (
        <Details title={`Pay for ${VISITS_AHEAD} visits at once`} hint={inr(dues.advance)}><DuesForm options={options(dues)} /></Details>
      )}
    </>
  );
}
