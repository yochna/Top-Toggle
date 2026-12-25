import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { BookingPriority, BookingStatus, Progress, StageKey, VisitPaymentStatus } from "@/lib/bookings";

export type AddressSnapshot = {
  label?: string;
  contact_name?: string;
  contact_phone?: string;
  flat_no?: string | null;
  building?: string | null;
  line1?: string;
  line2?: string | null;
  landmark?: string | null;
  area?: string;
  city?: string;
  state?: string | null;
  pincode?: string;
};

/** Can any approved Pro take this booking as things stand? NULL when that doesn't matter any more, or can't be read. */
export async function getOutlook(bookingId: string): Promise<{ ready: boolean; eligible?: number } | null> {
  const { data, error } = await (await createClient()).rpc("booking_outlook", { p_booking_id: bookingId });
  // Only a hint on the screen. The database decides again when somebody approves.
  if (error) console.error("[booking] outlook", error.message);
  return (data as { ready: boolean; eligible?: number } | null) ?? null;
}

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
  /** Societies that have approved this Pro. */
  societies?: string | null;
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
  closedAt: string | null;
  societyId: string | null;
  /** The society it was booked for, when that society has closed and our team agreed to look elsewhere. */
  originalSocietyId: string | null;
  visitFee: number;
  progress: Progress;
  reviewStartedAt: string | null;
  approvedAt: string | null;
  rejectedAt: string | null;
  visitPaidAt: string | null;
  photos: { id: string; kind: string; url: string | null; created_at: string }[];
};

export const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

/** Photos on a booking the caller can see, with one-hour signed URLs. */
export async function signedPhotos(bookingId: string): Promise<BookingDetail["photos"]> {
  const supabase = await createClient();
  const { data: files } = await supabase.from("booking_attachments").select("id, kind, storage_path, created_at").eq("booking_id", bookingId).order("created_at");
  if (!files?.length) return [];
  const { data: signed } = await supabase.storage.from("booking-media").createSignedUrls(files.map((f) => f.storage_path), 3600);
  const urls = Object.fromEntries((signed ?? []).filter((s) => s.signedUrl).map((s) => [s.path, s.signedUrl]));
  return files.map((f) => ({ id: f.id, kind: f.kind, url: urls[f.storage_path] ?? null, created_at: f.created_at }));
}

/** Loads a booking the caller can see (RLS-enforced), with signed photo URLs. */
export async function getBookingDetail(id: string): Promise<BookingDetail | null> {
  const supabase = await createClient();
  const { data: b, error } = await supabase
    .from("bookings")
    .select(
      "id, reference, status, priority, source, description, customer_id, address, pincode, lat, lng, preferred_start, preferred_end, pro_id, claimed_at, assigned_by, pricing_type, base_amount, revisit_of, cancel_reason, created_at, completed_at, closed_at, society_id, original_society_id, flow, visit_fee, visit_payment_status, review_started_at, approved_at, rejected_at, visit_paid_at, service_categories(id, name, icon), service_subcategories(name)",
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
    closedAt: b.closed_at,
    societyId: b.society_id,
    originalSocietyId: b.original_society_id,
    visitFee: Number(b.visit_fee ?? 0),
    progress: { status: b.status, flow: b.flow, visit_payment_status: b.visit_payment_status, review_started_at: b.review_started_at, rejected_at: b.rejected_at },
    reviewStartedAt: b.review_started_at,
    approvedAt: b.approved_at,
    rejectedAt: b.rejected_at,
    visitPaidAt: b.visit_paid_at,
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

export type VisitPayment = {
  status: VisitPaymentStatus; amount: number; urgent: boolean; paid_at: string | null;
  last?: { id: string; reference: string; status: "submitted" | "verified" | "rejected"; note: string | null; submitted_at: string; proof_path: string | null } | null;
  /** Given to the customer only while there is something to pay. */
  upi_id?: string | null; payee?: string | null;
};
/** Where the visit charge stands; null on older bookings and free revisits. */
export async function getVisitPayment(bookingId: string): Promise<VisitPayment | null> {
  const { data, error } = await (await createClient()).rpc("booking_visit_payment", { p_booking_id: bookingId });
  if (error) throw new Error(error.message);
  return data ? { ...(data as VisitPayment), amount: Number((data as VisitPayment).amount) } : null;
}

export type CancellationRequest = { id: string; reason: string; status: "pending" | "approved" | "rejected"; requested_at: string; decided_at: string | null; decision_note: string | null; refund_visit: boolean | null };
export async function getCancellationRequest(bookingId: string): Promise<CancellationRequest | null> {
  const { data, error } = await (await createClient()).from("cancellation_requests").select("id, reason, status, requested_at, decided_at, decision_note, refund_visit")
    .eq("booking_id", bookingId).order("requested_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return data as CancellationRequest | null;
}

/** The code the customer gives once the work is done. Null for everyone else. */
export async function getCompletionCode(bookingId: string): Promise<{ code: string | null; expires_at: string; sent_at: string } | null> {
  const { data, error } = await (await createClient()).rpc("my_completion_code", { p_booking_id: bookingId });
  if (error) throw new Error(error.message);
  return data;
}

/** When each step happened, newest event winning, for the tracker. */
export function stageTimes(b: { createdAt: string; reviewStartedAt?: string | null; approvedAt?: string | null; visitPaidAt?: string | null; closedAt?: string | null }, history: HistoryRow[]): Partial<Record<StageKey, string>> {
  const last = (s: BookingStatus) => history.findLast((h) => h.to_status === s && ["status_change", "arrival_confirmed", "reopened", "closed_by_office"].includes(h.event))?.created_at;
  return {
    submitted: b.createdAt, reviewing: b.reviewStartedAt ?? undefined, approved: b.approvedAt ?? undefined, payment: b.visitPaidAt ? undefined : b.approvedAt ?? undefined, paid: b.visitPaidAt ?? undefined,
    travel: last("on_the_way"), arrived: last("arrived"), inspection: history.findLast((h) => h.event === "estimate_submitted")?.created_at, working: last("in_progress"), verify: last("work_completed"), done: b.closedAt ?? undefined,
  };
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
  return [a.flat_no && a.building ? `${a.flat_no}, ${a.building}` : a.line1, a.line2, a.landmark ? `Near ${a.landmark}` : null, [a.area, a.city].filter(Boolean).join(", "), a.pincode]
    .filter(Boolean)
    .join("\n");
}

export type RatingDue = { id: string; reference: string; service: string; pro: string | null; closed_at: string };
/** The finished visit that still has to be rated before this booking can go ahead; without a booking, the caller's own. */
export async function getRatingDue(bookingId?: string): Promise<RatingDue | null> {
  const { data, error } = await (await createClient()).rpc("rating_due", { p_booking_id: bookingId ?? null });
  if (error) throw new Error(error.message);
  return (data as RatingDue | null) ?? null;
}
