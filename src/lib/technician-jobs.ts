import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { BookingPriority, BookingStatus } from "@/lib/bookings";

export type Job = {
  assignmentId: string;
  assignmentStatus: "pending" | "accepted" | "completed";
  bookingId: string;
  reference: string;
  status: BookingStatus;
  priority: BookingPriority;
  service: string;
  icon: string;
  flat: string;
  start: string | null;
  end: string | null;
};

type Named = { name: string };
type Embed = {
  id: string; reference: string; status: BookingStatus; priority: BookingPriority;
  scheduled_start: string | null; scheduled_end: string | null;
  service_categories: { name: string; icon: string } | { name: string; icon: string }[] | null;
  apartments: { number: string; buildings: Named | Named[] } | { number: string; buildings: Named | Named[] }[] | null;
};
const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

/** The signed-in technician's record in this society (RLS: own row is visible). */
export async function getMyTechnician(societyId: string, memberId: string) {
  const { data } = await createClient()
    .from("technicians")
    .select("id, full_name, phone, availability, max_jobs_per_day")
    .eq("society_id", societyId)
    .eq("member_id", memberId)
    .is("deleted_at", null)
    .maybeSingle();
  return data;
}

/** Assignments for one technician; RLS limits rows to their own. */
export async function getMyJobs(technicianId: string, statuses: Job["assignmentStatus"][], limit = 100): Promise<Job[]> {
  const { data, error } = await createClient()
    .from("booking_assignments")
    .select("id, status, booking_id, bookings(id, reference, status, priority, scheduled_start, scheduled_end, service_categories(name, icon), apartments(number, buildings(name)))")
    .eq("technician_id", technicianId)
    .in("status", statuses)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? [])
    .map((a) => {
      const b = one(a.bookings as unknown as Embed | Embed[] | null);
      if (!b) return null;
      const cat = one(b.service_categories);
      const apt = one(b.apartments);
      return {
        assignmentId: a.id,
        assignmentStatus: a.status,
        bookingId: b.id,
        reference: b.reference,
        status: b.status,
        priority: b.priority,
        service: cat?.name ?? "",
        icon: cat?.icon ?? "wrench",
        flat: apt ? `${one(apt.buildings)?.name ?? ""} · Flat ${apt.number}` : "",
        start: b.scheduled_start,
        end: b.scheduled_end,
      } satisfies Job;
    })
    .filter((j): j is Job => j !== null)
    .sort((x, y) => (x.start ?? "9999").localeCompare(y.start ?? "9999"));
}
