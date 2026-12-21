import { requirePortal } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { fmtDate } from "@/lib/bookings";
import { todayIn } from "@/lib/utils";
import { getMyTechnician } from "@/lib/technician-jobs";
import { DAYS } from "@/lib/validation/technicians";
import { AvailabilityPicker } from "@/components/technician/job-actions";

export const metadata = { title: "Availability" };

export default async function AvailabilityPage() {
  const { membership } = await requirePortal("technician");
  const tech = await getMyTechnician(membership.society_id, membership.member_id);
  if (!tech) return <p className="text-sm text-muted-foreground">No technician profile is linked to your account.</p>;
  const supabase = createClient();
  const [{ data: settings }, { data: hours }, { data: leaves }] = await Promise.all([
    supabase.from("society_settings").select("technicians_set_own_availability").eq("society_id", membership.society_id).single(),
    supabase.from("technician_availability").select("day_of_week, start_time, end_time").eq("technician_id", tech.id).order("day_of_week").order("start_time"),
    supabase.from("technician_leaves").select("id, starts_on, ends_on, reason").eq("technician_id", tech.id).gte("ends_on", todayIn()).order("starts_on"),
  ]);
  const selfService = settings?.technicians_set_own_availability ?? false;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Availability</h1>
        <p className="mt-1 text-sm text-muted-foreground">{selfService ? "Let the office know if you can take new jobs." : "Your society office manages your status."}</p>
      </div>
      {tech.availability === "on_leave" ? (
        <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">You're marked on leave by the office.</p>
      ) : (
        <AvailabilityPicker current={tech.availability} disabled={!selfService} />
      )}
      <section>
        <h2 className="mb-2 font-semibold">Working hours</h2>
        {hours?.length ? (
          <ul className="divide-y rounded-2xl border bg-card text-sm">
            {hours.map((h, i) => (
              <li key={i} className="flex justify-between px-4 py-2.5"><span>{DAYS[h.day_of_week - 1] ?? h.day_of_week}</span><span className="tabular text-muted-foreground">{String(h.start_time).slice(0, 5)}–{String(h.end_time).slice(0, 5)}</span></li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Society working hours apply.</p>}
      </section>
      <section>
        <h2 className="mb-2 font-semibold">Upcoming leave</h2>
        {leaves?.length ? (
          <ul className="divide-y rounded-2xl border bg-card text-sm">
            {leaves.map((l) => <li key={l.id} className="px-4 py-2.5">{fmtDate(l.starts_on)}{l.ends_on !== l.starts_on ? ` – ${fmtDate(l.ends_on)}` : ""}{l.reason ? <span className="text-muted-foreground"> · {l.reason}</span> : null}</li>)}
          </ul>
        ) : <p className="text-sm text-muted-foreground">None recorded. Ask the office to add leave.</p>}
      </section>
    </div>
  );
}
