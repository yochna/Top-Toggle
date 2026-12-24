import Link from "next/link";
import { requireStaff } from "@/lib/auth/context";
import { slotCapacity } from "@/lib/admin";
import { fmtDate, fmtSlot } from "@/lib/bookings";
import { shiftDay } from "@/lib/report-range";
import { todayIn } from "@/lib/utils";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { FilterNav } from "@/components/admin/filter-nav";
import { Badge } from "@/components/ui/badge";

export const metadata = { title: "Time slots" };

export default async function CapacityPage(props: { searchParams: Promise<{ day?: string }> }) {
  const sp = await props.searchParams;
  const ctx = await requireStaff("bookings.view_all");
  const today = todayIn();
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(today, i));
  const day = days.includes(sp.day ?? "") ? sp.day! : today;
  const rows = await slotCapacity(day);
  const mins = rows.length > 1 ? toMin(rows[1].slot) - toMin(rows[0].slot) : 60;
  const booked = rows.reduce((n, r) => n + r.booked, 0), room = rows.reduce((n, r) => n + Math.min(r.max_bookings, r.booked + r.pros_free), 0);
  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader title="Time slots" description={rows.length ? `${booked} of ${room} possible visits booked on ${fmtDate(`${day}T12:00:00Z`)}.` : "How full each time slot is."} actions={ctx.can("settings.manage") ? <Link href="/admin/settings" className="text-sm font-medium text-brand-deep underline underline-offset-4">Change hours and limits</Link> : undefined} />
      <FilterNav label="Day" items={days.map((d, i) => ({ label: i === 0 ? "Today" : i === 1 ? "Tomorrow" : fmtDate(`${d}T12:00:00Z`), href: `/admin/capacity?day=${d}`, active: d === day }))} />
      {rows.length === 0 ? <EmptyState title="Closed" description="No visits are offered on this day." /> : (
        <ul className="divide-y rounded-2xl border bg-card">
          {rows.map((r) => {
            const limit = Math.min(r.max_bookings, r.booked + r.pros_free);
            const full = r.booked >= r.max_bookings || r.pros_free === 0;
            return (
              <li key={r.slot} className="grid items-center gap-x-4 gap-y-2 px-5 py-4 text-sm sm:grid-cols-[9rem_1fr_13rem]">
                <span className="font-semibold">{fmtSlot(r.slot, mins)}</span>
                <span className="flex items-center gap-3"><span className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${limit ? Math.min(100, (r.booked / limit) * 100) : 0}%` }} /></span><span className="w-20 shrink-0 tabular-nums">{r.booked} booked</span></span>
                <span className="flex flex-wrap items-center gap-2 text-muted-foreground sm:justify-end">{r.pros_free} of {r.pros_total} Pros free{r.urgent > 0 && <Badge tone="red">{r.urgent} urgent</Badge>}{r.waiting > 0 && <Badge tone="blue">{r.waiting} to approve</Badge>}{full && <Badge tone="amber">Full</Badge>}</span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-sm text-muted-foreground">Pros count as free when they are approved by a society, on duty that day and have travel time around their other visits.</p>
    </div>
  );
}
const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
