import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireStaff } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { getComplaint } from "@/lib/complaints";
import { uuidSchema } from "@/lib/validation/common";
import { fmtDateTime } from "@/lib/bookings";
import { todayIn } from "@/lib/utils";
import { ComplaintStatusBadge, ComplaintTimeline } from "@/components/complaints/status";
import { OfficeComplaintActions, RevisitDialog } from "@/components/complaints/forms";
import type { SlotRow } from "@/lib/actions/bookings";

export const metadata = { title: "Complaint" };

export default async function AdminComplaint(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await requireStaff("complaints.view");
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const c = await getComplaint(params.id);
  if (!c) notFound();
  const supabase = await createClient();
  const canManage = ctx.can("complaints.manage");
  const active = ["open", "in_review", "escalated"].includes(c.status);
  const canRevisit = canManage && active && !!c.booking && !c.revisit;
  const [{ data: customer }, { data: slots }, { data: pro }] = await Promise.all([
    supabase.from("profiles").select("full_name, phone, email").eq("id", c.customer_id).maybeSingle(),
    canRevisit ? supabase.rpc("booking_slots", { p_from: todayIn(), p_days: 14 }) : Promise.resolve({ data: [] }),
    c.pro_id ? supabase.from("pros").select("id, full_name").eq("id", c.pro_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const ids = Array.from(new Set(c.history.map((h) => h.actor_id).filter(Boolean))) as string[];
  const { data: people } = ids.length ? await supabase.from("profiles").select("id, full_name").in("id", ids) : { data: [] };
  const items = c.history.map((h) => ({ ...h, actor: people?.find((p) => p.id === h.actor_id)?.full_name ?? null }));

  return (
    <div className="space-y-6">
      <Link href="/admin/complaints" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" />Complaints</Link>
      <header>
        <h1 className="text-2xl font-bold">{c.subject}</h1>
        <div className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">{c.reference}<ComplaintStatusBadge status={c.status} />· raised {fmtDateTime(c.created_at)}</div>
      </header>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          <dl className="divide-y rounded-xl border bg-card text-sm">
            <Row label="Customer">{customer ? [customer.full_name, customer.phone, customer.email].filter(Boolean).join(" · ") : "—"}</Row>
            {c.booking && <Row label="Job"><Link href={`/admin/jobs/${c.booking.id}`} className="underline">{c.booking.reference}</Link> · {c.booking.service} · {c.booking.area}</Row>}
            {pro && <Row label="Pro"><Link href={`/admin/pros/${pro.id}`} className="underline">{pro.full_name}</Link></Row>}
            <Row label="Revisit">{c.revisit ? <Link href={`/admin/jobs/${c.revisit.id}`} className="underline">{c.revisit.reference} ({c.revisit.status.replace("_", " ")})</Link> : c.wants_revisit ? <span className="text-amber-700">Customer asked for a revisit</span> : "—"}</Row>
            <Row label="Details"><span className="whitespace-pre-wrap break-words">{c.description}</span></Row>
            {c.resolution && <Row label="Outcome">{c.resolution}</Row>}
          </dl>
          <section><h2 className="mb-3 font-semibold">History</h2><ComplaintTimeline items={items} /></section>
        </div>
        {canManage && (
          <aside className="space-y-4">
            <section className="rounded-xl border bg-card p-4"><h2 className="mb-3 font-semibold">Update</h2><OfficeComplaintActions complaintId={c.id} status={c.status} /></section>
            {canRevisit && <RevisitDialog complaintId={c.id} slots={(slots ?? []) as SlotRow[]} />}
          </aside>
        )}
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex gap-4 px-4 py-3"><dt className="w-24 shrink-0 text-muted-foreground">{label}</dt><dd className="min-w-0 flex-1">{children}</dd></div>;
}
