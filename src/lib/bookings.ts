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
  open: "Finding a Pro",
  assigned: "Pro assigned",
  on_the_way: "Pro on the way",
  arrived: "Pro arrived",
  in_progress: "Work in progress",
  awaiting_approval: "Estimate to approve",
  work_completed: "Work completed",
  closed: "Closed",
  cancelled: "Cancelled",
};

/** Pro-facing labels. */
export const PRO_STATUS_LABEL: Record<BookingStatus, string> = {
  open: "Open",
  assigned: "Claimed",
  on_the_way: "On the way",
  arrived: "Arrived",
  in_progress: "Working",
  awaiting_approval: "Waiting for approval",
  work_completed: "Completed",
  closed: "Closed",
  cancelled: "Cancelled",
};

export const STATUS_TONE: Record<BookingStatus, "neutral" | "green" | "blue" | "amber" | "red" | "violet"> = {
  open: "amber",
  assigned: "blue",
  on_the_way: "violet",
  arrived: "violet",
  in_progress: "violet",
  awaiting_approval: "amber",
  work_completed: "green",
  closed: "neutral",
  cancelled: "red",
};

export const ACTIVE_STATUSES: BookingStatus[] = ["open", "assigned", "on_the_way", "arrived", "in_progress", "awaiting_approval", "work_completed"];
/** A Pro is attached and the job is not finished. */
export const LIVE_STATUSES: BookingStatus[] = ["assigned", "on_the_way", "arrived", "in_progress", "awaiting_approval", "work_completed"];

/** Customer-facing progress steps. */
export const PROGRESS: { key: BookingStatus[]; label: string }[] = [
  { key: ["open"], label: "Request sent" },
  { key: ["assigned"], label: "Pro accepted" },
  { key: ["on_the_way", "arrived"], label: "On the way" },
  { key: ["in_progress", "awaiting_approval"], label: "Working" },
  { key: ["work_completed", "closed"], label: "Done" },
];

export function progressIndex(s: BookingStatus) {
  return PROGRESS.findIndex((p) => p.key.includes(s));
}

export const PRIORITY_LABEL: Record<BookingPriority, string> = { normal: "Normal", urgent: "Urgent", emergency: "Emergency" };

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
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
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
