import Link from "next/link";
import { Building2, ClipboardList, Home, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/misc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/ui/stat-card";
import { SocietyStatusBadge } from "@/components/platform/society-status-badge";
import { Button } from "@/components/ui/button";

type Overview = {
  societies: number;
  apartments: number;
  members: number;
  bookings_total: number;
  bookings_30d: number;
  societies_by_status: Record<string, number>;
  per_society: {
    id: string; name: string; code: string; status: "onboarding" | "active" | "suspended" | "deactivated";
    apartments: number; residents: number; technicians: number; bookings: number; bookings_30d: number; has_admin: boolean;
  }[];
};

export default async function PlatformOverviewPage() {
  const { data, error } = await createClient().rpc("platform_overview");
  if (error) throw new Error(error.message);
  const o = data as Overview;
  const onboarding = o.per_society.filter((s) => s.status === "onboarding");
  return (
    <>
      <PageHeader
        title="Platform overview"
        description="All societies on Tap & Toggle. Resident-level data stays inside each society."
        actions={<Button asChild><Link href="/platform/societies?new=1">New society</Link></Button>}
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Societies" value={o.societies} icon={<Building2 />} hint={`${o.societies_by_status.active ?? 0} active`} />
        <StatCard label="Apartments" value={o.apartments} icon={<Home />} />
        <StatCard label="Active members" value={o.members} icon={<Users />} />
        <StatCard label="Bookings (30 days)" value={o.bookings_30d} icon={<ClipboardList />} hint={`${o.bookings_total} all time`} />
      </div>
      <Card className="mt-6">
        <CardHeader><CardTitle>Onboarding</CardTitle></CardHeader>
        <CardContent>
          {onboarding.length === 0 ? (
            <p className="text-sm text-muted-foreground">No societies are onboarding right now.</p>
          ) : (
            <ul className="divide-y">
              {onboarding.map((s) => {
                const steps = [
                  ["Admin", s.has_admin],
                  ["Apartments", s.apartments > 0],
                  ["Residents", s.residents > 0],
                  ["Technicians", s.technicians > 0],
                ] as const;
                const done = steps.filter(([, ok]) => ok).length;
                return (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 py-3">
                    <Link href={`/platform/societies/${s.id}`} className="min-w-0 flex-1 font-medium hover:underline">{s.name}</Link>
                    <div className="flex gap-1.5">
                      {steps.map(([label, ok]) => (
                        <span key={label} className={ok ? "rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground" : "rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"}>
                          {label}
                        </span>
                      ))}
                    </div>
                    <span className="tabular w-10 text-right text-sm text-muted-foreground">{done}/4</span>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card className="mt-6">
        <CardHeader><CardTitle>Societies</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr><th className="py-2 font-medium">Society</th><th className="font-medium">Status</th><th className="text-right font-medium">Apartments</th><th className="text-right font-medium">Residents</th><th className="text-right font-medium">Technicians</th><th className="text-right font-medium">Bookings 30d</th></tr>
            </thead>
            <tbody className="divide-y">
              {o.per_society.map((s) => (
                <tr key={s.id}>
                  <td className="py-2.5"><Link href={`/platform/societies/${s.id}`} className="font-medium hover:underline">{s.name}</Link> <span className="text-xs text-muted-foreground">{s.code}</span></td>
                  <td><SocietyStatusBadge status={s.status} /></td>
                  <td className="tabular text-right">{s.apartments}</td>
                  <td className="tabular text-right">{s.residents}</td>
                  <td className="tabular text-right">{s.technicians}</td>
                  <td className="tabular text-right">{s.bookings_30d}</td>
                </tr>
              ))}
              {o.per_society.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-muted-foreground">No societies yet.</td></tr>}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </>
  );
}
