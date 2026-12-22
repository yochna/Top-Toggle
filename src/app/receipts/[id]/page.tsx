import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/lib/validation/common";
import { fmtDate, fmtDateTime, inr } from "@/lib/bookings";
import { PAYMENT_METHOD_LABEL } from "@/lib/validation/billing";
import { Logo } from "@/components/brand/logo";
import { PrintButton } from "./print-button";
import type { AddressSnapshot } from "@/lib/booking-detail";

export const metadata = { title: "Receipt" };
export const dynamic = "force-dynamic";

type Receipt = {
  receipt_number: string; issued_at: string; amount: number; method: string; reference: string | null; paid_at: string; void: boolean;
  business: { name: string; email: string | null; phone: string | null; timezone: string };
  booking: { reference: string; service: string; issue: string | null; address: AddressSnapshot; completed_at: string | null };
  customer: string | null; pro: string | null; payable: number; paid_total: number; balance: number;
};

/** Printable receipt. Visible to payment staff, the job's customer and its Pro (enforced in receipt_details). */
export default async function ReceiptPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  await requireUser();
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const { data, error } = await (await createClient()).rpc("receipt_details", { p_receipt_id: params.id });
  if (error) throw new Error(error.message);
  if (!data) notFound();
  const r = data as Receipt;
  const tz = r.business.timezone;
  const where = [r.booking.address.area, r.booking.address.city].filter(Boolean).join(", ");
  return (
    <main className="mx-auto max-w-2xl px-4 py-8 print:max-w-none print:p-0">
      <div className="mb-4 flex justify-end print:hidden"><PrintButton /></div>
      <article className="relative overflow-hidden rounded-2xl border bg-card p-8 print:rounded-none print:border-0">
        {r.void && <div className="pointer-events-none absolute inset-0 flex items-center justify-center"><span className="-rotate-12 rounded-lg border-4 border-red-500 px-6 py-2 text-5xl font-bold text-red-500/70">VOID</span></div>}
        <header className="flex items-start justify-between gap-6 border-b pb-6">
          <div>
            <h1 className="font-display text-xl font-bold">{r.business.name}</h1>
            <p className="text-sm text-muted-foreground">{[r.business.phone, r.business.email].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="text-right">
            <div className="text-sm text-muted-foreground">Payment receipt</div>
            <div className="mt-1 font-semibold">{r.receipt_number}</div>
            <div className="text-sm text-muted-foreground">{fmtDateTime(r.issued_at, tz)}</div>
          </div>
        </header>
        <dl className="grid grid-cols-[140px_1fr] gap-y-2 py-6 text-sm">
          <dt className="text-muted-foreground">Received from</dt><dd>{r.customer ?? "Customer"}{where ? `, ${where}` : ""}</dd>
          <dt className="text-muted-foreground">For</dt><dd>{r.booking.service}{r.booking.issue ? ` · ${r.booking.issue}` : ""} (job {r.booking.reference})</dd>
          {r.pro && <><dt className="text-muted-foreground">Work done by</dt><dd>{r.pro}</dd></>}
          <dt className="text-muted-foreground">Paid on</dt><dd>{fmtDate(r.paid_at, tz)}</dd>
          <dt className="text-muted-foreground">Method</dt><dd>{PAYMENT_METHOD_LABEL[r.method] ?? r.method}{r.reference ? ` · Ref ${r.reference}` : ""}</dd>
        </dl>
        <div className="flex items-center justify-between rounded-xl bg-secondary px-5 py-4">
          <span className="font-medium">Amount received</span>
          <span className="text-2xl font-semibold tabular">{inr(r.amount)}</span>
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          Account for this job today: total {inr(r.payable)} · paid {inr(r.paid_total)} · balance {inr(r.balance)}
        </p>
        <footer className="mt-8 flex items-center justify-between border-t pt-4 text-xs text-muted-foreground">
          <span>Computer-generated receipt. No signature required.</span>
          <Logo className="h-5 opacity-70" />
        </footer>
      </article>
    </main>
  );
}
