import { requirePro } from "@/lib/auth/context";
import { listProJobs } from "@/lib/pro";
import { JobCard } from "@/components/booking/job-card";
import { EmptyState } from "@/components/ui/misc";

export const metadata = { title: "My jobs" };

export default async function ProJobs() {
  const ctx = await requirePro({ approved: true });
  const [active, past] = await Promise.all([listProJobs(ctx.pro.id, { active: true }), listProJobs(ctx.pro.id, { active: false, limit: 50 })]);
  return (
    <div className="space-y-8">
      <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">My jobs</h1>
      <section className="space-y-3">
        <h2 className="text-lg font-bold">Current</h2>
        {active.length ? <div className="space-y-2">{active.map((j) => <JobCard key={j.id} href={`/pro/jobs/${j.id}`} job={j} pro />)}</div> : <EmptyState title="No current jobs" description="Jobs you take from Open jobs appear here." />}
      </section>
      {past.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Finished</h2>
          <div className="space-y-2">{past.map((j) => <JobCard key={j.id} href={`/pro/jobs/${j.id}`} job={j} pro />)}</div>
        </section>
      )}
    </div>
  );
}
