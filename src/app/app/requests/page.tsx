import Link from "next/link";
import { ChevronRight, ClipboardList, Plus } from "lucide-react";
import { requirePortal } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { Icon } from "@/components/icons";
import { PriorityBadge, StatusBadge } from "@/components/booking/status";
import { OPEN_STATUSES, fmtWindow, type BookingPriority, type BookingStatus } from "@/lib/bookings";

export const metadata = { title: "My Requests" };

export default async function MyRequestsPage({ searchParams }: { searchParams: { view?: string } }) {
  const { membership } = await requirePortal("resident");
  const past = searchParams.view === "past";
  let q = createClient()
    .from("bookings")
    .select("id, reference, status, priority, description, preferred_start, preferred_end, scheduled_start, scheduled_end, created_at, service_categories(name, icon), service_subcategories(name)")
    .eq("society_id", membership.society_id)
    .order("created_at", { ascending: false })
    .limit(100);
  q = past ? q.in("status", ["closed", "cancelled"]) : q.in("status", OPEN_STATUSES);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  type Row = NonNullable<typeof data>[number];
  const cat = (r: Row) => (Array.isArray(r.service_categories) ? r.service_categories[0] : r.service_categories) as { name: string; icon: string } | null;
  const sub = (r: Row) => (Array.isArray(r.service_subcategories) ? r.service_subcategories[0] : r.service_subcategories) as { name: string } | null;
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">My Requests</h1>
        <Button asChild size="sm"><Link href="/app/book"><Plus />New</Link></Button>
      </div>
      <div className="flex gap-1 text-sm" role="tablist">
        {[["", "Active"], ["past", "Past"]].map(([v, label]) => (
          <Link key={v} role="tab" aria-selected={past === (v === "past")} href={v ? `/app/requests?view=${v}` : "/app/requests"} className={`rounded-full px-3 py-1.5 ${past === (v === "past") ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground"}`}>
            {label}
          </Link>
        ))}
      </div>
      {data?.length ? (
        <ul className="space-y-3">
          {data.map((r) => (
            <li key={r.id}>
              <Link href={`/app/requests/${r.id}`} className="flex items-center gap-3 rounded-2xl border bg-card p-4 shadow-card">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground"><Icon name={cat(r)?.icon ?? "wrench"} className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{cat(r)?.name}{sub(r) ? ` · ${sub(r)!.name}` : ""}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={r.status as BookingStatus} />
                    <PriorityBadge priority={r.priority as BookingPriority} />
                  </div>
                  <div className="mt-1 truncate text-xs text-muted-foreground">
                    {r.reference} · {fmtWindow(r.scheduled_start ?? r.preferred_start, r.scheduled_end ?? r.preferred_end)}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={<ClipboardList />}
          title={past ? "No past requests" : "No active requests"}
          description={past ? "Closed and cancelled requests appear here." : "Something broken? Raise a request and the society office will send a technician."}
          action={past ? undefined : <Button asChild><Link href="/app/book">Book a service</Link></Button>}
        />
      )}
    </div>
  );
}
