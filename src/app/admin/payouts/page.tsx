import Link from "next/link";
import { requireStaff } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { listExtraShares, listPayables } from "@/lib/admin";
import { one } from "@/lib/booking-detail";
import { fmtDate, fmtDateTime, inr } from "@/lib/bookings";
import { isTestUpi } from "@/lib/upi";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { ExtraShare, RecordPayout } from "@/components/admin/booking-review";

export const metadata = { title: "Payouts to Pros" };

export default async function Payouts() {
  await requireStaff("visit_fees.manage");
  const s = await createClient();
  const [pros, extra, past] = await Promise.all([listPayables(), listExtraShares(), s.from("pro_payouts").select("id, pro_id, amount_paise, reference, paid_at, pros(full_name)").order("paid_at", { ascending: false }).limit(100)]);
  if (past.error) throw new Error(past.error.message);
  const owed = pros.filter((p) => p.owed > 0);
  const total = (k: "owed" | "paid") => pros.reduce((n, p) => n + Number(p[k]), 0);
  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader title="Payouts to Pros" description="Customers pay the visit charge to you. Each confirmed arrival earns the Pro their share, which you send them here." actions={<Link href="/admin/dues" className="text-sm font-medium text-brand-deep underline underline-offset-4">Older dues from Pros</Link>} />
      <dl className="grid max-w-md grid-cols-2 gap-3">
        {([["To pay", total("owed")], ["Paid so far", total("paid")]] as const).map(([k, v]) => <div key={k} className="rounded-2xl border bg-card p-4"><dt className="text-sm text-muted-foreground">{k}</dt><dd className="mt-1 font-display text-2xl font-bold tabular-nums">{inr(v)}</dd></div>)}
      </dl>
      {extra.length > 0 && (
        <section className="space-y-3">
          <div><h2 className="font-display text-lg font-bold">Second Pro on one booking</h2><p className="mt-0.5 text-sm text-muted-foreground">A job was taken back after the first Pro came. The first Pro keeps their share, and the customer isn&apos;t charged again. Paying the second Pro too comes out of your part.</p></div>
          <ul className="divide-y rounded-2xl border bg-card text-sm">
            {extra.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                <div className="min-w-0 flex-1 basis-56"><p className="font-semibold">{x.pro}</p><p className="text-muted-foreground"><Link href={`/admin/jobs/${x.booking_id}`} className="underline underline-offset-4">{x.reference}</Link>, after {x.first_pro}</p>{x.reason && <p className="mt-1 break-words text-muted-foreground">{x.reason}</p>}</div>
                <ExtraShare id={x.id} pro={x.pro} amount={inr(x.amount)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold">To pay now</h2>
        {owed.length ? (
          <ul className="divide-y rounded-2xl border bg-card text-sm">
            {owed.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                <div className="min-w-0 flex-1"><Link href={`/admin/pros/${p.id}`} className="font-semibold hover:underline">{p.name}</Link><p className="text-muted-foreground">{p.upi_id ? <>UPI <span className="select-all text-foreground">{p.upi_id}</span></> : <>No UPI ID yet. Call <a className="underline" href={`tel:${p.phone}`}>{p.phone}</a></>}{isTestUpi(p.upi_id) && " (test ID, can't be paid)"}</p>{p.last_paid_at && <p className="text-xs text-muted-foreground">Last paid {fmtDate(p.last_paid_at)}</p>}</div>
                <span className="text-base font-semibold tabular-nums">{inr(p.owed)}</span>
                <RecordPayout proId={p.id} name={p.name} owed={Number(p.owed)} upi={p.upi_id} />
              </li>
            ))}
          </ul>
        ) : <EmptyState title="Nobody is waiting for money" description="A Pro shows up here after a customer's arrival code is confirmed." />}
      </section>
      {!!past.data?.length && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold">Sent</h2>
          <ul className="divide-y rounded-2xl border bg-card text-sm">
            {past.data.map((r) => <li key={r.id} className="flex items-center gap-3 px-5 py-3"><span className="min-w-0 flex-1"><span className="font-medium">{one(r.pros as unknown as { full_name: string })?.full_name}</span><span className="block text-muted-foreground">UPI <span className="select-all">{r.reference}</span>, {fmtDateTime(r.paid_at)}</span></span><span className="font-semibold tabular-nums">{inr(r.amount_paise / 100)}</span></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
