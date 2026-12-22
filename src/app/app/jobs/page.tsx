import Link from "next/link";
import { ClipboardList, RotateCcw } from "lucide-react";
import { requireCustomer } from "@/lib/auth/context";
import { bookAgainHref } from "@/lib/book-link";
import { listMyJobs } from "@/lib/customer";
import { JobCard } from "@/components/booking/job-card";
import { EmptyState } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";

export const metadata = { title: "My jobs" };

export default async function MyJobsPage() {
  await requireCustomer();
  const [active, past] = await Promise.all([listMyJobs({ active: true }), listMyJobs({ active: false, limit: 50 })]);
  return (
    <div className="space-y-8">
      <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">My jobs</h1>
      {!active.length && !past.length ? (
        <EmptyState icon={<ClipboardList />} title="No jobs yet" description="Tell us what needs repair, then follow it here." action={<Button asChild><Link href="/app/book">What needs repair?</Link></Button>} />
      ) : (
        <>
          <section>
            <h2 className="mb-3 text-sm font-medium text-muted-foreground">Active</h2>
            {active.length ? <ul className="space-y-2.5">{active.map((j) => <li key={j.id}><JobCard href={`/app/jobs/${j.id}`} job={j} /></li>)}</ul> : <p className="text-sm text-muted-foreground">Nothing in progress.</p>}
          </section>
          {past.length > 0 && (
            <section>
              <h2 className="mb-3 text-sm font-medium text-muted-foreground">Past</h2>
              <ul className="space-y-2.5">{past.map((j) => (
                <li key={j.id} className="space-y-1">
                  <JobCard href={`/app/jobs/${j.id}`} job={j} />
                  <Link href={bookAgainHref(j.id)} aria-label={`Book again: ${j.subcategory ?? j.category.name}, ${j.reference}`} className="ml-2 inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-brand-deep hover:bg-secondary"><RotateCcw className="h-4 w-4" aria-hidden />Book again</Link>
                </li>
              ))}</ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
