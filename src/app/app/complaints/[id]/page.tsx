import Link from "next/link";
import { daysSince } from "@/lib/utils";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireCustomer } from "@/lib/auth/context";
import { getComplaint } from "@/lib/complaints";
import { uuidSchema } from "@/lib/validation/common";
import { ComplaintStatusBadge, ComplaintTimeline } from "@/components/complaints/status";
import { CustomerComplaintReply } from "@/components/complaints/forms";

export const metadata = { title: "Complaint" };

export default async function CustomerComplaint(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  await requireCustomer();
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const c = await getComplaint(params.id);
  if (!c) notFound();
  const canReopen = !!c.resolved_at && daysSince(c.resolved_at) < 14;
  return (
    <div className="space-y-5 pb-6">
      <Link href="/app/complaints" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />Complaints</Link>
      <header>
        <h1 className="font-display text-xl font-bold leading-tight">{c.subject}</h1>
        <div className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">{c.reference}<ComplaintStatusBadge status={c.status} /></div>
      </header>
      {c.resolution && <div className="rounded-2xl bg-secondary px-4 py-3 text-sm"><div className="font-medium">Outcome</div>{c.resolution}</div>}
      <dl className="divide-y rounded-2xl border bg-card text-sm">
        {c.booking && <div className="flex gap-4 px-4 py-3"><dt className="w-20 shrink-0 text-muted-foreground">Job</dt><dd><Link href={`/app/jobs/${c.booking.id}`} className="underline">{c.booking.reference}</Link> · {c.booking.service}</dd></div>}
        {c.revisit && <div className="flex gap-4 px-4 py-3"><dt className="w-20 shrink-0 text-muted-foreground">Revisit</dt><dd><Link href={`/app/jobs/${c.revisit.id}`} className="underline">{c.revisit.reference}</Link> (free)</dd></div>}
        <div className="flex gap-4 px-4 py-3"><dt className="w-20 shrink-0 text-muted-foreground">Details</dt><dd className="whitespace-pre-wrap break-words">{c.description}</dd></div>
      </dl>
      <CustomerComplaintReply complaintId={c.id} status={c.status} canReopen={canReopen} />
      <section><h2 className="mb-3 font-display font-bold">Updates</h2><ComplaintTimeline items={c.history} /></section>
    </div>
  );
}
