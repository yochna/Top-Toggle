/** Booking display helpers shared by all portals (no server-only imports). */
export const BOOKING_STATUSES = [
  "open",
  "assigned",
  "on_the_way",
  "arrived",
  "in_progress",
  "awaiting_approval",
  "work_completed",
  "closed",
  "cancelled",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export type BookingPriority = "normal" | "urgent" | "emergency";

/** Customer-facing labels. Mirrors public.tt_status_label. */
export const STATUS_LABEL: Record<BookingStatus, string> = {
  open: "Request submitted",
  assigned: "Approved",
  on_the_way: "Pro on the way",
  arrived: "Pro arrived",
  in_progress: "Work in progress",
  awaiting_approval: "Estimate awaiting approval",
  work_completed: "Work done, waiting for your code",
  closed: "Completed",
  cancelled: "Cancelled",
};

/** Pro-facing labels. */
export const PRO_STATUS_LABEL: Record<BookingStatus, string> = {
  open: "Open",
  assigned: "Given to you",
  on_the_way: "On the way",
  arrived: "Arrived",
  in_progress: "Working",
  awaiting_approval: "Waiting for approval",
  work_completed: "Enter completion code",
  closed: "Completed",
  cancelled: "Cancelled",
};

export const STATUS_TONE: Record<BookingStatus, "neutral" | "green" | "blue" | "amber" | "red" | "violet"> = {
  open: "blue",
  assigned: "green",
  on_the_way: "violet",
  arrived: "violet",
  in_progress: "violet",
  awaiting_approval: "amber",
  work_completed: "amber",
  closed: "green",
  cancelled: "red",
};

export const ACTIVE_STATUSES: BookingStatus[] = ["open", "assigned", "on_the_way", "arrived", "in_progress", "awaiting_approval", "work_completed"];
/** A Pro is attached and the job is not finished. */
export const LIVE_STATUSES: BookingStatus[] = ["assigned", "on_the_way", "arrived", "in_progress", "awaiting_approval", "work_completed"];

export type VisitPaymentStatus = "not_due" | "due" | "checking" | "paid" | "waived" | "refund_due" | "refunded";
/** `failed` is not a stored state: the last payment sent was refused, so the charge is due again. */
export const visitPaymentLabel = (status: VisitPaymentStatus, lastRefused = false) => (status === "due" && lastRefused ? "Payment failed" : VISIT_PAYMENT_LABEL[status]);
export const VISIT_PAYMENT_LABEL: Record<VisitPaymentStatus, string> = {
  not_due: "Not due yet", due: "Payment pending", checking: "Submitted, being verified", paid: "Payment verified", waived: "Removed", refund_due: "Refund pending", refunded: "Refunded",
};
/** What decides where a booking is. All of it comes from the database. */
export type Progress = {
  status: BookingStatus;
  flow?: number;
  visit_payment_status?: VisitPaymentStatus | null;
  review_started_at?: string | null;
  rejected_at?: string | null;
};

export const STAGES = [
  { key: "submitted", label: "Request submitted" },
  { key: "reviewing", label: "Admin reviewing" },
  { key: "approved", label: "Admin approved" },
  { key: "payment", label: "Visit charge payment pending" },
  { key: "paid", label: "Payment confirmed" },
  { key: "travel", label: "Pro on the way" },
  { key: "arrived", label: "Pro arrived" },
  { key: "inspection", label: "Inspection and estimate" },
  { key: "working", label: "Work in progress" },
  { key: "verify", label: "Work completed, awaiting verification" },
  { key: "done", label: "Completed" },
] as const;
export type StageKey = (typeof STAGES)[number]["key"];
export type Stage = (typeof STAGES)[number];

/** Older bookings and free revisits have no visit charge to pay first. */
const prepaid = (p: Progress) => p.flow !== 1 && p.visit_payment_status !== "not_due" && p.visit_payment_status !== "waived";

/** The steps this booking goes through. Payment steps are left out only when nothing has to be paid. */
export function stagesFor(p: Progress, visitFee: number): Stage[] {
  const pay = p.flow !== 1 && visitFee > 0 && p.visit_payment_status !== "waived";
  return STAGES.filter((s) => pay || (s.key !== "payment" && s.key !== "paid"));
}

export function currentStage(p: Progress): StageKey {
  switch (p.status) {
    case "open": return p.review_started_at ? "reviewing" : "submitted";
    case "assigned": return !prepaid(p) ? "approved" : p.visit_payment_status === "paid" ? "paid" : "payment";
    case "on_the_way": return "travel";
    // Arriving is confirmed by code in one go, so what's happening now is the inspection.
    case "arrived": case "awaiting_approval": return "inspection";
    case "in_progress": return "working";
    case "work_completed": return "verify";
    default: return "done";
  }
}

export type Tone = "neutral" | "green" | "blue" | "amber" | "red" | "violet";
/** The badge for a booking. Amber always means someone has to act. */
export function bookingBadge(p: Progress, pro?: boolean): { label: string; tone: Tone } {
  if (p.status === "cancelled" && p.rejected_at) return { label: "Not accepted", tone: "red" };
  if (p.status === "open" && p.review_started_at) return { label: "Admin reviewing", tone: "blue" };
  if (p.status === "assigned" && p.flow !== 1) {
    if (p.visit_payment_status === "due") return pro ? { label: "Waiting for payment", tone: "neutral" } : { label: "Pay visit charge", tone: "amber" };
    if (p.visit_payment_status === "checking") return pro ? { label: "Waiting for payment", tone: "neutral" } : { label: "Checking payment", tone: "blue" };
    if (p.visit_payment_status === "paid") return pro ? { label: "Ready to go", tone: "amber" } : { label: "Payment confirmed", tone: "green" };
    if (pro) return { label: "Ready to go", tone: "amber" };
  }
  return { label: (pro ? PRO_STATUS_LABEL : STATUS_LABEL)[p.status], tone: STATUS_TONE[p.status] };
}

export const PRIORITY_LABEL: Record<BookingPriority, string> = { normal: "Standard", urgent: "Urgent", emergency: "Urgent" };

const TZ = "Asia/Kolkata";

export function fmtKm(km: number | string | null | undefined) {
  if (km === null || km === undefined) return null;
  const n = Number(km);
  return n < 1 ? `${Math.max(100, Math.round(n * 10) * 100)} m` : `${n.toFixed(n < 10 ? 1 : 0)} km`;
}

export function fmtDateTime(iso: string | null | undefined, timeZone = TZ) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export function fmtDate(iso: string | null | undefined, timeZone = TZ) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
}

export function fmtTime(iso: string | null | undefined, timeZone = TZ) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-IN", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

/** "10:00:00" -> "10:00 am" */
export function fmtClock(t: string) {
  const [h, m] = t.split(":").map(Number);
  const d = new Date(Date.UTC(2000, 0, 1, h, m));
  return new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", hour: "numeric", minute: "2-digit" }).format(d);
}

/** "14:00:00", 60 -> "2 pm to 3 pm". Minutes show only when there are any. */
export function fmtSlot(t: string, minutes = 60) {
  const [h, m] = t.split(":").map(Number);
  const at = (x: number) => `${Math.floor(x / 60) % 12 || 12}${x % 60 ? `:${String(x % 60).padStart(2, "0")}` : ""} ${Math.floor(x / 60) % 24 < 12 ? "am" : "pm"}`;
  return `${at(h * 60 + m)} to ${at(h * 60 + m + minutes)}`;
}

/** Slots are evenly spaced, so the gap between two is how long one lasts. */
export function slotLength(slots: { day: string; slot: string | null }[]) {
  const day = slots.find((s) => s.slot)?.day;
  const [a, b] = slots.filter((s) => s.day === day && s.slot).map((s) => { const [h, m] = s.slot!.split(":").map(Number); return h * 60 + m; }).sort((x, y) => x - y);
  return b > a ? b - a : 60;
}

export function fmtWindow(start: string | null, end: string | null, timeZone = TZ) {
  if (!start) return "—";
  return `${fmtDate(start, timeZone)}, ${fmtTime(start, timeZone)}${end ? `–${fmtTime(end, timeZone)}` : ""}`;
}

export type PriceSnapshot = { pricing_type: string; base_amount: number | string };
export function priceLine(p: PriceSnapshot) {
  const amt = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(p.base_amount));
  switch (p.pricing_type) {
    case "free":
      return "Free";
    case "fixed":
      return amt;
    case "inspection":
      return `Inspection ${amt}`;
    case "labour":
      return `Labour from ${amt}`;
    default:
      return Number(p.base_amount) > 0 ? `Quote after visit · inspection ${amt}` : "Quote after visit";
  }
}

export const MAX_PHOTOS = 5;
/** Photos are deleted this long after the job. The rule itself is booking_photos_to_delete() in the database. */
export const PHOTO_DAYS = 7;
export const MIN_DESCRIPTION = 10;
/** This rating or lower needs a reason. */
export const LOW_RATING = 3;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"];

export function inr(n: number | string) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(n));
}

export function timeAgo(iso: string, now = Date.now()) {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}
