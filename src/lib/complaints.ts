import "server-only";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/booking-detail";
import type { ComplaintStatus } from "@/lib/validation/complaints";
import type { ComplaintEvent } from "@/components/complaints/status";

export type ComplaintRow = {
  id: string; reference: string; subject: string; status: ComplaintStatus; created_at: string; updated_at: string;
  booking: { id: string; reference: string } | null; wants_revisit: boolean;
};

/** Complaints the caller can see (RLS: own, or complaints.view). */
export async function listComplaints(statuses?: ComplaintStatus[]): Promise<ComplaintRow[]> {
  let q = (await createClient())
    .from("complaints")
    .select("id, reference, subject, status, created_at, updated_at, wants_revisit, bookings!complaints_booking_id_fkey(id, reference)")
    .order("updated_at", { ascending: false })
    .limit(300);
  if (statuses) q = q.in("status", statuses);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []).map((c) => ({ ...c, booking: one(c.bookings as unknown as { id: string; reference: string } | null) }));
}

export async function getComplaint(id: string) {
  const supabase = await createClient();
  const { data: c, error } = await supabase
    .from("complaints")
    .select("id, reference, subject, description, status, resolution, resolved_at, wants_revisit, created_at, customer_id, pro_id, booking_id, revisit_booking_id, bookings!complaints_booking_id_fkey(id, reference, address, service_categories(name)), revisit:bookings!complaints_revisit_booking_id_fkey(id, reference, status)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!c) return null;
  const { data: history } = await supabase
    .from("complaint_history")
    .select("id, from_status, to_status, note, created_at, customer_visible, actor_id")
    .eq("complaint_id", id)
    .order("created_at", { ascending: false });
  type B = { id: string; reference: string; address: { area?: string; city?: string } | null; service_categories: { name: string } | { name: string }[] | null };
  const b = one(c.bookings as unknown as B | null);
  return {
    ...c,
    booking: b ? { id: b.id, reference: b.reference, service: one(b.service_categories)?.name ?? "", area: [b.address?.area, b.address?.city].filter(Boolean).join(", ") } : null,
    revisit: one(c.revisit as unknown as { id: string; reference: string; status: string } | null),
    history: (history ?? []) as (ComplaintEvent & { actor_id: string | null })[],
  };
}
