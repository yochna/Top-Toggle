import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import { todayIn } from "@/lib/utils";

export const PRESETS = [
  { key: "7d", label: "7 days", days: 7 },
  { key: "30d", label: "30 days", days: 30 },
  { key: "90d", label: "90 days", days: 90 },
  { key: "365d", label: "12 months", days: 365 },
] as const;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-12-24", -1 -> "2026-12-23" */
export const shiftDay = (day: string, by: number) => format(addDays(parseISO(day), by), "yyyy-MM-dd");

/** Resolves ?range= / ?from=&to= into an inclusive local date range (max 366 days). */
export function resolveRange(sp: { range?: string; from?: string; to?: string }, tz = "Asia/Kolkata") {
  const today = todayIn(tz);
  if (sp.from && sp.to && ISO.test(sp.from) && ISO.test(sp.to)) {
    let from = sp.from, to = sp.to > today ? today : sp.to;
    if (from > to) [from, to] = [to, from];
    if (differenceInCalendarDays(parseISO(to), parseISO(from)) > 365) from = format(addDays(parseISO(to), -365), "yyyy-MM-dd");
    return { from, to, preset: null as string | null };
  }
  const p = PRESETS.find((x) => x.key === sp.range) ?? PRESETS[1];
  return { from: format(addDays(parseISO(today), -(p.days - 1)), "yyyy-MM-dd"), to: today, preset: p.key as string | null };
}
