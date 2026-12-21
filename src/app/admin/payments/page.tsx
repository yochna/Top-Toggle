import Link from "next/link";
import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { fmtDate, inr } from "@/lib/bookings";
import { todayIn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/misc";
import { PaymentStatusBadge } from "@/components/billing/payments";

export const metadata = { title: "Payments" };

type Named = { name: string };
const one = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? x[0] ?? null : x);
const VIEWS = [
  { key: "due", label: "Due", statuses: ["pending", "partially_paid"] },
  { key: "paid", label: "Paid", statuses: ["paid"] },
  { key: "refunded", label: "Refunded", statuses: ["refunded"] },
  { key: "all", label: "All", statuses: null },
] as const;

export default async function PaymentsPage({ searchParams }: { searchParams: { view?: string } }) {
  const { membership } = await requirePermission("admin", "payments.view");
  const sid = membership.society_id;
  const view = VIEWS.find((v) => v.key === searchParams.view) ?? VIEWS[0];
  const supabase = createClient();
  let q = supabase
    .from("payments")
    .select("id, booking_id, amount_payable, amount_paid, amount_refunded, status, updated_at, bookings(reference, status, service_categories(name), apartments(number, buildings(name)))")
    .eq("society_id", sid)
    .order("updated_at", { ascending: false })
    .limit(500);
  if (view.statuses) q = q.in("status", view.statuses as unknown as string[]);
  const { data: soc } = await supabase.from("societies").select("timezone").eq("id", sid).single();
  const { data: monthStart } = await supabase.rpc("tt_local_ts", { p_society_id: sid, p_date: `${todayIn(soc?.timezone ?? undefined).slice(0, 8)}01`, p_time: "00:00" });
  const [{ data, error }, { data: due }, { data: collected }] = await Promise.all([
    q,
    supabase.from("payments").select("amount_payable, amount_paid").eq("society_id", sid).in("status", ["pending", "partially_paid"]),
    supabase.from("payment_transactions").select("amount").eq("society_id", sid).eq("status", "succeeded").gte("paid_at", monthStart as string),
  ]);
  if (error) throw new Error(error.message);
  const outstanding = (due ?? []).reduce((s, p) => s + Number(p.amount_payable) - Number(p.amount_paid), 0);
  const month = (collected ?? []).reduce((s, t) => s + Number(t.amount), 0);
  const rows = (data ?? []).filter((p) => !(view.key === "due" && Number(p.amount_payable) === 0));

  return (
    <>
      <PageHeader title="Payments" description="Amounts due and collected. Payments are recorded by the office; online payment is not enabled." />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:max-w-xl">
        <div className="rounded-xl border bg-card p-4"><div className="text-sm text-muted-foreground">Outstanding</div><div className="mt-1 text-2xl font-semibold tabular">{inr(outstanding)}</div></div>
        <div className="rounded-xl border bg-card p-4"><div className="text-sm text-muted-foreground">Collected this month</div><div className="mt-1 text-2xl font-semibold tabular">{inr(month)}</div></div>
      </div>
      <nav className="mb-4 flex gap-1 text-sm" aria-label="Payment views">
        {VIEWS.map((v) => (
          <Link key={v.key} href={`/admin/payments?view=${v.key}`} aria-current={v.key === view.key ? "page" : undefined}
            className={`rounded-full px-3 py-1.5 ${v.key === view.key ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-muted"}`}>{v.label}</Link>
        ))}
      </nav>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr><th className="px-4 py-2.5">Request</th><th className="px-4 py-2.5">Flat</th><th className="px-4 py-2.5 text-right">Amount</th><th className="px-4 py-2.5 text-right">Paid</th><th className="px-4 py-2.5 text-right">Balance</th><th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5">Updated</th></tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((p) => {
              const b = one(p.bookings as unknown as { reference: string; service_categories: Named | Named[]; apartments: { number: string; buildings: Named | Named[] } | null } | null);
              const apt = b ? one(b.apartments) : null;
              const bal = Number(p.amount_payable) - Number(p.amount_paid);
              return (
                <tr key={p.id} className="hover:bg-muted/40">
                  <td className="px-4 py-2.5"><Link href={`/admin/bookings/${p.booking_id}`} className="font-medium underline-offset-2 hover:underline">{b?.reference}</Link><div className="text-xs text-muted-foreground">{b ? one(b.service_categories)?.name : ""}</div></td>
                  <td className="px-4 py-2.5">{apt ? `${one(apt.buildings)?.name} ${apt.number}` : ""}</td>
                  <td className="px-4 py-2.5 text-right tabular">{inr(p.amount_payable)}</td>
                  <td className="px-4 py-2.5 text-right tabular">{inr(p.amount_paid)}</td>
                  <td className={`px-4 py-2.5 text-right tabular ${bal > 0 ? "font-medium text-amber-800" : ""}`}>{inr(bal)}</td>
                  <td className="px-4 py-2.5"><PaymentStatusBadge status={p.status} payable={Number(p.amount_payable)} /></td>
                  <td className="px-4 py-2.5 text-muted-foreground">{fmtDate(p.updated_at)}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">Nothing here.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
