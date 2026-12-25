import Link from "next/link";
import { requireStaff } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/booking-detail";
import { fmtDate, inr } from "@/lib/bookings";
import { todayIn } from "@/lib/utils";
import { paymentsConfig } from "@/lib/payments/service";
import { ReconcileButton } from "@/components/billing/reconcile-button";
import { PageHeader } from "@/components/ui/misc";
import { PaymentStatusBadge } from "@/components/billing/payments";
import { cn } from "@/lib/utils";

export const metadata = { title: "Payments" };

type Named = { name: string };
const VIEWS = [
  { key: "due", label: "Due", statuses: ["pending", "partially_paid"] },
  { key: "paid", label: "Paid", statuses: ["paid"] },
  { key: "refunded", label: "Refunded", statuses: ["refunded"] },
  { key: "all", label: "All", statuses: null },
] as const;

export default async function PaymentsPage(props: { searchParams: Promise<{ view?: string }> }) {
  const searchParams = await props.searchParams;
  const ctx = await requireStaff("payments.view");
  const mode = paymentsConfig()?.mode ?? null;
  const view = VIEWS.find((v) => v.key === searchParams.view) ?? VIEWS[0];
  const supabase = await createClient();
  let q = supabase
    .from("payments")
    .select("id, booking_id, amount_payable, amount_paid, amount_refunded, status, updated_at, bookings(reference, address, service_categories(name), pros!bookings_pro_id_fkey(full_name))")
    .order("updated_at", { ascending: false })
    .limit(500);
  if (view.statuses) q = q.in("status", view.statuses as unknown as string[]);
  const { data: monthStart, error: e0 } = await supabase.rpc("tt_local_ts", { p_date: `${todayIn().slice(0, 8)}01`, p_time: "00:00" });
  if (e0) throw new Error(e0.message);
  const [{ data, error }, due, collected, problems, surplus, disputes] = await Promise.all([
    q,
    supabase.from("payments").select("amount_payable, amount_paid").in("status", ["pending", "partially_paid"]),
    supabase.from("payment_transactions").select("amount, recorded_by_pro").eq("status", "succeeded").gte("paid_at", monthStart as string),
    supabase.from("gateway_events").select("event_id, event_type, error, received_at").not("error", "is", null).order("received_at", { ascending: false }).limit(10),
    supabase.from("gateway_payments").select("gateway_payment_id, surplus_paise, gateway_orders(booking_id)").gt("surplus_paise", 0).order("created_at", { ascending: false }).limit(10),
    supabase.from("gateway_disputes").select("gateway_dispute_id, gateway_payment_id, amount_paise, status, reason, respond_by, gateway_payments(gateway_orders(booking_id))").order("created_at", { ascending: false }).limit(20),
  ]);
  for (const r of [{ error }, due, collected, problems, surplus]) if (r.error) throw new Error(r.error.message);
  const outstanding = (due.data ?? []).reduce((s, p) => s + Number(p.amount_payable) - Number(p.amount_paid), 0);
  const month = (collected.data ?? []).reduce((s, t) => s + Number(t.amount), 0);
  const byPros = (collected.data ?? []).filter((t) => t.recorded_by_pro).reduce((s, t) => s + Number(t.amount), 0);
  const rows = (data ?? []).filter((p) => !(view.key === "due" && Number(p.amount_payable) === 0));

  return (
    <div className="space-y-5">
      <PageHeader title="Payments" description="Cash and UPI payments are recorded by the Pro. Online payments are recorded only after Razorpay confirms them. Every payment gets a numbered receipt." />
      <div className="grid gap-3 sm:grid-cols-3 lg:max-w-3xl">
        <div className="rounded-xl border bg-card p-4"><div className="text-sm text-muted-foreground">Outstanding</div><div className="mt-1 text-2xl font-semibold tabular-nums">{inr(outstanding)}</div></div>
        <div className="rounded-xl border bg-card p-4"><div className="text-sm text-muted-foreground">Collected this month</div><div className="mt-1 text-2xl font-semibold tabular-nums">{inr(month)}</div></div>
        <div className="rounded-xl border bg-card p-4"><div className="text-sm text-muted-foreground">…of which recorded by Pros</div><div className="mt-1 text-2xl font-semibold tabular-nums">{inr(byPros)}</div></div>
      </div>
      <section className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
        <p className="flex-1">
          {mode === null ? "Online payment is off. Add the Razorpay keys to turn it on." : mode === "test" ? "Online payment is in test mode. No real money moves." : "Online payment is on."}
          {mode && <span className="block text-xs text-muted-foreground">Payments with a missed webhook are checked by the scheduled worker, or check now.</span>}
        </p>
        {mode && ctx.can("payments.record") && <ReconcileButton />}
      </section>
      {(problems.data ?? []).length > 0 && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <h2 className="font-semibold">Gateway messages that weren&apos;t applied</h2>
          <ul className="mt-2 space-y-1">{(problems.data ?? []).map((e) => <li key={e.event_id}>{fmtDate(e.received_at)}, {e.event_type}, {e.error}</li>)}</ul>
        </section>
      )}
      {(disputes.data ?? []).length > 0 && (
        <section className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <h2 className="font-semibold">Payment disputes</h2>
          <p className="mt-1">A customer&apos;s bank asked for money back. Answer in the Razorpay dashboard. If a dispute is lost, record the refund on the job yourself.</p>
          <ul className="mt-2 space-y-1">{(disputes.data ?? []).map((d) => {
            const order = one(d.gateway_payments as unknown as { gateway_orders: unknown } | { gateway_orders: unknown }[] | null)?.gateway_orders;
            const booking = one(order as { booking_id: string } | { booking_id: string }[] | null)?.booking_id;
            return <li key={d.gateway_dispute_id}>{booking ? <Link className="underline" href={`/admin/jobs/${booking}`}>{inr(d.amount_paise / 100)}</Link> : inr(d.amount_paise / 100)}, {d.status.replace("_", " ")}{d.respond_by && !["won", "lost", "closed"].includes(d.status) ? `, answer by ${fmtDate(d.respond_by)}` : ""} <span>{d.gateway_payment_id}</span></li>;
          })}</ul>
        </section>
      )}
      {(surplus.data ?? []).length > 0 && (
        <section className="rounded-xl border bg-card p-4 text-sm">
          <h2 className="font-semibold">Overpaid online</h2>
          <ul className="mt-2 space-y-1">{(surplus.data ?? []).map((g) => <li key={g.gateway_payment_id}><Link className="underline" href={`/admin/jobs/${one(g.gateway_orders as unknown as { booking_id: string } | { booking_id: string }[] | null)?.booking_id}`}>{inr(g.surplus_paise / 100)} more than was due</Link> <span className="text-muted-foreground">{g.gateway_payment_id}</span></li>)}</ul>
        </section>
      )}
      <nav className="flex flex-wrap gap-1.5" aria-label="Payment views">
        {VIEWS.map((v) => (
          <Link key={v.key} href={`/admin/payments?view=${v.key}`} aria-current={v.key === view.key ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1 text-sm", v.key === view.key ? "border-primary bg-secondary font-medium" : "bg-card hover:border-primary/40")}>{v.label}</Link>
        ))}
      </nav>
      <div tabIndex={0} role="region" aria-label="Payments" className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <tr><th className="px-4 py-2.5 font-medium">Job</th><th className="px-4 py-2.5 font-medium">Area</th><th className="px-4 py-2.5 font-medium">Pro</th><th className="px-4 py-2.5 text-right font-medium">Amount</th><th className="px-4 py-2.5 text-right font-medium">Paid</th><th className="px-4 py-2.5 text-right font-medium">Balance</th><th className="px-4 py-2.5 font-medium">Status</th><th className="px-4 py-2.5 font-medium">Updated</th></tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((p) => {
              const b = one(p.bookings as unknown as { reference: string; address: { area?: string } | null; service_categories: Named | Named[] | null; pros: { full_name: string } | { full_name: string }[] | null } | null);
              const bal = Number(p.amount_payable) - Number(p.amount_paid);
              return (
                <tr key={p.id} className="hover:bg-muted/40">
                  <td className="px-4 py-2.5"><Link href={`/admin/jobs/${p.booking_id}`} className="font-medium hover:underline">{b?.reference}</Link><div className="text-xs text-muted-foreground">{b ? one(b.service_categories)?.name : ""}</div></td>
                  <td className="px-4 py-2.5">{b?.address?.area ?? ""}</td>
                  <td className="px-4 py-2.5">{b ? one(b.pros)?.full_name ?? "—" : ""}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{inr(p.amount_payable)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{inr(p.amount_paid)}</td>
                  <td className={`px-4 py-2.5 text-right tabular-nums ${bal > 0 ? "font-medium text-amber-800" : ""}`}>{inr(bal)}</td>
                  <td className="px-4 py-2.5"><PaymentStatusBadge status={p.status} payable={Number(p.amount_payable)} /></td>
                  <td className="px-4 py-2.5 text-muted-foreground">{fmtDate(p.updated_at)}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">Nothing here.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
