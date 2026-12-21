import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requirePortal } from "@/lib/auth/context";
import { getComplaint } from "@/lib/complaints";
import { uuidSchema } from "@/lib/validation/common";
import { ComplaintStatusBadge, ComplaintTimeline } from "@/components/complaints/status";
import { ResidentComplaintReply } from "@/components/complaints/forms";

export const metadata = { title: "Complaint" };

export default async function ResidentComplaint({ params }: { params: { id: string } }) {
  await requirePortal("resident");
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const c = await getComplaint(params.id);
  if (!c) notFound();
  const canReopen = !!c.resolved_at && Date.now() - new Date(c.resolved_at).getTime() < 14 * 86400_000;
  return (
    <div className="space-y-5 pb-6">
      <Link href="/app/complaints" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />Complaints</Link>
      <header>
        <h1 className="text-xl font-semibold leading-tight">{c.subject}</h1>
        <div className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">{c.reference}<ComplaintStatusBadge status={c.status} /></div>
      </header>
      {c.resolution && <div className="rounded-2xl bg-secondary px-4 py-3 text-sm"><div className="font-medium">Outcome</div>{c.resolution}</div>}
      <dl className="divide-y rounded-2xl border bg-card text-sm">
        {c.booking && <div className="flex gap-4 px-4 py-3"><dt className="w-24 shrink-0 text-muted-foreground">Request</dt><dd><Link href={`/app/requests/${c.booking.id}`} className="underline">{c.booking.reference}</Link> · {c.booking.service}</dd></div>}
        {c.revisit && <div className="flex gap-4 px-4 py-3"><dt className="w-24 shrink-0 text-muted-foreground">Revisit</dt><dd><Link href={`/app/requests/${c.revisit.id}`} className="underline">{c.revisit.reference}</Link> (free)</dd></div>}
        <div className="flex gap-4 px-4 py-3"><dt className="w-24 shrink-0 text-muted-foreground">Details</dt><dd className="whitespace-pre-wrap break-words">{c.description}</dd></div>
      </dl>
      <ResidentComplaintReply complaintId={c.id} status={c.status} canReopen={canReopen} />
      <section><h2 className="mb-3 font-semibold">Updates</h2><ComplaintTimeline items={c.history} /></section>
    </div>
  );
}
