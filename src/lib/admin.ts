import { getPayout } from "@/lib/pro";
import "server-only";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/booking-detail";
import type { BookingPriority, BookingStatus } from "@/lib/bookings";
import type { ProStatus } from "@/lib/pro";

/** Throws on query errors so an RLS/permission failure is never shown as "empty". */
function must<R extends { data: unknown; error: { message: string } | null }>(r: R): R["data"] {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export async function dashboardCounts() {
  const s = await createClient();
  const settings = must(await s.from("app_settings").select("unclaimed_alert_minutes").single())!;
  const cutoff = new Date(Date.now() - settings.unclaimed_alert_minutes * 60_000).toISOString();
  const head = { count: "exact" as const, head: true };
  const [pending, open, stale, live, emergency, complaints] = await Promise.all([
    s.from("pros").select("id", head).eq("status", "pending"),
    s.from("bookings").select("id", head).eq("status", "open"),
    s.from("bookings").select("id", head).eq("status", "open").lt("created_at", cutoff),
    s.from("bookings").select("id", head).in("status", ["assigned", "on_the_way", "arrived", "in_progress", "awaiting_approval", "work_completed"]),
    s.from("bookings").select("id", head).eq("priority", "emergency").not("status", "in", "(closed,cancelled)"),
    s.from("complaints").select("id", head).in("status", ["open", "in_review", "escalated"]),
  ]);
  for (const r of [pending, open, stale, live, emergency, complaints]) if (r.error) throw new Error(r.error.message);
  return {
    pendingPros: pending.count ?? 0,
    openJobs: open.count ?? 0,
    unclaimed: stale.count ?? 0,
    liveJobs: live.count ?? 0,
    emergencies: emergency.count ?? 0,
    openComplaints: complaints.count ?? 0,
    unclaimedMinutes: settings.unclaimed_alert_minutes as number,
  };
}

export type AdminJobRow = {
  id: string;
  reference: string;
  status: BookingStatus;
  priority: BookingPriority;
  category: string;
  issue: string | null;
  area: string;
  pincode: string;
  customer: string;
  pro: string | null;
  preferred_start: string;
  preferred_end: string;
  created_at: string;
  unclaimed_minutes: number | null;
};

export async function listJobs(f: { status?: string; q?: string; limit?: number } = {}): Promise<AdminJobRow[]> {
  let q = (await createClient())
    .from("bookings")
    .select("id, reference, status, priority, pincode, address, preferred_start, preferred_end, created_at, service_categories(name), service_subcategories(name), customer:profiles!bookings_customer_id_fkey(full_name, email, phone), pros!bookings_pro_id_fkey(full_name)")
    .order("created_at", { ascending: false })
    .limit(f.limit ?? 300);
  if (f.status === "active") q = q.not("status", "in", "(closed,cancelled)");
  else if (f.status === "unclaimed") q = q.eq("status", "open");
  else if (f.status && f.status !== "all") q = q.eq("status", f.status);
  if (f.q) q = q.or(`reference.ilike.%${f.q.replace(/[%,()]/g, "")}%,pincode.eq.${f.q.replace(/\D/g, "").slice(0, 6) || "0"}`);
  const rows = must(await q) ?? [];
  const now = Date.now();
  return rows.map((b) => {
    const c = one(b.customer as unknown as { full_name: string | null; email: string | null; phone: string | null } | { full_name: string | null; email: string | null; phone: string | null }[] | null);
    const addr = (b.address ?? {}) as { area?: string };
    return {
      id: b.id,
      reference: b.reference,
      status: b.status,
      priority: b.priority,
      category: one(b.service_categories as unknown as { name: string } | { name: string }[] | null)?.name ?? "",
      issue: one(b.service_subcategories as unknown as { name: string } | { name: string }[] | null)?.name ?? null,
      area: addr.area ?? "",
      pincode: b.pincode,
      customer: c?.full_name || c?.email || c?.phone || "Customer",
      pro: one(b.pros as unknown as { full_name: string } | { full_name: string }[] | null)?.full_name ?? null,
      preferred_start: b.preferred_start,
      preferred_end: b.preferred_end,
      created_at: b.created_at,
      unclaimed_minutes: b.status === "open" ? Math.round((now - new Date(b.created_at).getTime()) / 60_000) : null,
    };
  });
}

export type AdminProRow = {
  id: string;
  full_name: string;
  phone: string;
  status: ProStatus;
  availability: "available" | "off_duty";
  base_area: string | null;
  base_pincode: string;
  radius_km: number;
  rating_avg: number | null;
  jobs_completed: number;
  releases_count: number;
  submitted_at: string | null;
  skills: string[];
};

export async function listPros(status?: string): Promise<AdminProRow[]> {
  let q = (await createClient())
    .from("pros")
    .select("id, full_name, phone, status, availability, base_area, base_pincode, radius_km, rating_avg, jobs_completed, releases_count, submitted_at, created_at, pro_skills(service_categories(name))")
    .order("submitted_at", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (status && status !== "all") q = q.eq("status", status);
  const rows = must(await q) ?? [];
  return rows.map((p) => ({
    ...p,
    radius_km: Number(p.radius_km),
    rating_avg: p.rating_avg === null ? null : Number(p.rating_avg),
    skills: (p.pro_skills ?? []).map((s: { service_categories: { name: string } | { name: string }[] | null }) => one(s.service_categories)?.name ?? "").filter(Boolean),
  }));
}

type AdminProJob = { id: string; reference: string; status: BookingStatus; priority: BookingPriority; preferred_start: string; preferred_end: string; category: { name: string; icon: string }; subcategory: string | null; area?: string };
export type ProAdmin = {
  id: string; full_name: string; phone: string; email: string | null; bio: string | null; experience_years: number;
  base_area: string | null; base_pincode: string; base_lat: number | null; base_lng: number | null; radius_km: number;
  service_pincodes: string[];
  /** Null when the viewer may not see payout details. */
  payout: { upi_id: string | null } | null;
  status: ProStatus; status_note: string | null; submitted_at: string | null;
  rating_avg: number | null; rating_count: number; jobs_completed: number; releases_count: number;
  photoUrl: string | null; skills: string[]; jobs: AdminProJob[];
  /** Other Pros using the same phone or UPI ID. */
  sameDetails: { id: string; full_name: string; status: ProStatus; samePhone: boolean; sameUpi: boolean }[];
  documents: { id: string; kind: string; state: "pending" | "verified" | "rejected"; review_note: string | null; created_at: string; mime_type: string }[];
};

export async function getProForAdmin(id: string): Promise<ProAdmin | null> {
  const s = await createClient();
  const p = must(
    await s
      .from("pros")
      .select("id, full_name, phone, email, bio, experience_years, photo_path, base_area, base_pincode, base_lat, base_lng, radius_km, service_pincodes, status, status_note, submitted_at, rating_avg, rating_count, jobs_completed, releases_count, pro_skills(service_categories(name))")
      .eq("id", id)
      .maybeSingle(),
  );
  if (!p) return null;
  const photoUrl = p.photo_path ? s.storage.from("pro-photos").getPublicUrl(p.photo_path).data.publicUrl : null;
  const jobs = must(
    await s
      .from("bookings")
      .select("id, reference, status, priority, preferred_start, preferred_end, address, service_categories(name, icon), service_subcategories(name)")
      .eq("pro_id", id)
      .order("created_at", { ascending: false })
      .limit(20),
  ) ?? [];
  // RLS returns no rows unless the caller holds pros.approve.
  const documents = must(await s.from("pro_documents").select("id, kind, state, review_note, created_at, mime_type").eq("pro_id", id).order("created_at", { ascending: false })) ?? [];
  const payout = await getPayout(id);
  const sharedUpi = payout?.shared_with ?? [];
  const twinCols = "id, full_name, status, phone";
  const [byPhone, byUpi] = await Promise.all([
    s.from("pros").select(twinCols).neq("id", id).eq("phone", p.phone).limit(10),
    sharedUpi.length ? s.from("pros").select(twinCols).in("id", sharedUpi.slice(0, 10)) : Promise.resolve({ data: [], error: null }),
  ]);
  const twins = new Map([...(must(byPhone) ?? []), ...(must(byUpi) ?? [])].map((t) => [t.id, t]));
  return {
    ...p,
    payout: payout && { upi_id: payout.upi_id },
    sameDetails: [...twins.values()].map((t) => ({ id: t.id, full_name: t.full_name, status: t.status as ProStatus, samePhone: t.phone === p.phone, sameUpi: sharedUpi.includes(t.id) })),
    documents: documents as ProAdmin["documents"],
    radius_km: Number(p.radius_km),
    photoUrl,
    skills: (p.pro_skills ?? []).map((x: { service_categories: { name: string } | { name: string }[] | null }) => one(x.service_categories)?.name ?? "").filter(Boolean) as string[],
    jobs: jobs.map((b) => ({
      id: b.id,
      reference: b.reference,
      status: b.status as BookingStatus,
      priority: b.priority as BookingPriority,
      preferred_start: b.preferred_start,
      preferred_end: b.preferred_end,
      category: one(b.service_categories as unknown as { name: string; icon: string } | { name: string; icon: string }[] | null) ?? { name: "Service", icon: "wrench" },
      subcategory: one(b.service_subcategories as unknown as { name: string } | { name: string }[] | null)?.name ?? null,
      area: (b.address as { area?: string } | null)?.area,
    })),
  };
}

export type SuggestedPro = {
  pro_id: string; full_name: string; phone: string; has_skill: boolean; in_area: boolean; distance_km: number | null;
  on_duty: boolean; on_leave: boolean; busy: boolean; active_jobs: number; rating_avg: number | null; excluded: boolean;
};

export async function suggestPros(bookingId: string): Promise<SuggestedPro[]> {
  return (must(await (await createClient()).rpc("suggest_pros", { p_booking_id: bookingId })) ?? []) as SuggestedPro[];
}

export async function getInternalNotes(bookingId: string) {
  const s = await createClient();
  const notes = (must(await s.from("booking_internal_notes").select("id, body, created_at, created_by").eq("booking_id", bookingId).order("created_at", { ascending: false })) ?? []) as { id: string; body: string; created_at: string; created_by: string | null }[];
  const ids = Array.from(new Set(notes.map((n) => n.created_by).filter(Boolean))) as string[];
  const people = ids.length ? ((must(await s.from("profiles").select("id, full_name, email").in("id", ids)) ?? []) as { id: string; full_name: string | null; email: string | null }[]) : [];
  const name = Object.fromEntries(people.map((p) => [p.id, p.full_name || p.email || "Staff"]));
  return notes.map((n) => ({ ...n, author: n.created_by ? name[n.created_by] ?? "Staff" : "System" }));
}

export async function getCustomerSummary(customerId: string) {
  return must(await (await createClient()).from("profiles").select("id, full_name, email, phone, created_at").eq("id", customerId).maybeSingle());
}

export async function listCustomers(search?: string) {
  const s = await createClient();
  // Customers are users with at least one address or job. Staff and Pro accounts can also be customers.
  let q = s.from("profiles").select("id, full_name, email, phone, created_at, addresses(count), bookings!bookings_customer_id_fkey(count)").order("created_at", { ascending: false }).limit(500);
  if (search) {
    const t = search.replace(/[%,()]/g, "");
    q = q.or(`full_name.ilike.%${t}%,email.ilike.%${t}%,phone.ilike.%${t}%`);
  }
  const rows = must(await q) ?? [];
  return rows
    .map((r) => ({
      id: r.id as string,
      full_name: r.full_name as string | null,
      email: r.email as string | null,
      phone: r.phone as string | null,
      created_at: r.created_at as string,
      addresses: (one(r.addresses as { count: number }[]) as { count: number } | null)?.count ?? 0,
      jobs: (one(r.bookings as { count: number }[]) as { count: number } | null)?.count ?? 0,
    }))
    .filter((r) => r.addresses > 0 || r.jobs > 0);
}
