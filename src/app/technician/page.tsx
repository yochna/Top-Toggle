import Link from "next/link";
import { Briefcase } from "lucide-react";
import { requirePortal } from "@/lib/auth/context";
import { todayIn } from "@/lib/utils";
import { getMyJobs, getMyTechnician } from "@/lib/technician-jobs";
import { AVAILABILITY_LABEL, type Availability } from "@/lib/validation/technicians";
import { EmptyState } from "@/components/ui/misc";
import { JobCard } from "@/components/technician/job-card";

export const metadata = { title: "Today" };

export default async function TechnicianHome() {
  const { ctx, membership } = await requirePortal("technician");
  const tech = await getMyTechnician(membership.society_id, membership.member_id);
  const first = (tech?.full_name ?? ctx.profile?.full_name ?? "").split(" ")[0];
  if (!tech) {
    return <EmptyState icon={<Briefcase />} title="No technician profile" description="Your society office hasn't linked a technician profile to your account yet." />;
  }
  const jobs = await getMyJobs(tech.id, ["pending", "accepted"]);
  const today = todayIn();
  const pending = jobs.filter((j) => j.assignmentStatus === "pending");
  const accepted = jobs.filter((j) => j.assignmentStatus === "accepted");
  const todays = accepted.filter((j) => !j.start || todayIn(undefined, new Date(j.start)) <= today);
  const later = accepted.filter((j) => !todays.includes(j));
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Hello{first ? `, ${first}` : ""}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          You're <Link href="/technician/availability" className="font-medium text-foreground underline">{AVAILABILITY_LABEL[tech.availability as Availability]}</Link>
          {" · "}{todays.length} job{todays.length === 1 ? "" : "s"} today
        </p>
      </div>
      {pending.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Waiting for your answer</h2>
          <div className="space-y-2">{pending.map((j) => <JobCard key={j.assignmentId} job={j} />)}</div>
        </section>
      )}
      <section>
        <h2 className="mb-2 font-semibold">Today</h2>
        {todays.length ? <div className="space-y-2">{todays.map((j) => <JobCard key={j.assignmentId} job={j} />)}</div> : <p className="text-sm text-muted-foreground">Nothing scheduled for today.</p>}
      </section>
      {later.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Coming up</h2>
          <div className="space-y-2">{later.map((j) => <JobCard key={j.assignmentId} job={j} />)}</div>
        </section>
      )}
    </div>
  );
}
