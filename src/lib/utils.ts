import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });

export function formatINR(value: number | string | null | undefined) {
  const n = typeof value === "string" ? Number(value) : value ?? 0;
  return inr.format(Number.isFinite(n) ? n : 0);
}

export function initials(name: string | null | undefined) {
  if (!name) return "?";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

/** True once a moment has passed. */
export const isPast = (iso: string | null | undefined, now = Date.now()) => !!iso && new Date(iso).getTime() < now;

export const daysSince = (iso: string, now = Date.now()) => (now - new Date(iso).getTime()) / 86400_000;

/** YYYY-MM-DD for "today" in the business timezone (server clocks run in UTC). */
export function todayIn(timeZone = "Asia/Kolkata", date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
