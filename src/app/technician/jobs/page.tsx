import Link from "next/link";
import { Briefcase } from "lucide-react";
import { requirePortal } from "@/lib/auth/context";
import { getMyJobs, getMyTechnician } from "@/lib/technician-jobs";
import { EmptyState } from "@/components/ui/misc";
import { JobCard } from "@/components/technician/job-card";

export const metadata = { title: "Jobs" };

export default async function JobsPage({ searchParams }: { searchParams: { tab?: string } }) {
  const { membership } = await requirePortal("technician");
  const tech = await getMyTechnician(membership.society_id, membership.member_id);
  const past = searchParams.tab === "done";
  const jobs = tech ? await getMyJobs(tech.id, past ? ["completed"] : ["pending", "accepted"], past ? 50 : 100) : [];
  if (past) jobs.reverse();
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Jobs</h1>
      <div className="grid grid-cols-2 rounded-xl bg-muted p-1 text-sm">
        <Link href="/technician/jobs" className={`rounded-lg py-1.5 text-center ${!past ? "bg-card font-medium shadow-sm" : "text-muted-foreground"}`}>Open</Link>
        <Link href="/technician/jobs?tab=done" className={`rounded-lg py-1.5 text-center ${past ? "bg-card font-medium shadow-sm" : "text-muted-foreground"}`}>Completed</Link>
      </div>
      {jobs.length ? (
        <div className="space-y-2">{jobs.map((j) => <JobCard key={j.assignmentId} job={j} />)}</div>
      ) : (
        <EmptyState icon={<Briefcase />} title={past ? "No completed jobs yet" : "No open jobs"} description={past ? "Closed jobs appear here." : "When the office assigns you a job, it appears here."} />
      )}
    </div>
  );
}
