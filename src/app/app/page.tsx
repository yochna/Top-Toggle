import Link from "next/link";
import { MapPin } from "lucide-react";
import { requireCustomer } from "@/lib/auth/context";
import { getCatalogue } from "@/lib/catalogue";
import { addressSummary, listAddresses, listMyJobs } from "@/lib/customer";
import { Icon } from "@/components/icons";
import { HowItWorks } from "@/components/ui/how-it-works";
import { currentVisitCharge } from "@/lib/visit-fee";
import { inr } from "@/lib/bookings";
import { JobCard } from "@/components/booking/job-card";

export const metadata = { title: "Home" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default async function CustomerHome() {
  const ctx = await requireCustomer();
  const [cats, active, addresses, visit] = await Promise.all([getCatalogue(), listMyJobs({ active: true, limit: 5 }), listAddresses(), currentVisitCharge()]);
  const first = (ctx.profile?.full_name ?? "").split(" ")[0];
  const home = addresses.find((a) => a.is_default) ?? addresses[0];

  return (
    <div className="space-y-8">
      {active.length > 0 && (
        <section>
          <h2 className="mb-3 font-display text-lg font-bold">Your job{active.length > 1 ? "s" : ""}</h2>
          <ul className="space-y-2.5">{active.map((j) => <li key={j.id}><JobCard href={`/app/jobs/${j.id}`} job={j} /></li>)}</ul>
        </section>
      )}
      <section>
        <p className="text-sm text-muted-foreground">{greeting()}{first ? `, ${first}` : ""}</p>
        <h1 className="mt-1 font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">What needs repair?</h1>
        <p className="mt-1 text-sm text-muted-foreground">Tap one to book. Booking is free.</p>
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
        <ul className="mt-5 grid grid-cols-2 gap-3">
          {cats.map((c) => (
            <li key={c.id}>
              <Link href={`/app/book?service=${c.id}`} className="flex h-full items-center gap-3 rounded-2xl border bg-card p-4 transition hover:border-primary/40 active:scale-[.98]">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-mint text-brand-deep"><Icon name={c.icon} className="h-6 w-6" /></span>
                <span className="font-medium leading-tight">{c.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {active.length === 0 && (
        <HowItWorks steps={[
          "Tell us the problem, your address and a time.",
          "A nearby Pro takes your job. You see who's coming.",
          visit > 0 ? `Pay your Pro ${inr(visit)} when they arrive.` : "Your Pro checks the problem with you.",
          "Pay for the work once it's done.",
        ]} />
      )}
    </div>
  );
}
