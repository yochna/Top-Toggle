import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { BookingPriority, BookingStatus } from "@/lib/bookings";

export type BookingDetail = {
  id: string;
  societyId: string;
  reference: string;
  status: BookingStatus;
  priority: BookingPriority;
  source: string;
  description: string;
  category: { id: string; name: string; icon: string };
  subcategory: string | null;
  apartment: { id: string; label: string };
  residentMemberId: string;
  preferredStart: string | null;
  preferredEnd: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  technician: { id: string; name: string; phone: string } | null;
  pricingType: string;
  baseAmount: number;
  cancelReason: string | null;
  createdAt: string;
  completedAt: string | null;
  photos: { id: string; kind: string; url: string | null }[];
};

type Named = { name: string };
const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

/** Loads a booking the caller can see (RLS-enforced), with signed photo URLs. */
export async function getBookingDetail(id: string): Promise<BookingDetail | null> {
  const supabase = createClient();
  const { data: b } = await supabase
    .from("bookings")
    .select(
      "id, society_id, reference, status, priority, source, description, resident_member_id, preferred_start, preferred_end, scheduled_start, scheduled_end, pricing_type, base_amount, cancel_reason, created_at, completed_at, technician_id, service_categories(id, name, icon), service_subcategories(name), apartments(id, number, buildings(name))",
    )
    .eq("id", id)
    .maybeSingle();
  if (!b) return null;
  const [{ data: tech }, { data: files }] = await Promise.all([
    b.technician_id ? supabase.from("technicians").select("id, full_name, phone").eq("id", b.technician_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("booking_attachments").select("id, kind, storage_path").eq("booking_id", id).order("created_at"),
  ]);
  let urls: Record<string, string> = {};
  if (files?.length) {
    const { data: signed } = await supabase.storage.from("booking-media").createSignedUrls(files.map((f) => f.storage_path), 3600);
    urls = Object.fromEntries((signed ?? []).filter((s) => s.signedUrl).map((s) => [s.path, s.signedUrl]));
  }
  const cat = one(b.service_categories as unknown as { id: string; name: string; icon: string } | null)!;
  const apt = one(b.apartments as unknown as { id: string; number: string; buildings: Named | Named[] } | null);
  return {
    id: b.id,
    societyId: b.society_id,
    reference: b.reference,
    status: b.status,
    priority: b.priority,
    source: b.source,
    description: b.description,
    category: cat,
    subcategory: one(b.service_subcategories as unknown as Named | null)?.name ?? null,
    apartment: { id: apt?.id ?? "", label: apt ? `${one(apt.buildings)?.name ?? ""} · Flat ${apt.number}` : "" },
    residentMemberId: b.resident_member_id,
    preferredStart: b.preferred_start,
    preferredEnd: b.preferred_end,
    scheduledStart: b.scheduled_start,
    scheduledEnd: b.scheduled_end,
    technician: tech ? { id: tech.id, name: tech.full_name, phone: tech.phone } : null,
    pricingType: b.pricing_type,
    baseAmount: Number(b.base_amount),
    cancelReason: b.cancel_reason,
    createdAt: b.created_at,
    completedAt: b.completed_at,
    photos: (files ?? []).map((f) => ({ id: f.id, kind: f.kind, url: urls[f.storage_path] ?? null })),
  };
}
