import Link from "next/link";
import { MessageSquareWarning, Plus } from "lucide-react";
import { requirePortal } from "@/lib/auth/context";
import { listComplaints } from "@/lib/complaints";
import { fmtDate } from "@/lib/bookings";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { ComplaintStatusBadge } from "@/components/complaints/status";

export const metadata = { title: "Complaints" };

export default async function ResidentComplaints() {
  const { membership } = await requirePortal("resident");
  const rows = await listComplaints(membership.society_id);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Complaints</h1>
        <Button asChild size="sm"><Link href="/app/complaints/new"><Plus />New</Link></Button>
      </div>
      {rows.length ? (
        <ul className="space-y-2">
          {rows.map((c) => (
            <li key={c.id}>
              <Link href={`/app/complaints/${c.id}`} className="block rounded-2xl border bg-card p-4">
                <div className="flex items-center justify-between gap-2"><span className="truncate font-medium">{c.subject}</span><ComplaintStatusBadge status={c.status} /></div>
                <div className="mt-1 text-xs text-muted-foreground">{c.reference}{c.booking ? ` · ${c.booking.reference}` : ""} · {fmtDate(c.created_at)}</div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={<MessageSquareWarning />} title="No complaints" description="If something about a service wasn't right, let the office know." />
      )}
    </div>
  );
}
