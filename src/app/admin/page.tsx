import Link from "next/link";
import { AlertTriangle, CheckCircle2, CircleDashed, ClipboardList, Clock, Hammer, UserX } from "lucide-react";
import { requirePortal } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/misc";
import { StatCard } from "@/components/ui/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Dashboard" };

export default async function AdminDashboard() {
  const { membership, can } = await requirePortal("admin");
  const sid = membership.society_id;
  const supabase = createClient();
  const count = (q: PromiseLike<{ count: number | null }>) => q.then((r) => r.count ?? 0);
  const head = { count: "exact" as const, head: true };

  const [buildings, apartments, residents, technicians, pricing, open, unassigned, inProgress, completed] = await Promise.all([
    count(supabase.from("buildings").select("id", head).eq("society_id", sid).is("deleted_at", null)),
    count(supabase.from("apartments").select("id", head).eq("society_id", sid).is("deleted_at", null)),
    can("residents.view") ? count(supabase.from("apartment_residents").select("id", head).eq("society_id", sid).eq("status", "active")) : Promise.resolve(0),
    can("technicians.view") ? count(supabase.from("technicians").select("id", head).eq("society_id", sid).eq("is_active", true)) : Promise.resolve(0),
    count(supabase.from("service_pricing").select("id", head).eq("society_id", sid).eq("is_active", true)),
    count(supabase.from("bookings").select("id", head).eq("society_id", sid).in("status", ["submitted", "received"])),
    count(supabase.from("bookings").select("id", head).eq("society_id", sid).is("technician_id", null).not("status", "in", "(closed,cancelled)")),
    count(supabase.from("bookings").select("id", head).eq("society_id", sid).in("status", ["confirmed", "on_the_way", "arrived", "in_progress", "awaiting_approval"])),
    count(supabase.from("bookings").select("id", head).eq("society_id", sid).in("status", ["work_completed", "closed"])),
  ]);

  const setup = [
    { label: "Add towers and apartments", done: buildings > 0 && apartments > 0, href: "/admin/buildings", show: can("structure.manage") },
    { label: "Add residents (or import a CSV)", done: residents > 0, href: "/admin/residents", show: can("residents.manage") },
    { label: "Add technicians and their skills", done: technicians > 0, href: "/admin/technicians", show: can("technicians.manage") },
    { label: "Set prices for services", done: pricing > 0, href: "/admin/pricing", show: can("pricing.manage") },
  ].filter((s) => s.show);
  const setupLeft = setup.filter((s) => !s.done).length;

  return (
    <>
      <PageHeader title="Dashboard" description={`Service operations for ${membership.society_name}.`} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="New requests" value={open} icon={<ClipboardList />} />
        <StatCard label="Unassigned" value={unassigned} icon={<UserX />} tone={unassigned ? "warning" : "default"} />
        <StatCard label="In progress" value={inProgress} icon={<Hammer />} />
        <StatCard label="Completed" value={completed} icon={<CheckCircle2 />} />
      </div>

      {setup.length > 0 && setupLeft > 0 && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Finish setting up</CardTitle>
            <p className="text-sm text-muted-foreground">{setupLeft} of {setup.length} steps left before residents can book.</p>
          </CardHeader>
          <CardContent>
            <ul className="divide-y rounded-lg border">
              {setup.map((s) => (
                <li key={s.label}>
                  <Link href={s.href} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-background">
                    {s.done ? <CheckCircle2 className="h-5 w-5 text-primary" /> : <CircleDashed className="h-5 w-5 text-muted-foreground" />}
                    <span className={s.done ? "text-muted-foreground line-through" : "font-medium"}>{s.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Apartments" value={apartments} icon={<Clock />} hint={`${buildings} tower${buildings === 1 ? "" : "s"}`} />
        <StatCard label="Residents" value={residents} icon={<CheckCircle2 />} />
        <StatCard label="Technicians" value={technicians} icon={technicians ? <Hammer /> : <AlertTriangle />} tone={technicians ? "default" : "warning"} />
      </div>
    </>
  );
}
