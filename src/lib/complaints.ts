import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { ComplaintStatus } from "@/lib/validation/complaints";
import type { ComplaintEvent } from "@/components/complaints/status";

export type ComplaintRow = {
  id: string; reference: string; subject: string; status: ComplaintStatus; created_at: string; updated_at: string;
  booking: { id: string; reference: string } | null; wants_revisit: boolean;
};

const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

export async function listComplaints(societyId: string, statuses?: ComplaintStatus[]): Promise<ComplaintRow[]> {
  let q = createClient()
    .from("complaints")
    .select("id, reference, subject, status, created_at, updated_at, wants_revisit, bookings!complaints_booking_id_fkey(id, reference)")
    .eq("society_id", societyId)
    .order("updated_at", { ascending: false })
    .limit(300);
  if (statuses) q = q.in("status", statuses);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []).map((c) => ({ ...c, booking: one(c.bookings as unknown as { id: string; reference: string } | null) }));
}

export async function getComplaint(id: string) {
  const supabase = createClient();
  const { data: c } = await supabase
    .from("complaints")
    .select("id, society_id, reference, subject, description, status, resolution, resolved_at, wants_revisit, created_at, raised_by_member_id, booking_id, revisit_booking_id, technician_id, bookings!complaints_booking_id_fkey(id, reference, apartment_id, service_categories(name), apartments(number, buildings(name))), revisit:bookings!complaints_revisit_booking_id_fkey(id, reference, status)")
    .eq("id", id)
    .maybeSingle();
  if (!c) return null;
  const { data: history } = await supabase
    .from("complaint_history")
    .select("id, from_status, to_status, note, created_at, resident_visible, actor_id")
    .eq("complaint_id", id)
    .order("created_at", { ascending: false });
  type B = { id: string; reference: string; apartment_id: string; service_categories: { name: string } | { name: string }[] | null; apartments: { number: string; buildings: { name: string } | { name: string }[] } | null };
  const b = one(c.bookings as unknown as B | null);
  const apt = b ? one(b.apartments) : null;
  return {
    ...c,
    booking: b ? { id: b.id, reference: b.reference, service: one(b.service_categories)?.name ?? "", flat: apt ? `${one(apt.buildings)?.name ?? ""} · Flat ${apt.number}` : "" } : null,
    revisit: one(c.revisit as unknown as { id: string; reference: string; status: string } | null),
    history: (history ?? []) as (ComplaintEvent & { actor_id: string | null })[],
  };
}
