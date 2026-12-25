import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requirePro } from "@/lib/auth/context";
import { getMyPayouts, getVisitEarnings } from "@/lib/pro";
import { getMyDues } from "@/lib/dues";
import { DuesCard, PaidAhead } from "@/components/pro/dues-card";
import { fmtDateTime, inr } from "@/lib/bookings";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/misc";

export const metadata = { title: "Visit earnings" };

const STATUS: Record<string, readonly [string, "green" | "amber" | "neutral"]> = {
  confirmed: ["Confirmed", "green"], claimed: ["Waiting for customer", "amber"], disputed: ["Being checked", "amber"], waived: ["Removed", "neutral"], refunded: ["Refunded", "neutral"],
};

const DUE = { submitted: ["Being checked", "amber"], received: ["Received", "green"], rejected: ["Not received", "red"] } as const;

export default async function EarningsPage() {
  await requirePro();
  const [e, dues, p] = await Promise.all([getVisitEarnings(100), getMyDues(), getMyPayouts()]);
  return (
    <div className="space-y-6">
      <Link href="/pro" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />Home</Link>
      <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Visit earnings</h1>
      <DuesCard dues={dues} />
      <PaidAhead dues={dues} />
      <dl className="grid grid-cols-3 divide-x rounded-2xl border bg-card text-center">
        <div className="p-3"><dt className="text-xs text-muted-foreground">We owe you</dt><dd className="font-display text-xl font-bold tabular-nums">{inr(p.owed)}</dd></div>
        <div className="p-3"><dt className="text-xs text-muted-foreground">Paid to you</dt><dd className="font-display text-xl font-bold tabular-nums">{inr(p.paid)}</dd></div>
        <div className="p-3"><dt className="text-xs text-muted-foreground">Visits</dt><dd className="font-display text-xl font-bold tabular-nums">{e.visits}</dd></div>
      </dl>
      <p className="text-sm text-muted-foreground">Customers pay the visit charge to us. You earn your share each time you enter their arrival code, and we send it to your UPI ID. Customers pay you for the work itself, and that shows on each job.</p>
      {Number(p.checking) > 0 && <p className="rounded-2xl border bg-card px-4 py-3 text-sm">{inr(Number(p.checking))} is being checked. Another Pro had already visited for that booking, so our team decides whether your visit is paid too.</p>}
      {p.rows.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Paid to you</h2>
          <ul className="divide-y rounded-2xl border bg-card text-sm">
            {p.rows.map((r) => <li key={r.id} className="flex items-center gap-3 px-4 py-3"><span className="flex-1"><span className="font-medium">UPI {r.reference}</span><span className="block text-xs text-muted-foreground">{fmtDateTime(r.paid_at)}</span></span><span className="font-medium tabular-nums">{inr(r.amount)}</span></li>)}
          </ul>
        </section>
      )}
      <h2 className="text-lg font-bold">Visits</h2>
      {e.rows.length === 0 ? <EmptyState title="No visits yet" description="Your first confirmed visit shows up here." /> : (
        <ul className="divide-y rounded-2xl border bg-card text-sm">
          {e.rows.map((r) => {
            const s = STATUS[r.status] ?? [r.status, "neutral"];
            return (
              <li key={`${r.booking_id}-${r.arrived_at}`}>
                <Link href={`/pro/jobs/${r.booking_id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50">
                  <span className="flex-1"><span className="font-medium">{r.reference}</span><span className="block text-xs text-muted-foreground">{fmtDateTime(r.arrived_at)}</span></span>
                  <Badge tone={s[1]}>{s[0]}</Badge><span className="w-14 text-right font-medium tabular-nums">{inr(r.amount)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {dues.payments.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Payments with us</h2>
          <ul className="divide-y rounded-2xl border bg-card text-sm">
            {dues.payments.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                <span className="flex-1"><span className="font-medium">{p.method === "upi" ? `UPI ${p.reference}` : "Cash"}</span><span className="block text-xs text-muted-foreground">{fmtDateTime(p.created_at)}</span></span>
                {p.kind === "refund" ? <Badge tone="neutral">Returned to you</Badge> : <Badge tone={DUE[p.status][1]}>{DUE[p.status][0]}</Badge>}<span className="w-14 text-right font-medium tabular-nums">{inr(p.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
