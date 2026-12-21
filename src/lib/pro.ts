import "server-only";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/booking-detail";
import type { BookingPriority, BookingStatus } from "@/lib/bookings";
import type { PRO_DOCUMENT_KINDS } from "@/lib/validation/pro";

export type ProStatus = "draft" | "pending" | "approved" | "rejected" | "suspended";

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
  status: ProStatus;
  statusNote: string | null;
  availability: "available" | "off_duty";
  ratingAvg: number | null;
  ratingCount: number;
  jobsCompleted: number;
  skills: string[];
  documents: { id: string; kind: (typeof PRO_DOCUMENT_KINDS)[number]; state: "pending" | "verified" | "rejected"; note: string | null; createdAt: string }[];
};

/** The signed-in user's Pro record (RLS: own row only), or null. */
export async function getMyPro(): Promise<MyPro | null> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: p, error } = await supabase
    .from("pros")
    .select("id, full_name, phone, bio, experience_years, photo_path, base_area, base_pincode, base_lat, base_lng, radius_km, service_pincodes, status, status_note, availability, rating_avg, rating_count, jobs_completed, pro_skills(category_id), pro_documents(id, kind, state, review_note, created_at)")
    .eq("user_id", user.id)
    .maybeSingle();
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
    status: p.status,
    statusNote: p.status_note,
    availability: p.availability,
    ratingAvg: p.rating_avg === null ? null : Number(p.rating_avg),
    ratingCount: p.rating_count,
    jobsCompleted: p.jobs_completed,
    skills: (p.pro_skills ?? []).map((s: { category_id: string }) => s.category_id),
    documents: (p.pro_documents ?? [])
      .map((d: { id: string; kind: MyPro["documents"][number]["kind"]; state: MyPro["documents"][number]["state"]; review_note: string | null; created_at: string }) => ({
        id: d.id, kind: d.kind, state: d.state, note: d.review_note, createdAt: d.created_at,
      }))
      .sort((a: { createdAt: string }, b: { createdAt: string }) => b.createdAt.localeCompare(a.createdAt)),
  };
}

export type OpenJob = {
  id: string;
  reference: string;
  category: string;
  category_icon: string;
  issue: string | null;
  description: string;
  priority: BookingPriority;
  preferred_start: string;
  preferred_end: string;
  area: string | null;
  city: string | null;
  pincode: string;
  distance_km: number | null;
  pricing_type: string;
  base_amount: number;
  is_offer: boolean;
  posted_at: string;
  photos: number;
};

/** Jobs in the pool that match this Pro's skills, area and schedule (enforced in open_jobs). */
export async function listOpenJobs(): Promise<OpenJob[]> {
  const { data, error } = await createClient().rpc("open_jobs");
  if (error) throw new Error(error.message);
  return (data ?? []).map((r: OpenJob) => ({ ...r, distance_km: r.distance_km === null ? null : Number(r.distance_km), base_amount: Number(r.base_amount) }));
}

export type ProJobRow = {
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

/** Jobs assigned to this Pro. RLS limits rows to jobs the caller can see. */
export async function listProJobs(proId: string, opts: { active?: boolean; limit?: number } = {}): Promise<ProJobRow[]> {
  let q = createClient()
    .from("bookings")
    .select("id, reference, status, priority, preferred_start, preferred_end, address, service_categories(name, icon), service_subcategories(name)")
    .eq("pro_id", proId);
  if (opts.active === true) q = q.in("status", ["assigned", "on_the_way", "arrived", "in_progress", "awaiting_approval", "work_completed"]);
  if (opts.active === false) q = q.in("status", ["closed", "cancelled"]);
  const { data, error } = await q.order("preferred_start", { ascending: opts.active !== false }).limit(opts.limit ?? 100);
  if (error) throw new Error(error.message);
  return (data ?? []).map((b) => {
    const c = one(b.service_categories as { name: string; icon: string } | { name: string; icon: string }[] | null);
    const s = one(b.service_subcategories as { name: string } | { name: string }[] | null);
    return {
      id: b.id,
      reference: b.reference,
      status: b.status,
      priority: b.priority,
      preferred_start: b.preferred_start,
      preferred_end: b.preferred_end,
      category: { name: c?.name ?? "Service", icon: c?.icon ?? "wrench" },
      subcategory: s?.name ?? null,
      area: (b.address as { area?: string } | null)?.area,
    };
  });
}

export type JobContact = { name: string | null; phone: string | null; address: Record<string, string | null>; lat: number | null; lng: number | null };

/** Customer contact for a live job; null once the job is closed or not this Pro's. */
export async function getJobContact(bookingId: string): Promise<JobContact | null> {
  const { data, error } = await createClient().rpc("job_contact", { p_booking_id: bookingId });
  if (error) throw new Error(error.message);
  if (!data) return null;
  const d = data as JobContact;
  return { ...d, lat: d.lat === null ? null : Number(d.lat), lng: d.lng === null ? null : Number(d.lng) };
}

export async function listLeaves(proId: string) {
  const { data, error } = await createClient()
    .from("pro_leaves")
    .select("id, starts_on, ends_on, reason")
    .eq("pro_id", proId)
    .gte("ends_on", new Date(Date.now() - 86_400_000).toISOString().slice(0, 10))
    .order("starts_on");
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function proSettings(): Promise<{ maxRadiusKm: number; defaultRadiusKm: number }> {
  const { data, error } = await createClient().from("app_settings").select("max_radius_km, default_radius_km").single();
  if (error) throw new Error(error.message);
  return { maxRadiusKm: Number(data.max_radius_km), defaultRadiusKm: Number(data.default_radius_km) };
}
