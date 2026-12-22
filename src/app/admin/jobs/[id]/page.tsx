import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { logPrivateView } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/context";
import { addressLines, getBookingDetail, getHistory, getProCard } from "@/lib/booking-detail";
import { getCustomerSummary, getInternalNotes, suggestPros } from "@/lib/admin";
import { uuidSchema } from "@/lib/validation/common";
import { fmtDateTime, fmtWindow, inr, priceLine } from "@/lib/bookings";
import { getVisitFee } from "@/lib/visit-fee";
import { getEstimates, getLedger, getOnlinePayments, getReview } from "@/lib/billing";
import { Icon } from "@/components/icons";
import { PriorityBadge, StatusBadge, Timeline } from "@/components/booking/status";
import { EstimateDecision, EstimateView } from "@/components/billing/estimate";
import { PaymentPanel } from "@/components/billing/payments";
import { Stars } from "@/components/billing/review";
import { AssignPanel, NoteForm, StaffCancel } from "@/components/admin/jobs";

export const metadata = { title: "Job" };

function Card({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border bg-card p-4 ${className ?? ""}`}>
      <h2 className="mb-3 font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export default async function AdminJob(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await requireStaff("bookings.view_all");
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const b = await getBookingDetail(params.id);
  if (!b) notFound();
  await logPrivateView("job", b.id);
  const active = !["closed", "cancelled"].includes(b.status);
  const canAssign = ctx.can("bookings.assign") && ["open", "assigned"].includes(b.status);
  const [history, pro, customer, notes, suggestions, estimates, ledger, review, fee, online] = await Promise.all([
    getHistory(b.id),
    b.proId ? getProCard(b.id) : Promise.resolve(null),
    getCustomerSummary(b.customerId),
    ctx.can("notes.manage") ? getInternalNotes(b.id) : Promise.resolve([]),
    canAssign ? suggestPros(b.id) : Promise.resolve([]),
    getEstimates(b.id),
    ctx.can("payments.view") ? getLedger(b.id, { notes: true }) : Promise.resolve(null),
    b.status === "closed" ? getReview(b.id) : Promise.resolve(null),
    getVisitFee(b.id),
    ctx.can("payments.view") ? getOnlinePayments(b.id) : Promise.resolve(null),
  ]);
  const pending = estimates.find((e) => e.status === "pending");
  const shown = estimates.filter((e) => e.status !== "superseded");

  return (
    <div className="space-y-6">
      <Link href="/admin/jobs" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" />Jobs</Link>
      <header className="flex flex-wrap items-start gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-mint text-brand-deep"><Icon name={b.category.icon} className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">{b.subcategory ?? b.category.name} <span className="font-normal text-muted-foreground">{b.reference}</span></h1>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <StatusBadge status={b.status} /><PriorityBadge priority={b.priority} />
            <span>{b.category.name} · posted {fmtDateTime(b.createdAt)}{b.claimedAt ? ` · ${b.assignedBy ? "assigned" : "claimed"} ${fmtDateTime(b.claimedAt)}` : ""}</span>
          </div>
        </div>
        {active && ctx.can("bookings.manage") && <StaffCancel bookingId={b.id} />}
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Card title="Details">
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div><dt className="text-muted-foreground">Window</dt><dd>{b.priority === "emergency" ? "As soon as possible" : fmtWindow(b.preferredStart, b.preferredEnd)}</dd></div>
              <div><dt className="text-muted-foreground">Price</dt><dd>{priceLine({ pricing_type: b.pricingType, base_amount: b.baseAmount })}</dd></div>
              <div><dt className="text-muted-foreground">Customer</dt><dd>{customer?.full_name ?? "—"}<span className="block text-muted-foreground">{[b.address.contact_phone, customer?.email].filter(Boolean).join(" · ")}</span></dd></div>
              <div><dt className="text-muted-foreground">Address</dt><dd className="whitespace-pre-line">{addressLines(b.address)}{b.lat !== null ? "\n(pinned on map)" : ""}</dd></div>
              <div className="sm:col-span-2"><dt className="text-muted-foreground">Problem</dt><dd className="whitespace-pre-wrap">{b.description}</dd></div>
              {b.cancelReason && <div className="sm:col-span-2"><dt className="text-muted-foreground">Cancelled</dt><dd>{b.cancelReason}</dd></div>}
              {fee && <div><dt className="text-muted-foreground">Visit charge</dt><dd>{inr(fee.amount)} · {fee.status.replace("_", " ")}{fee.arrived_at ? ` · arrived ${fmtDateTime(fee.arrived_at)}` : ""}{ctx.can("visit_fees.manage") && fee.status !== "not_due" && <> · <Link className="underline" href="/admin/visit-charges?view=all">details</Link></>}</dd></div>}
              {b.revisitOf && <div><dt className="text-muted-foreground">Revisit of</dt><dd><Link className="underline" href={`/admin/jobs/${b.revisitOf}`}>earlier job</Link></dd></div>}
            </dl>
            {b.photos.length > 0 && (
              <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-6">
                {b.photos.map((p) => p.url ? (
                  <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="relative aspect-square overflow-hidden rounded-lg border">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt={`${p.kind} photo`} className="h-full w-full object-cover" />
                    <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] text-white">{p.kind}</span>
                  </a>
                ) : null)}
              </div>
            )}
          </Card>

          {shown.length > 0 && (
            <Card title="Estimates">
              <div className="space-y-3">
                {shown.map((e) => <EstimateView key={e.id} estimate={e} />)}
                {pending && ctx.can("bookings.manage") && <EstimateDecision estimateId={pending.id} office />}
              </div>
            </Card>
          )}

          {ctx.can("payments.view") && (["work_completed", "closed", "awaiting_approval", "in_progress"].includes(b.status) || (b.status === "cancelled" && ledger)) && (
            <PaymentPanel bookingId={b.id} ledger={ledger} canRecord={ctx.can("payments.record")} canRefund={ctx.can("payments.refund")} closed={b.status === "closed"} online={online}
              visitCharge={ctx.can("visit_fees.manage") && fee && ["confirmed", "disputed"].includes(fee.status) ? fee.amount : null} />
          )}

          {review && <Card title="Review"><div className="flex items-center gap-2 text-sm"><Stars rating={review.rating} />{review.comment && <span>&ldquo;{review.comment}&rdquo;</span>}</div></Card>}

          <Card title="Timeline"><Timeline items={[...history].reverse()} /></Card>
        </div>

        <div className="space-y-6">
          <Card title="Pro">
            {pro ? (
              <div className="text-sm">
                <Link href={`/admin/pros/${pro.id}`} className="font-medium hover:underline">{pro.name}</Link>
                <p className="text-muted-foreground">{pro.phone ?? ""}{pro.rating_avg !== null ? ` · ★ ${Number(pro.rating_avg).toFixed(1)}` : ""} · {pro.jobs_completed} jobs</p>
              </div>
            ) : <p className="text-sm text-muted-foreground">{b.status === "open" ? "Waiting in the pool. Any matching Pro on duty can take it." : "None."}</p>}
            {canAssign && <div className="mt-4 border-t pt-4"><AssignPanel bookingId={b.id} suggestions={suggestions} currentProId={b.proId} /></div>}
          </Card>
          {ctx.can("notes.manage") && (
            <Card title="Internal notes">
              <NoteForm bookingId={b.id} />
              <ul className="mt-3 space-y-2 text-sm">
                {notes.map((n) => <li key={n.id} className="rounded-lg bg-muted/50 p-2.5"><p className="whitespace-pre-wrap">{n.body}</p><p className="mt-1 text-xs text-muted-foreground">{n.author} · {fmtDateTime(n.created_at)}</p></li>)}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
