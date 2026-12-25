import Link from "next/link";
import { requireStaff } from "@/lib/auth/context";
import { listComplaints } from "@/lib/complaints";
import { fmtDate } from "@/lib/bookings";
import { PageHeader } from "@/components/ui/misc";
import { ComplaintStatusBadge } from "@/components/complaints/status";
import type { ComplaintStatus } from "@/lib/validation/complaints";
import { cn } from "@/lib/utils";

export const metadata = { title: "Complaints" };

const VIEWS: { key: string; label: string; statuses?: ComplaintStatus[] }[] = [
  { key: "active", label: "Active", statuses: ["open", "in_review", "escalated"] },
  { key: "escalated", label: "Escalated", statuses: ["escalated"] },
  { key: "closed", label: "Closed", statuses: ["resolved", "rejected"] },
  { key: "all", label: "All" },
];

export default async function AdminComplaints(props: { searchParams: Promise<{ view?: string }> }) {
  const searchParams = await props.searchParams;
  await requireStaff("complaints.view");
  const view = VIEWS.find((v) => v.key === searchParams.view) ?? VIEWS[0]!;
  const rows = await listComplaints(view.statuses);
  return (
    <div className="space-y-5">
      <PageHeader title="Complaints" description="Raised by customers about a finished job. A free revisit goes to an approved Pro once you approve it." />
      <nav className="flex flex-wrap gap-1.5" aria-label="Filter">
        {VIEWS.map((v) => (
          <Link key={v.key} href={`/admin/complaints?view=${v.key}`} aria-current={v.key === view.key ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1 text-sm", v.key === view.key ? "border-primary bg-secondary font-medium" : "bg-card hover:border-primary/40")}>{v.label}</Link>
        ))}
      </nav>
      <div tabIndex={0} role="region" aria-label="Complaints" className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <tr><th className="px-4 py-2.5 font-medium">Reference</th><th className="px-4 py-2.5 font-medium">Subject</th><th className="px-4 py-2.5 font-medium">Job</th><th className="px-4 py-2.5 font-medium">Status</th><th className="px-4 py-2.5 font-medium">Raised</th><th className="px-4 py-2.5 font-medium">Updated</th></tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((c) => (
              <tr key={c.id} className="hover:bg-muted/40">
                <td className="px-4 py-2.5"><Link href={`/admin/complaints/${c.id}`} className="font-medium hover:underline">{c.reference}</Link></td>
                <td className="max-w-xs truncate px-4 py-2.5">{c.subject}{c.wants_revisit && <span className="ml-2 text-xs text-amber-700">wants revisit</span>}</td>
                <td className="px-4 py-2.5">{c.booking ? <Link href={`/admin/jobs/${c.booking.id}`} className="hover:underline">{c.booking.reference}</Link> : "—"}</td>
                <td className="px-4 py-2.5"><ComplaintStatusBadge status={c.status} /></td>
                <td className="px-4 py-2.5 text-muted-foreground">{fmtDate(c.created_at)}</td>
                <td className="px-4 py-2.5 text-muted-foreground">{fmtDate(c.updated_at)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">No complaints here.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
