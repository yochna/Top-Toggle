import Link from "next/link";
import { requireStaff } from "@/lib/auth/context";
import { dashboardCounts, listJobs } from "@/lib/admin";
import { PageHeader } from "@/components/ui/misc";
import { JobsTable } from "@/components/admin/jobs";
import { cn } from "@/lib/utils";

export const metadata = { title: "Jobs" };

const FILTERS = [
  ["active", "Active"],
  ["unclaimed", "Waiting for a Pro"],
  ["work_completed", "To close"],
  ["closed", "Closed"],
  ["cancelled", "Cancelled"],
  ["all", "All"],
] as const;

export default async function AdminJobs(props: { searchParams: Promise<{ status?: string }> }) {
  const searchParams = await props.searchParams;
  await requireStaff("bookings.view_all");
  const status = FILTERS.some(([k]) => k === searchParams.status) ? searchParams.status! : "active";
  const [rows, c] = await Promise.all([listJobs({ status }), dashboardCounts()]);
  return (
    <div className="space-y-5">
      <PageHeader title="Jobs" description={`Pros claim jobs from the pool. Jobs open for more than ${c.unclaimedMinutes} minutes are flagged red; assign one by hand from the job page.`} />
      <nav className="flex flex-wrap gap-1.5" aria-label="Filter">
        {FILTERS.map(([k, label]) => (
          <Link key={k} href={`/admin/jobs?status=${k}`} aria-current={status === k ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1 text-sm", status === k ? "border-primary bg-secondary font-medium" : "bg-card hover:border-primary/40")}>
            {label}
          </Link>
        ))}
      </nav>
      <JobsTable rows={rows} alertMinutes={c.unclaimedMinutes} />
    </div>
  );
}
