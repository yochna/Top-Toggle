import Link from "next/link";
import { requireStaff } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/booking-detail";
import { fmtDateTime, inr } from "@/lib/bookings";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { CheckPayment } from "@/components/admin/booking-review";
import { listVisitPayments } from "@/lib/admin";
import { VisitFeeDecision } from "@/components/admin/visit-fees";

export const metadata = { title: "Visit charges" };

const VIEWS = [
  { key: "attention", label: "Disputed" },
  { key: "claimed", label: "Waiting for customer" },
  { key: "confirmed", label: "Confirmed" },
  { key: "closed", label: "Removed / refunded" },
  { key: "all", label: "All" },
] as const;
const STATUS = { claimed: ["Not confirmed", "amber"], confirmed: ["Confirmed", "green"], disputed: ["Disputed", "red"], waived: ["Removed", "neutral"], refunded: ["Refunded", "neutral"] } as const;
const LOCATION: Record<string, string> = { match: "Phone was at the address", far: "Phone was far from the address", no_pin: "Address has no map pin", none: "No usable location" };
const METHOD: Record<string, string> = { code: "arrival code", customer: "customer", implied: "customer approved the work", payment: "online payment", location: "location, after 24 hours", staff: "staff" };

type Row = {
  id: string; booking_id: string; amount_paise: number; platform_paise: number; pro_paise: number; status: keyof typeof STATUS; arrived_at: string; location_check: string;
  distance_m: number | null; confirm_method: string | null; dispute_reason: string | null; resolution_note: string | null;
  bookings: { reference: string; status: string; flow: number } | { reference: string; status: string; flow: number }[] | null; pros: { full_name: string } | { full_name: string }[] | null;
};

export default async function VisitCharges(props: { searchParams: Promise<{ view?: string }> }) {
  const searchParams = await props.searchParams;
  await requireStaff("visit_fees.manage");
  const view = VIEWS.find((v) => v.key === searchParams.view)?.key ?? "attention";
  const s = await createClient();
  let q = s.from("visit_fees")
    .select("id, booking_id, amount_paise, platform_paise, pro_paise, status, arrived_at, location_check, distance_m, confirm_method, dispute_reason, resolution_note, bookings(reference, status, flow), pros(full_name)")
    .order("arrived_at", { ascending: false }).limit(300);
  if (view === "attention") q = q.or("status.eq.disputed,and(status.eq.claimed,review_alerted_at.not.is.null)");
  else if (view === "closed") q = q.in("status", ["waived", "refunded"]);
  else if (view !== "all") q = q.eq("status", view);
  const [{ data, error }, totals, toCheck] = await Promise.all([q, s.rpc("visit_fee_totals"), listVisitPayments()]);
  if (error ?? totals.error) throw new Error((error ?? totals.error)?.message);
  const rows = (data ?? []) as unknown as Row[];
  const t = totals.data as { platform: number; pros: number };

  return (
    <div className="space-y-5">
      <PageHeader title="Visit charges" description="Customers pay by UPI after you approve their request. Find each payment in your bank or UPI app before you confirm it." />
      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold">Payments to check</h2>
        {toCheck.length === 0 ? <p className="rounded-2xl border border-dashed bg-card px-5 py-8 text-center text-sm text-muted-foreground">Nothing to check.</p> : (
          <ul className="divide-y rounded-2xl border bg-card">
            {toCheck.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-4 px-5 py-4 text-sm">
                <div className="min-w-[14rem] flex-1"><p><span className="text-base font-semibold tabular-nums">{inr(p.amount)}</span> <span className="text-muted-foreground">UPI</span> <span className="select-all font-medium tabular-nums">{p.reference}</span></p><p className="mt-0.5 text-muted-foreground"><Link href={`/admin/jobs/${p.booking_id}`} className="font-medium text-foreground hover:underline">{p.booking?.reference}</Link>{p.booking?.priority === "emergency" ? ", urgent" : ""}, sent {fmtDateTime(p.submitted_at)}{p.proof_url && <>. <a href={p.proof_url} target="_blank" rel="noreferrer" className="font-medium text-brand-deep underline underline-offset-4">Screenshot</a></>}</p></div>
                <CheckPayment payment={p} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <div><h2 className="font-display text-lg font-bold">Visits made</h2><p className="text-sm text-muted-foreground">Each charge counts once the Pro&apos;s arrival is confirmed.</p></div>
      <div className="grid max-w-md grid-cols-2 gap-3">
          <div className="rounded-xl border bg-card p-4"><div className="text-sm text-muted-foreground">Platform share</div><div className="mt-1 text-2xl font-semibold tabular-nums">{inr(t.platform)}</div></div>
          <div className="rounded-xl border bg-card p-4"><div className="text-sm text-muted-foreground">Pros&apos; share</div><div className="mt-1 text-2xl font-semibold tabular-nums">{inr(t.pros)}</div></div>
      </div>
      <nav className="flex flex-wrap gap-1.5" aria-label="Visit charge views">
        {VIEWS.map((v) => (
          <Link key={v.key} href={`/admin/visit-charges?view=${v.key}`} aria-current={v.key === view ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1 text-sm", v.key === view ? "border-primary bg-secondary font-medium" : "bg-card hover:border-primary/40")}>{v.label}</Link>
        ))}
      </nav>
      {rows.length === 0 ? <p className="rounded-xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground">{view === "attention" ? "Nothing needs a decision." : "Nothing here."}</p> : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const b = one(r.bookings);
            return (
              <li key={r.id} className="flex flex-wrap items-start gap-4 rounded-xl border bg-card p-4">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="flex flex-wrap items-center gap-2"><Link href={`/admin/jobs/${r.booking_id}`} className="font-medium hover:underline">{b?.reference}</Link><Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge><span className="text-muted-foreground">{one(r.pros)?.full_name}</span></p>
                  <p className="mt-1 text-muted-foreground">Arrived {fmtDateTime(r.arrived_at)}. {LOCATION[r.location_check]}{r.distance_m !== null ? ` (${r.distance_m < 1000 ? `${r.distance_m} m` : `${(r.distance_m / 1000).toFixed(1)} km`})` : ""}{r.confirm_method ? `. Confirmed by ${METHOD[r.confirm_method] ?? r.confirm_method}` : ""}</p>
                  {r.dispute_reason && <p className="mt-2">Customer: &ldquo;{r.dispute_reason}&rdquo;</p>}
                  {r.resolution_note && <p className="mt-1 text-muted-foreground">Decision: {r.resolution_note}</p>}
                </div>
                <p className="text-right text-sm tabular-nums"><span className="font-semibold">{inr(r.amount_paise / 100)}</span><span className="block text-xs text-muted-foreground">platform {inr(r.platform_paise / 100)}, Pro {inr(r.pro_paise / 100)}</span></p>
                {["claimed", "disputed", "confirmed"].includes(r.status) && <VisitFeeDecision feeId={r.id} status={r.status} canReopen={b?.status === "arrived" && b.flow === 1} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
