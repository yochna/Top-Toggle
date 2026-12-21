import Link from "next/link";
import { MessageSquareWarning } from "lucide-react";
import { requireCustomer } from "@/lib/auth/context";
import { listComplaints } from "@/lib/complaints";
import { fmtDate } from "@/lib/bookings";
import { EmptyState } from "@/components/ui/misc";
import { ComplaintStatusBadge } from "@/components/complaints/status";

export const metadata = { title: "Complaints" };

export default async function CustomerComplaints() {
  await requireCustomer();
  const rows = await listComplaints();
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Complaints</h1>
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
        <EmptyState icon={<MessageSquareWarning />} title="No complaints" description="If a job wasn't done right, raise a complaint from the job page." />
      )}
    </div>
  );
}
