import Link from "next/link";
import { MapPin, Plus } from "lucide-react";
import { requireCustomer } from "@/lib/auth/context";
import { getCatalogue } from "@/lib/catalogue";
import { addressSummary, listAddresses, listMyJobs } from "@/lib/customer";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { JobCard } from "@/components/booking/job-card";

export const metadata = { title: "Home" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default async function CustomerHome() {
  const ctx = await requireCustomer();
  const [cats, active, addresses] = await Promise.all([getCatalogue(), listMyJobs({ active: true, limit: 5 }), listAddresses()]);
  const first = (ctx.profile?.full_name ?? "").split(" ")[0];
  const home = addresses.find((a) => a.is_default) ?? addresses[0];

  return (
    <div className="space-y-8">
      <section>
        <p className="text-sm text-muted-foreground">{greeting()}{first ? `, ${first}` : ""}</p>
        <h1 className="mt-1 font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">What needs fixing?</h1>
        {home ? (
          <Link href="/app/addresses" className="mt-2 inline-flex max-w-full items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span className="truncate">{home.label}: {addressSummary(home)}</span>
          </Link>
        ) : (
          <Link href="/app/addresses/new?next=/app" className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-brand-deep underline-offset-4 hover:underline">
            <MapPin className="h-4 w-4" aria-hidden />Add your address to get started
          </Link>
        )}
        {home && !home.served && (
          <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">We don&apos;t cover pincode {home.pincode} yet, so jobs can&apos;t be posted there.</p>
        )}
        <ul className="mt-5 grid grid-cols-4 gap-x-2 gap-y-4">
          {cats.map((c) => (
            <li key={c.id}>
              <Link href={`/app/book?service=${c.id}`} className="group flex flex-col items-center gap-1.5 text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-card text-brand-deep shadow-card ring-1 ring-border transition group-hover:ring-primary/50 group-active:scale-95">
                  <Icon name={c.icon} className="h-6 w-6" />
                </span>
                <span className="text-xs font-medium leading-tight">{c.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <div className="mb-3 flex items-end justify-between">
          <h2 className="font-display text-lg font-bold">Active jobs</h2>
          {active.length > 0 && <Link href="/app/jobs" className="text-sm text-brand-deep hover:underline">See all</Link>}
        </div>
        {active.length ? (
          <ul className="space-y-2.5">{active.map((j) => <li key={j.id}><JobCard href={`/app/jobs/${j.id}`} job={j} /></li>)}</ul>
        ) : (
          <div className="rounded-2xl border border-dashed bg-card p-5">
            <p className="font-medium">No active jobs</p>
            <p className="mt-0.5 text-sm text-muted-foreground">Post one and Pros who work near you will see it.</p>
            <Button asChild className="mt-4"><Link href="/app/book"><Plus />What needs repair?</Link></Button>
          </div>
        )}
      </section>
    </div>
  );
}
