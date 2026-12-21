import Link from "next/link";
import { Bell, Building2, ChevronRight, Headphones } from "lucide-react";
import { requirePortal } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { getMyApartments } from "@/lib/resident";
import { Icon } from "@/components/icons";
import { EmptyState } from "@/components/ui/misc";
import { StatusBadge } from "@/components/booking/status";
import { OPEN_STATUSES, type BookingStatus } from "@/lib/bookings";

export const metadata = { title: "Home" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default async function ResidentHomePage() {
  const { ctx, membership } = await requirePortal("resident");
  const supabase = createClient();
  const [apartments, { data: categories }, { data: settings }, { data: active }] = await Promise.all([
    getMyApartments(membership.society_id, membership.member_id),
    supabase
      .from("service_categories")
      .select("id, slug, name, icon, description")
      .eq("society_id", membership.society_id)
      .eq("is_active", true)
      .eq("resident_visible", true)
      .is("deleted_at", null)
      .order("display_order"),
    supabase.from("society_settings").select("emergency_contact_phone").eq("society_id", membership.society_id).maybeSingle(),
    supabase
      .from("bookings")
      .select("id, reference, status, service_categories(name)")
      .eq("society_id", membership.society_id)
      .in("status", OPEN_STATUSES)
      .order("created_at", { ascending: false })
      .limit(3),
  ]);
  const catName = (x: unknown) => ((Array.isArray(x) ? x[0] : x) as { name: string } | null)?.name ?? "";
  const first = (ctx.profile?.full_name ?? "").split(" ")[0];
  const home = apartments[0];

  return (
    <div className="space-y-7">
      <section>
        <p className="text-sm text-muted-foreground">{greeting()}{first ? `, ${first}` : ""}</p>
        {home ? (
          <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium">
            <Building2 className="h-4 w-4 text-primary" />
            {home.building} · Flat {home.number}
            {apartments.length > 1 && <span className="text-muted-foreground">+{apartments.length - 1} more</span>}
          </p>
        ) : (
          <p className="mt-1 text-sm text-amber-700">Your flat isn't linked yet. Ask the society office to add you to your apartment.</p>
        )}
      </section>

      <section aria-labelledby="fix">
        <h1 id="fix" className="text-2xl font-semibold">What needs fixing?</h1>
        {categories?.length ? (
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {categories.map((c) => (
              <li key={c.id}>
                <Link
                  href={home ? `/app/book?service=${c.id}` : "#"}
                  aria-disabled={!home}
                  className="flex h-full items-center gap-3 rounded-2xl border bg-card p-3.5 shadow-card transition-colors hover:border-primary/40 aria-disabled:pointer-events-none aria-disabled:opacity-60"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
                    <Icon name={c.icon} className="h-5 w-5" />
                  </span>
                  <span className="text-[15px] font-medium leading-tight">{c.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState className="mt-4" title="No services yet" description="Your society hasn't switched on any services." />
        )}
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border bg-card p-4">
          <div className="flex items-center gap-3">
            <Bell className="h-5 w-5 text-primary" />
            <div className="flex-1 text-sm font-medium">Active requests</div>
            <Link href="/app/requests" className="text-xs text-secondary-foreground underline">See all</Link>
          </div>
          {active?.length ? (
            <ul className="mt-2 divide-y">
              {active.map((b) => (
                <li key={b.id}>
                  <Link href={`/app/requests/${b.id}`} className="flex items-center gap-2 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{catName(b.service_categories)} <span className="text-muted-foreground">· {b.reference}</span></span>
                    <StatusBadge status={b.status as BookingStatus} />
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 pl-8 text-sm text-muted-foreground">None right now</p>
          )}
        </div>
        <div className="flex items-center gap-3 rounded-2xl border bg-card p-4">
          <Headphones className="h-5 w-5 text-primary" />
          <div className="text-sm">
            <div className="font-medium">Need help?</div>
            <div className="text-muted-foreground">
              {settings?.emergency_contact_phone ? <a className="underline" href={`tel:${settings.emergency_contact_phone}`}>Call the society office</a> : "Contact your society office"}
              {" · "}<Link href="/app/complaints" className="underline">Complaints</Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
