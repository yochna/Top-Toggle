import { getPayout } from "@/lib/pro";
import "server-only";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/booking-detail";
import { LOW_RATING, type BookingPriority, type BookingStatus, type Progress } from "@/lib/bookings";
import type { InsightData } from "@/lib/insights";
import type { ProStatus } from "@/lib/pro";

/** Throws on query errors so an RLS/permission failure is never shown as "empty". */
function must<R extends { data: unknown; error: { message: string } | null }>(r: R): R["data"] {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export async function dashboardCounts() {
  const s = await createClient();
  const head = { count: "exact" as const, head: true };
  // Rows a role may not see count as zero: RLS leaves them out.
  const [settings, open, urgent, complaints, payments, cancels, refunds, low, feedback, missed, societyAsks] = await Promise.all([
    s.from("app_settings").select("unclaimed_alert_minutes").single(),
    s.from("bookings").select("created_at").eq("status", "open").limit(1000),
    s.from("bookings").select("id", head).eq("priority", "emergency").not("status", "in", "(closed,cancelled)"),
    s.from("complaints").select("id", head).in("status", ["open", "in_review", "escalated"]),
    s.from("visit_payments").select("id", head).eq("status", "submitted"),
    s.from("cancellation_requests").select("id", head).eq("status", "pending"),
    s.from("bookings").select("id", head).eq("visit_payment_status", "refund_due"),
    s.from("reviews").select("id", head).lte("rating", LOW_RATING).is("handled_at", null),
    s.from("site_feedback").select("id", head).neq("status", "resolved"),
    s.from("bookings").select("id", head).eq("status", "assigned").lt("preferred_end", new Date().toISOString()),
    s.from("society_access_requests").select("id", head).eq("status", "pending"),
  ]);
  for (const r of [settings, open, urgent, complaints, payments, cancels, refunds, low, feedback, missed, societyAsks]) if (r.error) throw new Error(r.error.message);
  const alertMinutes = settings.data!.unclaimed_alert_minutes as number;
  const cutoff = Date.now() - alertMinutes * 60_000;
  return {
    waiting: open.data!.length,
    late: open.data!.filter((b) => new Date(b.created_at).getTime() < cutoff).length,
    urgent: urgent.count ?? 0,
    complaints: complaints.count ?? 0,
    payments: payments.count ?? 0,
    cancels: cancels.count ?? 0,
    refunds: refunds.count ?? 0,
    lowRatings: low.count ?? 0,
    feedback: feedback.count ?? 0,
    missed: missed.count ?? 0,
    societyAsks: societyAsks.count ?? 0,
    alertMinutes,
  };
}

export type AdminJobRow = {
  id: string;
  reference: string;
  status: BookingStatus;
  progress: Progress;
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

export const JOB_GROUPS = {
  pending: ["open"],
  approved: ["assigned"],
  active: ["on_the_way", "arrived", "in_progress", "awaiting_approval", "work_completed"],
  completed: ["closed"],
  cancelled: ["cancelled"],
} satisfies Record<string, BookingStatus[]>;
export type JobGroup = keyof typeof JOB_GROUPS;
export type JobFilter = {
  /** Local days, inclusive. A job belongs to a day it was requested, visited or finished on. */
  from?: string; to?: string;
  group?: JobGroup; category?: string; society?: string; pro?: string; payment?: string; q?: string; page?: number; size?: number;
  urgentOpen?: boolean; wantsCancel?: boolean;
};

/** Start of a local day. India has one time zone and no clock changes. */
const dayStart = (d: string, plus = 0) => new Date(new Date(`${d}T00:00:00+05:30`).getTime() + plus * 86_400_000).toISOString();

export async function listJobs(f: JobFilter = {}): Promise<{ rows: AdminJobRow[]; total: number }> {
  const s = await createClient();
  const size = f.size ?? 50;
  const at = ((f.page ?? 1) - 1) * size;
  let q = s
    .from("bookings")
    .select("id, reference, status, flow, visit_payment_status, review_started_at, rejected_at, priority, pincode, address, preferred_start, preferred_end, created_at, service_categories(name), service_subcategories(name), customer:profiles!bookings_customer_id_fkey(full_name, email, phone), pros!bookings_pro_id_fkey(full_name)", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(at, at + size - 1);
  if (f.from && f.to) {
    const a = dayStart(f.from), b = dayStart(f.to, 1);
    q = q.or(["created_at", "preferred_start", "closed_at", "cancelled_at"].map((c) => `and(${c}.gte.${a},${c}.lt.${b})`).join(","));
  }
  if (f.group) q = q.in("status", JOB_GROUPS[f.group]);
  if (f.urgentOpen) q = q.eq("priority", "emergency").not("status", "in", "(closed,cancelled)");
  if (f.wantsCancel) {
    const asked = must(await s.from("cancellation_requests").select("booking_id").eq("status", "pending").limit(300)) ?? [];
    if (!asked.length) return { rows: [], total: 0 };
    q = q.in("id", asked.map((r) => r.booking_id));
  }
  if (f.category) q = q.eq("category_id", f.category);
  if (f.pro) q = q.eq("pro_id", f.pro);
  if (f.payment) q = q.eq("visit_payment_status", f.payment);
  if (f.society) {
    // The customer's society, or one that approved the Pro who took the job.
    const pros = (must(await s.from("society_pros").select("pro_id").eq("society_id", f.society).limit(500)) ?? []).map((p) => p.pro_id);
    q = q.or(`society_id.eq.${f.society}${pros.length ? `,pro_id.in.(${pros.join(",")})` : ""}`);
  }
  const text = f.q?.replace(/[^\p{L}\p{N} -]/gu, "").trim();
  if (text) q = q.or(`reference.ilike.%${text}%,pincode.eq.${text.replace(/\D/g, "").slice(0, 6) || "0"}`);
  const { data, error, count } = await q;
  if (error && error.code !== "PGRST103") throw new Error(error.message); // PGRST103: a page past the end
  const now = Date.now();
  const rows = (data ?? []).map((b) => {
    const c = one(b.customer as unknown as { full_name: string | null; email: string | null; phone: string | null } | { full_name: string | null; email: string | null; phone: string | null }[] | null);
    const addr = (b.address ?? {}) as { area?: string };
    return {
      id: b.id,
      reference: b.reference,
      status: b.status as BookingStatus,
      progress: { status: b.status, flow: b.flow, visit_payment_status: b.visit_payment_status, review_started_at: b.review_started_at, rejected_at: b.rejected_at } as Progress,
      priority: b.priority as BookingPriority,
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
  return { rows, total: count ?? 0 };
}

/** Choices for the job filters. */
export async function jobFilterOptions() {
  const s = await createClient();
  const [c, o, p] = await Promise.all([
    s.from("service_categories").select("id, name").order("name"),
    s.from("society").select("id, name").order("name"),
    s.from("pros").select("id, name:full_name").in("status", ["approved", "suspended", "deactivated"]).order("full_name").limit(500),
  ]);
  type Option = { id: string; name: string };
  return { categories: (must(c) ?? []) as Option[], societies: (must(o) ?? []) as Option[], pros: (must(p) ?? []) as Option[] };
}

export type VisitPaymentRow = {
  id: string; booking_id: string; amount: number; reference: string; status: "submitted" | "verified" | "rejected"; submitted_at: string; decided_at: string | null; note: string | null; proof_url: string | null;
  booking: { reference: string; preferred_start: string; priority: BookingPriority } | null;
};
/** Visit charges customers say they paid. With a booking, all of its tries; without, the ones still to check. */
export async function listVisitPayments(bookingId?: string): Promise<VisitPaymentRow[]> {
  const s = await createClient();
  const q = s.from("visit_payments").select("id, booking_id, amount_paise, reference, status, submitted_at, decided_at, note, proof_path, bookings(reference, preferred_start, priority)");
  const rows = must(await (bookingId ? q.eq("booking_id", bookingId).order("submitted_at", { ascending: false }) : q.eq("status", "submitted").order("submitted_at").limit(200))) ?? [];
  const paths = rows.map((r) => r.proof_path).filter(Boolean) as string[];
  const { data: signed } = paths.length ? await s.storage.from("payment-proofs").createSignedUrls(paths, 600) : { data: [] };
  return rows.map((r) => ({
    id: r.id, booking_id: r.booking_id, amount: r.amount_paise / 100, reference: r.reference, status: r.status, submitted_at: r.submitted_at, decided_at: r.decided_at, note: r.note,
    proof_url: (signed ?? []).find((x) => x.path === r.proof_path)?.signedUrl ?? null,
    booking: one(r.bookings as unknown as VisitPaymentRow["booking"]),
  }));
}

export type CancellationRow = { id: string; booking_id: string; reason: string; status: "pending" | "approved" | "rejected"; decision_note: string | null; requested_at: string; decided_at: string | null; refund_visit: boolean | null };
export async function listCancellations(bookingId: string): Promise<CancellationRow[]> {
  return (must(await (await createClient()).from("cancellation_requests").select("id, booking_id, reason, status, decision_note, requested_at, decided_at, refund_visit").eq("booking_id", bookingId).order("requested_at", { ascending: false })) ?? []) as CancellationRow[];
}
/** Wrong and right code entries. The codes themselves are never stored. */
export async function listCodeAttempts(bookingId: string): Promise<{ id: string; kind: "arrival" | "completion"; ok: boolean; created_at: string }[]> {
  return must(await (await createClient()).from("booking_code_attempts").select("id, kind, ok, created_at").eq("booking_id", bookingId).order("created_at", { ascending: false }).limit(20)) ?? [];
}

export type Payable = { id: string; name: string; phone: string; upi_id: string | null; earned: number; paid: number; owed: number; last_paid_at: string | null };
export async function listPayables(): Promise<Payable[]> {
  return (must(await (await createClient()).rpc("pro_payables")) ?? []) as Payable[];
}
export type Capacity = { slot: string; booked: number; waiting: number; urgent: number; pros_free: number; pros_total: number; max_bookings: number };
export async function slotCapacity(date: string): Promise<Capacity[]> {
  return (must(await (await createClient()).rpc("slot_capacity", { p_date: date })) ?? []) as Capacity[];
}
export async function getInsights(from: string, to: string): Promise<InsightData> {
  return must(await (await createClient()).rpc("admin_insights", { p_from: from, p_to: to })) as InsightData;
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

type AdminProJob = { id: string; reference: string; status: BookingStatus; priority: BookingPriority; preferred_start: string; preferred_end: string; category: { name: string; icon: string }; subcategory: string | null; area?: string; progress: Progress };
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
      .select("id, reference, status, flow, visit_payment_status, review_started_at, rejected_at, priority, preferred_start, preferred_end, address, service_categories(name, icon), service_subcategories(name)")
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
      progress: { status: b.status, flow: b.flow, visit_payment_status: b.visit_payment_status, review_started_at: b.review_started_at, rejected_at: b.rejected_at } as Progress,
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
  /** Approved by a society, which every job needs. */
  cleared: boolean; societies: string | null;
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

export type ExtraShareRow = { id: string; booking_id: string; reference: string; pro: string; first_pro: string; amount: number; created_at: string; reason: string | null };
/** Second Pros on one booking whose share still needs a decision. */
export async function listExtraShares(): Promise<ExtraShareRow[]> {
  return (must(await (await createClient()).rpc("extra_shares")) ?? []) as ExtraShareRow[];
}
/** A Pro's open request to change their number during a job, for staff who approve Pros. */
export async function getPhoneRequest(proId: string): Promise<{ id: string; old_phone: string; new_phone: string; reason: string; created_at: string } | null> {
  return must(await (await createClient()).from("pro_phone_changes").select("id, old_phone, new_phone, reason, created_at").eq("pro_id", proId).eq("status", "pending").maybeSingle());
}
