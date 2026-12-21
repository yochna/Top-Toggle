import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/misc";
import { BookingsTable, type BookingRow } from "@/components/admin/bookings";
import type { BookingPriority, BookingStatus } from "@/lib/bookings";

export const metadata = { title: "Bookings" };

const VIEWS: { key: string; label: string; statuses: BookingStatus[] | null }[] = [
  { key: "new", label: "New", statuses: ["submitted", "received"] },
  { key: "scheduled", label: "Scheduled", statuses: ["assigned", "confirmed"] },
  { key: "active", label: "In progress", statuses: ["on_the_way", "arrived", "in_progress", "awaiting_approval", "work_completed"] },
  { key: "closed", label: "Closed", statuses: ["closed"] },
  { key: "cancelled", label: "Cancelled", statuses: ["cancelled"] },
  { key: "all", label: "All", statuses: null },
];

type Named = { name: string };
const one = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? x[0] ?? null : x);

export default async function BookingsPage({ searchParams }: { searchParams: { view?: string } }) {
  const session = await requirePermission("admin", "bookings.view_all");
  const sid = session.membership.society_id;
  const view = VIEWS.find((v) => v.key === searchParams.view) ?? VIEWS[0];
  const supabase = createClient();
  let q = supabase
    .from("bookings")
    .select("id, reference, status, priority, preferred_start, preferred_end, scheduled_start, scheduled_end, created_at, service_categories(name), apartments(number, buildings(name)), technicians(full_name)")
    .eq("society_id", sid)
    .order("priority", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(500);
  if (view.statuses) q = q.in("status", view.statuses);
  const [{ data, error }, counts] = await Promise.all([
    q,
    Promise.all(
      VIEWS.filter((v) => v.statuses && ["new", "scheduled", "active"].includes(v.key)).map(async (v) => {
        const { count } = await supabase.from("bookings").select("id", { count: "exact", head: true }).eq("society_id", sid).in("status", v.statuses!);
        return [v.key, count ?? 0] as const;
      }),
    ),
  ]);
  if (error) throw new Error(error.message);
  const countOf = Object.fromEntries(counts);
  const rows: BookingRow[] = (data ?? []).map((b) => {
    const apt = one(b.apartments as unknown as { number: string; buildings: Named | Named[] } | null);
    return {
      id: b.id,
      reference: b.reference,
      status: b.status,
      priority: b.priority as BookingPriority,
      service: one(b.service_categories as unknown as Named | null)?.name ?? "",
      flat: apt ? `${one(apt.buildings)?.name ?? ""} · ${apt.number}` : "",
      technician: one(b.technicians as unknown as { full_name: string } | null)?.full_name ?? null,
      start: b.scheduled_start ?? b.preferred_start,
      end: b.scheduled_end ?? b.preferred_end,
      createdAt: b.created_at,
    };
  });
  return (
    <>
      <PageHeader
        title="Bookings"
        description="Every service request in your society."
        actions={session.can("bookings.create_for_others") ? <Button asChild><Link href="/admin/bookings/new"><Plus />New booking</Link></Button> : undefined}
      />
      <nav className="mb-4 flex gap-1 overflow-x-auto text-sm" aria-label="Booking views">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            href={`/admin/bookings?view=${v.key}`}
            aria-current={v.key === view.key ? "page" : undefined}
            className={`whitespace-nowrap rounded-full px-3 py-1.5 ${v.key === view.key ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-muted"}`}
          >
            {v.label}
            {countOf[v.key] ? <span className="ml-1.5 rounded-full bg-card px-1.5 text-xs tabular">{countOf[v.key]}</span> : null}
          </Link>
        ))}
      </nav>
      <BookingsTable rows={rows} />
    </>
  );
}
