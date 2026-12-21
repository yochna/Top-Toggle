"use client";

import { cn } from "@/lib/utils";
import { fmtClock } from "@/lib/bookings";

export type SlotRow = { day: string; slot: string | null; available: boolean; reason: string | null };

const dayFmt = new Intl.DateTimeFormat("en-IN", { weekday: "short", timeZone: "UTC" });
const numFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export function SlotPicker({ slots, date, slot, onChange }: { slots: SlotRow[]; date: string | null; slot: string | null; onChange: (date: string, slot: string | null) => void }) {
  const days = Array.from(new Set(slots.map((s) => s.day)));
  const open = (d: string) => slots.some((s) => s.day === d && s.available);
  const current = date ?? days.find(open) ?? null;
  const daySlots = slots.filter((s) => s.day === current && s.slot);
  const closed = slots.find((s) => s.day === current && !s.slot);
  return (
    <div className="space-y-4">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="listbox" aria-label="Day">
        {days.map((d) => {
          const dt = new Date(`${d}T00:00:00Z`);
          const on = d === current;
          const avail = open(d);
          return (
            <button
              key={d}
              type="button"
              role="option"
              aria-selected={on}
              disabled={!avail}
              onClick={() => onChange(d, null)}
              className={cn(
                "flex w-16 shrink-0 flex-col items-center rounded-xl border py-2 text-sm",
                on ? "border-primary bg-secondary text-secondary-foreground" : "bg-card",
                !avail && "opacity-40",
              )}
            >
              <span className="text-xs">{dayFmt.format(dt)}</span>
              <span className="font-semibold">{numFmt.format(dt)}</span>
            </button>
          );
        })}
      </div>
      {closed ? (
        <p className="text-sm text-muted-foreground">{closed.reason === "holiday" ? "Society holiday — no visits." : "No visits on this day."}</p>
      ) : daySlots.length ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Time">
          {daySlots.map((s) => {
            const on = s.slot === slot && s.day === date;
            return (
              <button
                key={s.slot}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={!s.available}
                onClick={() => onChange(s.day, s.slot)}
                className={cn("rounded-xl border px-3 py-3 text-sm font-medium", on ? "border-primary bg-primary text-primary-foreground" : "bg-card", !s.available && "text-muted-foreground line-through opacity-50")}
              >
                {fmtClock(s.slot!)}
                {s.reason === "full" && <span className="ml-1 text-[11px] font-normal no-underline">Full</span>}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No slots available. Try another day.</p>
      )}
    </div>
  );
}
