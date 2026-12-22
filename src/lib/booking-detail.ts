import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { BookingPriority, BookingStatus } from "@/lib/bookings";

export type AddressSnapshot = {
  label?: string;
  contact_name?: string;
  contact_phone?: string;
  line1?: string;
  line2?: string | null;
  landmark?: string | null;
  area?: string;
  city?: string;
  state?: string | null;
  pincode?: string;
};

export type ProCard = {
  id: string;
  name: string;
  photo_path: string | null;
  photo_url?: string | null;
  rating_avg: number | null;
  rating_count: number;
  jobs_completed: number;
  experience_years: number | null;
  phone: string | null;
};

export type BookingDetail = {
  id: string;
  reference: string;
  status: BookingStatus;
  priority: BookingPriority;
  source: string;
  description: string;
  category: { id: string; name: string; icon: string };
  subcategory: string | null;
  customerId: string;
  address: AddressSnapshot;
  pincode: string;
  lat: number | null;
  lng: number | null;
  preferredStart: string;
  preferredEnd: string;
  proId: string | null;
  claimedAt: string | null;
  assignedBy: string | null;
  pricingType: string;
  baseAmount: number;
  revisitOf: string | null;
  cancelReason: string | null;
  createdAt: string;
  completedAt: string | null;
  photos: { id: string; kind: string; url: string | null }[];
};

export const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

/** Photos on a booking the caller can see, with one-hour signed URLs. */
export async function signedPhotos(bookingId: string): Promise<BookingDetail["photos"]> {
  const supabase = await createClient();
  const { data: files } = await supabase.from("booking_attachments").select("id, kind, storage_path").eq("booking_id", bookingId).order("created_at");
  if (!files?.length) return [];
  const { data: signed } = await supabase.storage.from("booking-media").createSignedUrls(files.map((f) => f.storage_path), 3600);
  const urls = Object.fromEntries((signed ?? []).filter((s) => s.signedUrl).map((s) => [s.path, s.signedUrl]));
  return files.map((f) => ({ id: f.id, kind: f.kind, url: urls[f.storage_path] ?? null }));
}

/** Loads a booking the caller can see (RLS-enforced), with signed photo URLs. */
export async function getBookingDetail(id: string): Promise<BookingDetail | null> {
  const supabase = await createClient();
  const { data: b, error } = await supabase
    .from("bookings")
    .select(
      "id, reference, status, priority, source, description, customer_id, address, pincode, lat, lng, preferred_start, preferred_end, pro_id, claimed_at, assigned_by, pricing_type, base_amount, revisit_of, cancel_reason, created_at, completed_at, service_categories(id, name, icon), service_subcategories(name)",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!b) return null;
  return {
    id: b.id,
    reference: b.reference,
    status: b.status,
    priority: b.priority,
    source: b.source,
    description: b.description,
    category: one(b.service_categories as unknown as BookingDetail["category"])!,
    subcategory: one(b.service_subcategories as unknown as { name: string } | null)?.name ?? null,
    customerId: b.customer_id,
    address: (b.address ?? {}) as AddressSnapshot,
    pincode: b.pincode,
    lat: b.lat === null ? null : Number(b.lat),
    lng: b.lng === null ? null : Number(b.lng),
    preferredStart: b.preferred_start,
    preferredEnd: b.preferred_end,
    proId: b.pro_id,
    claimedAt: b.claimed_at,
    assignedBy: b.assigned_by,
    pricingType: b.pricing_type,
    baseAmount: Number(b.base_amount),
    revisitOf: b.revisit_of,
    cancelReason: b.cancel_reason,
    createdAt: b.created_at,
    completedAt: b.completed_at,
    photos: await signedPhotos(id),
  };
}

/** The Pro's public card for the customer / staff (phone only while the job is live). */
export async function getProCard(bookingId: string): Promise<ProCard | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("booking_pro_card", { p_booking_id: bookingId });
  if (error) throw new Error(error.message);
  if (!data) return null;
  const card = data as ProCard;
  card.photo_url = card.photo_path ? supabase.storage.from("pro-photos").getPublicUrl(card.photo_path).data.publicUrl : null;
  return card;
}

export type HistoryRow = { id: number; to_status: BookingStatus; event: string; note: string | null; created_at: string };

export async function getHistory(bookingId: string): Promise<HistoryRow[]> {
  const { data, error } = await (await createClient())
    .from("booking_status_history")
    .select("id, to_status, event, note, created_at")
    .eq("booking_id", bookingId)
    .order("id");
  if (error) throw new Error(error.message);
  return (data ?? []) as HistoryRow[];
}

export function addressLines(a: AddressSnapshot) {
  return [a.line1, a.line2, a.landmark ? `Near ${a.landmark}` : null, [a.area, a.city].filter(Boolean).join(", "), a.pincode]
    .filter(Boolean)
    .join("\n");
}
