import Link from "next/link";
import { ClipboardList, RotateCcw } from "lucide-react";
import { requireCustomer } from "@/lib/auth/context";
import { bookAgainHref } from "@/lib/book-link";
import { JOB_FILTERS, listMyJobs, type JobFilter } from "@/lib/customer";
import { JobCard } from "@/components/booking/job-card";
import { EmptyState } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata = { title: "My bookings" };

const PAGE = 10;
const LABEL: Record<JobFilter, string> = { all: "All", active: "Active", completed: "Completed", cancelled: "Cancelled" };
const EMPTY: Record<JobFilter, string> = { all: "No bookings yet", active: "Nothing in progress", completed: "No completed bookings yet", cancelled: "No cancelled bookings" };

export default async function MyJobsPage(props: { searchParams: Promise<{ show?: string; page?: string }> }) {
  await requireCustomer();
  const q = await props.searchParams;
  const filter = JOB_FILTERS.find((f) => f === q.show) ?? "all";
  const page = Math.min(Math.max(Number.parseInt(q.page ?? "1", 10) || 1, 1), 1000);
  const { rows, total } = await listMyJobs(filter, PAGE, (page - 1) * PAGE);
  const pages = Math.max(Math.ceil(total / PAGE), 1);
  const href = (f: JobFilter, p = 1) => `/app/jobs${f === "all" && p === 1 ? "" : `?${new URLSearchParams({ ...(f !== "all" && { show: f }), ...(p > 1 && { page: String(p) }) })}`}`;
  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">My bookings</h1>
      <nav aria-label="Filter bookings" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {JOB_FILTERS.map((f) => (
          <Link key={f} href={href(f)} aria-current={f === filter ? "page" : undefined}
            className={cn("inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-medium", f === filter ? "border-transparent bg-brand-deep text-white" : "bg-card hover:border-primary/40")}>{LABEL[f]}</Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState icon={<ClipboardList />} title={EMPTY[filter]} description={filter === "all" ? "Tell us what needs repair, then follow every step here." : undefined}
          action={filter === "all" ? <Button asChild><Link href="/app/book">Book a visit</Link></Button> : <Button asChild variant="outline"><Link href="/app/jobs">See all bookings</Link></Button>} />
      ) : (
        <ul className="space-y-3.5">{rows.map((j) => {
          const past = ["closed", "cancelled"].includes(j.status);
          return (
            <li key={j.id}>
              <JobCard href={`/app/jobs/${j.id}`} job={j} detailed />
              {past && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {j.status === "closed" && !j.rating && j.pro && <Link href={`/app/jobs/${j.id}`} className="inline-flex min-h-10 items-center rounded-full bg-brand-spark/25 px-4 text-sm font-semibold text-amber-950">Rate this visit</Link>}
                  <Link href={bookAgainHref(j.id)} aria-label={`Book again: ${j.subcategory ?? j.category.name}, ${j.reference}`} className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-brand-deep hover:bg-secondary"><RotateCcw className="h-4 w-4" aria-hidden />Book again</Link>
                </div>
              )}
            </li>
          );
        })}</ul>
      )}
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm">
          {page > 1 ? <Button asChild variant="outline"><Link href={href(filter, page - 1)}>Newer</Link></Button> : <span />}
          <span className="text-muted-foreground">Page {page} of {pages}</span>
          {page < pages ? <Button asChild variant="outline"><Link href={href(filter, page + 1)}>Older</Link></Button> : <span />}
        </nav>
      )}
    </div>
  );
}
