import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addDays, format, parseISO } from "date-fns";
import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { todayIn } from "@/lib/utils";
import { fmtTime, type BookingPriority, type BookingStatus } from "@/lib/bookings";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/misc";
import { PriorityBadge, StatusBadge } from "@/components/booking/status";

export const metadata = { title: "Appointments" };

type Named = { name: string };
const one = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? x[0] ?? null : x);

export default async function AppointmentsPage({ searchParams }: { searchParams: { date?: string } }) {
  const { membership } = await requirePermission("admin", "bookings.view_all");
  const sid = membership.society_id;
  const supabase = createClient();
  const { data: society } = await supabase.from("societies").select("timezone").eq("id", sid).single();
  const tz = society?.timezone ?? "Asia/Kolkata";
  const day = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date ?? "") ? searchParams.date! : todayIn(tz);
  const next = format(addDays(parseISO(day), 1), "yyyy-MM-dd");
  const prev = format(addDays(parseISO(day), -1), "yyyy-MM-dd");
  const [{ data: from }, { data: to }] = await Promise.all([
    supabase.rpc("tt_local_ts", { p_society_id: sid, p_date: day, p_time: "00:00" }),
    supabase.rpc("tt_local_ts", { p_society_id: sid, p_date: next, p_time: "00:00" }),
  ]);
  type Row = { id: string; reference: string; status: string; priority: string; scheduled_start: string; scheduled_end: string | null; technician_id: string | null; technicians: unknown; service_categories: unknown; apartments: unknown };
  const { data, error } = from && to
    ? await supabase
        .from("bookings")
        .select("id, reference, status, priority, scheduled_start, scheduled_end, technician_id, technicians(full_name), service_categories(name), apartments(number, buildings(name))")
        .eq("society_id", sid)
        .not("status", "eq", "cancelled")
        .gte("scheduled_start", from as string)
        .lt("scheduled_start", to as string)
        .order("scheduled_start")
        .returns<Row[]>()
    : { data: [] as Row[], error: null };
  if (error) throw new Error(error.message);

  const groups = new Map<string, { name: string; items: Row[] }>();
  for (const b of data ?? []) {
    const key = b.technician_id ?? "none";
    const name = one(b.technicians as unknown as { full_name: string } | null)?.full_name ?? "Unassigned";
    if (!groups.has(key)) groups.set(key, { name, items: [] });
    groups.get(key)!.items.push(b);
  }
  const label = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(parseISO(`${day}T00:00:00Z`));

  return (
    <>
      <PageHeader title="Appointments" description="Scheduled visits for the day, by technician." />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="icon" aria-label="Previous day"><Link href={`/admin/appointments?date=${prev}`}><ChevronLeft /></Link></Button>
        <Button asChild variant="outline" size="icon" aria-label="Next day"><Link href={`/admin/appointments?date=${next}`}><ChevronRight /></Link></Button>
        <span className="font-medium">{label}</span>
        {day !== todayIn(tz) && <Link href="/admin/appointments" className="text-sm text-secondary-foreground underline">Today</Link>}
        <span className="ml-auto text-sm text-muted-foreground">{data?.length ?? 0} visit{data?.length === 1 ? "" : "s"}</span>
      </div>
      {groups.size === 0 ? (
        <p className="rounded-xl border bg-card px-4 py-10 text-center text-sm text-muted-foreground">No visits scheduled.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from(groups.values()).sort((a, b) => a.name.localeCompare(b.name)).map((g) => (
            <section key={g.name} className="rounded-xl border bg-card">
              <h2 className="border-b px-4 py-2.5 font-semibold">{g.name} <span className="text-sm font-normal text-muted-foreground">· {g.items.length}</span></h2>
              <ul className="divide-y">
                {g.items.map((b) => {
                  const apt = one(b.apartments as unknown as { number: string; buildings: Named | Named[] } | null);
                  return (
                    <li key={b.id}>
                      <Link href={`/admin/bookings/${b.id}`} className="flex gap-3 px-4 py-3 hover:bg-muted/60">
                        <span className="w-24 shrink-0 text-sm tabular">{fmtTime(b.scheduled_start, tz)}–{fmtTime(b.scheduled_end, tz)}</span>
                        <span className="min-w-0 flex-1 text-sm">
                          <span className="block font-medium">{one(b.service_categories as unknown as Named | null)?.name} · {apt ? `${one(apt.buildings)?.name} ${apt.number}` : ""}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            {b.reference}
                            <StatusBadge status={b.status as BookingStatus} />
                            {b.priority !== "normal" && <PriorityBadge priority={b.priority as BookingPriority} />}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
