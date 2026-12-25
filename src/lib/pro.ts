import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { signedPhotos } from "@/lib/booking-detail";
import type { BookingPriority, BookingStatus, Progress, VisitPaymentStatus } from "@/lib/bookings";

import { getContext, type ProStatus } from "@/lib/auth/context";

export type { ProStatus };

export type MyPro = {
  id: string;
  fullName: string;
  phone: string;
  bio: string | null;
  experienceYears: number;
  photoUrl: string | null;
  baseArea: string | null;
  basePincode: string;
  baseLat: number | null;
  baseLng: number | null;
  radiusKm: number;
  servicePincodes: string[];
  bankUpiId: string | null;
  status: ProStatus;
  statusNote: string | null;
  availability: "available" | "off_duty";
  ratingAvg: number | null;
  ratingCount: number;
  jobsCompleted: number;
  skills: string[];
};

/**
 * Where a Pro is paid: their own record, or any Pro's for staff who verify Pros
 * or handle money (null for everyone else). `shared_with` is for staff only.
 */
export async function getPayout(proId?: string): Promise<{ upi_id: string | null; shared_with: string[] | null } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pro_payout", proId ? { p_pro_id: proId } : {});
  if (error?.code === "PGRST202") {
    // Only between deploying this version and applying migration 20261231000900.
    const ctx = await getContext();
    const { data: old } = await supabase.from("pros").select("bank_upi_id").eq(proId ? "id" : "user_id", proId ?? ctx?.userId ?? "").maybeSingle();
    return old ? { upi_id: old.bank_upi_id, shared_with: null } : null;
  }
  if (error) throw new Error(error.message);
  return data;
}

/** The signed-in user's Pro record (RLS: own row only), or null. */
export const getMyPro = cache(async (): Promise<MyPro | null> => {
  const supabase = await createClient();
  const ctx = await getContext();
  if (!ctx?.pro) return null;
  const [{ data: p, error }, payout] = await Promise.all([supabase
    .from("pros")
    .select("id, full_name, phone, bio, experience_years, photo_path, base_area, base_pincode, base_lat, base_lng, radius_km, service_pincodes, status, status_note, availability, rating_avg, rating_count, jobs_completed, pro_skills(category_id)")
    .eq("user_id", ctx.userId)
    .maybeSingle(), getPayout()]);
  if (error) throw new Error(error.message);
  if (!p) return null;
  const photoUrl = p.photo_path ? supabase.storage.from("pro-photos").getPublicUrl(p.photo_path).data.publicUrl : null;
  return {
    id: p.id,
    fullName: p.full_name,
    phone: p.phone,
    bio: p.bio,
    experienceYears: p.experience_years,
    photoUrl,
    baseArea: p.base_area,
    basePincode: p.base_pincode,
    baseLat: p.base_lat === null ? null : Number(p.base_lat),
    baseLng: p.base_lng === null ? null : Number(p.base_lng),
    radiusKm: Number(p.radius_km),
    servicePincodes: p.service_pincodes ?? [],
    bankUpiId: payout?.upi_id ?? null,
    status: p.status,
    statusNote: p.status_note,
    availability: p.availability,
    ratingAvg: p.rating_avg === null ? null : Number(p.rating_avg),
    ratingCount: p.rating_count,
    jobsCompleted: p.jobs_completed,
    skills: (p.pro_skills ?? []).map((s: { category_id: string }) => s.category_id),
  };
});

export type ProJobRow = Progress & {
  id: string;
  reference: string;
  status: BookingStatus;
  priority: BookingPriority;
  preferred_start: string;
  preferred_end: string;
  category: { name: string; icon: string };
  subcategory: string | null;
  area?: string;
};

/** The caller's own jobs (pro_jobs() works out who they are). Area only, no contact details. */
export async function listProJobs(opts: { active?: boolean; limit?: number } = {}): Promise<ProJobRow[]> {
  const { data, error } = await (await createClient()).rpc("pro_jobs", { p_active: opts.active ?? null, p_limit: opts.limit ?? 100 });
  if (error) throw new Error(error.message);
  return ((data ?? []) as ProJobRecord[]).map((b) => ({
    id: b.id,
    reference: b.reference,
    status: b.status,
    priority: b.priority,
    preferred_start: b.preferred_start,
    preferred_end: b.preferred_end,
    category: { name: b.category ?? "Service", icon: b.category_icon ?? "wrench" },
    subcategory: b.issue,
    area: b.area ?? undefined,
    flow: b.flow,
    visit_payment_status: b.visit_payment_status,
  }));
}

type ProJobRecord = {
  id: string; reference: string; status: BookingStatus; priority: BookingPriority; description: string;
  category: string | null; category_icon: string | null; issue: string | null; area: string | null; city: string | null;
  preferred_start: string; preferred_end: string; pricing_type: string; base_amount: number; cancel_reason: string | null;
  created_at: string; flow: number; visit_payment_status: VisitPaymentStatus; visit_paid_at: string | null; approved_at: string | null;
};

/** One of this Pro's jobs, or null. Never carries the street address or phone; see getJobContact. */
export async function getProJob(id: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pro_jobs", { p_booking_id: id });
  if (error) throw new Error(error.message);
  const b = ((data ?? []) as ProJobRecord[])[0];
  if (!b) return null;
  return { ...b, base_amount: Number(b.base_amount), photos: await signedPhotos(id) };
}

export type VisitEarnings = { confirmed: number; on_hold: number; visits: number; rows: { booking_id: string; reference: string; status: string; amount: number; arrived_at: string }[] };

/** What this Pro has earned from visit charges. Shows their own share only. */
export async function getVisitEarnings(limit = 20): Promise<VisitEarnings> {
  const { data, error } = await (await createClient()).rpc("my_visit_earnings", { p_limit: limit });
  if (error) throw new Error(error.message);
  return data as VisitEarnings;
}

export type Payouts = { earned: number; paid: number; owed: number; /** Second-visit shares our team still has to decide on. */ checking?: number; rows: { id: string; amount: number; reference: string; paid_at: string }[] };
/** What the platform owes this Pro for visits, and what it has already sent. */
export async function getMyPayouts(): Promise<Payouts> {
  const { data, error } = await (await createClient()).rpc("my_payouts");
  if (error) throw new Error(error.message);
  return data as Payouts;
}

export type ProDocument = { id: string; kind: string; state: "pending" | "verified" | "rejected"; review_note: string | null; created_at: string };
export async function listMyDocuments(proId: string): Promise<ProDocument[]> {
  const { data, error } = await (await createClient()).from("pro_documents").select("id, kind, state, review_note, created_at").eq("pro_id", proId).order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as ProDocument[];
}

export type JobContact = { name: string | null; phone: string | null; address: Record<string, string | null>; lat: number | null; lng: number | null };

/** Customer contact for a live job; null once the job is closed or not this Pro's. */
export async function getJobContact(bookingId: string): Promise<JobContact | null> {
  const { data, error } = await (await createClient()).rpc("job_contact", { p_booking_id: bookingId });
  if (error) throw new Error(error.message);
  if (!data) return null;
  const d = data as JobContact;
  return { ...d, lat: d.lat === null ? null : Number(d.lat), lng: d.lng === null ? null : Number(d.lng) };
}

export async function listLeaves(proId: string) {
  const { data, error } = await (await createClient())
    .from("pro_leaves")
    .select("id, starts_on, ends_on, reason")
    .eq("pro_id", proId)
    .gte("ends_on", new Date(Date.now() - 86_400_000).toISOString().slice(0, 10))
    .order("starts_on");
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function proSettings(): Promise<{ maxRadiusKm: number; defaultRadiusKm: number }> {
  const { data, error } = await (await createClient()).from("app_settings").select("max_radius_km, default_radius_km").single();
  if (error) throw new Error(error.message);
  return { maxRadiusKm: Number(data.max_radius_km), defaultRadiusKm: Number(data.default_radius_km) };
}

/** This Pro's latest request to change their number during a job. */
export async function getMyPhoneRequest(proId: string): Promise<{ new_phone: string; status: "pending" | "approved" | "declined"; note: string | null } | null> {
  const { data, error } = await (await createClient()).from("pro_phone_changes").select("new_phone, status, note").eq("pro_id", proId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return data as { new_phone: string; status: "pending" | "approved" | "declined"; note: string | null } | null;
}
