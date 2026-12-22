import Link from "next/link";
import { requireStaff } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/booking-detail";
import { fmtDate, fmtDateTime, inr } from "@/lib/bookings";
import { getPlatformDues } from "@/lib/dues";
import { PageHeader } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { isTestUpi } from "@/lib/upi";
import { RecordDueCash, RefundBalance, ReviewDue } from "@/components/admin/dues";

export const metadata = { title: "Dues from Pros" };

type Payment = { id: string; kind?: "payment" | "refund"; pro_id: string; amount_paise: number; method: string; reference: string | null; status: "submitted" | "received" | "rejected"; created_at: string; pros: { full_name: string } | { full_name: string }[] | null };
const STATUS = { submitted: ["Check it", "amber"], received: ["Received", "green"], rejected: ["Not received", "red"] } as const;

export default async function DuesPage() {
  const ctx = await requireStaff("visit_fees.manage");
  const dues = await getPlatformDues();
  if (!dues) return <PageHeader title="Dues from Pros" description="Waiting for the database update. Run the latest migration, then refresh this page." />;
  const s = await createClient();
  const cols = "*, pros(full_name)"; // "kind" arrives with migration 20261231000800
  const [open, past, settings] = await Promise.all([
    s.from("pro_due_payments").select(cols).eq("status", "submitted").order("created_at").limit(300),
    s.from("pro_due_payments").select(cols).neq("status", "submitted").order("created_at", { ascending: false }).limit(50),
    s.from("app_settings").select("business_upi_id").single(),
  ]);
  const err = open.error ?? past.error ?? settings.error;
  if (err) throw new Error(err.message);
  const owing = dues.filter((d) => d.owed > 0);
  const ahead = dues.filter((d) => Number(d.balance ?? 0) > 0);
  const sum = (k: "owed" | "checking" | "received") => dues.reduce((n, d) => n + Number(d[k]), 0);

  const list = (rows: Payment[]) => (
    <ul className="divide-y rounded-xl border bg-card text-sm">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2"><Link href={`/admin/pros/${r.pro_id}`} className="font-medium hover:underline">{one(r.pros)?.full_name}</Link>{r.kind === "refund" ? <Badge tone="neutral">Returned to Pro</Badge> : <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge>}</p>
            <p className="mt-0.5 text-muted-foreground">{r.method === "upi" ? <>UPI <span className="select-all tabular-nums text-foreground">{r.reference}</span></> : "Cash"} · {fmtDateTime(r.created_at)}</p>
          </div>
          <span className="font-semibold tabular-nums">{r.kind === "refund" && "−"}{inr(r.amount_paise / 100)}</span>
          {r.method === "upi" && r.kind !== "refund" && <ReviewDue id={r.id} status={r.status} />}
        </li>
      ))}
    </ul>
  );

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader title="Dues from Pros" description="Your share of visit charges that Pros collected in cash or by UPI. A Pro with an unpaid due can't take new jobs." />
      {!settings.data?.business_upi_id && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Dues are off until your business UPI ID is saved. {ctx.can("settings.manage") ? <Link href="/admin/settings" className="font-medium underline underline-offset-4">Add it in Settings</Link> : "Ask an administrator to add it in Settings."}
        </p>
      )}
      {isTestUpi(settings.data?.business_upi_id) && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Your business UPI ID, {settings.data?.business_upi_id}, is a test ID. Pros can&apos;t pay it. Save your real one in Settings before you open to customers.</p>}
      <dl className="grid max-w-xl grid-cols-3 gap-3">
        {([["Unpaid", sum("owed")], ["To check", sum("checking")], ["Received", sum("received")]] as const).map(([k, v]) => (
          <div key={k} className="rounded-xl border bg-card p-4"><dt className="text-sm text-muted-foreground">{k}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{inr(v)}</dd></div>
        ))}
      </dl>
      <section className="space-y-3">
        <div><h2 className="font-semibold">Payments to check</h2><p className="text-sm text-muted-foreground">Find each number in your bank or UPI app, then say whether the money arrived.</p></div>
        {open.data?.length ? list(open.data as unknown as Payment[]) : <p className="rounded-xl border border-dashed bg-card px-4 py-6 text-center text-sm text-muted-foreground">Nothing to check.</p>}
      </section>
      <section className="space-y-3">
        <h2 className="font-semibold">Unpaid</h2>
        {owing.length ? (
          <ul className="divide-y rounded-xl border bg-card text-sm">
            {owing.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1"><Link href={`/admin/pros/${d.id}`} className="font-medium hover:underline">{d.name}</Link><p className="mt-0.5 text-muted-foreground"><a href={`tel:${d.phone}`} className="underline-offset-4 hover:underline">{d.phone}</a>{d.last_visit_at ? ` · last visit ${fmtDate(d.last_visit_at)}` : ""}</p></div>
                <span className="font-semibold tabular-nums">{inr(d.owed)}</span>
                <RecordDueCash proId={d.id} name={d.name} owed={Number(d.owed)} max={Number(d.owed) + Number(d.advance ?? 0)} />
              </li>
            ))}
          </ul>
        ) : <p className="rounded-xl border border-dashed bg-card px-4 py-6 text-center text-sm text-muted-foreground">No Pro owes you anything.</p>}
      </section>
      {ahead.length > 0 && (
        <section className="space-y-3">
          <div><h2 className="font-semibold">Paid ahead</h2><p className="text-sm text-muted-foreground">Not earned yet: each visit takes your share from it. Return what&apos;s left if a Pro stops working with you.</p></div>
          <ul className="divide-y rounded-xl border bg-card text-sm">
            {ahead.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Link href={`/admin/pros/${d.id}`} className="min-w-0 flex-1 font-medium hover:underline">{d.name}</Link>
                <span className="font-semibold tabular-nums">{inr(Number(d.balance))} left</span>
                <RefundBalance proId={d.id} name={d.name} balance={Number(d.balance)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!past.data?.length && <section className="space-y-3"><h2 className="font-semibold">Checked</h2>{list(past.data as unknown as Payment[])}</section>}
    </div>
  );
}
