import Link from "next/link";
import { MapPin } from "lucide-react";
import { requireCustomer } from "@/lib/auth/context";
import { getCatalogue } from "@/lib/catalogue";
import { addressSummary, listAddresses, listMyJobs } from "@/lib/customer";
import { ServiceArt } from "@/components/service-art";
import { HowItWorks } from "@/components/ui/how-it-works";
import { currentVisitCharges } from "@/lib/visit-fee";
import { inr } from "@/lib/bookings";
import { TrustNote } from "@/components/booking/trust-note";
import { JobCard } from "@/components/booking/job-card";

export const metadata = { title: "Home" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default async function CustomerHome() {
  const ctx = await requireCustomer();
  const [cats, { rows: active }, addresses, charges] = await Promise.all([getCatalogue(), listMyJobs("active", 5), listAddresses(), currentVisitCharges()]);
  const first = (ctx.profile?.full_name ?? "").split(" ")[0];
  const home = addresses.find((a) => a.is_default) ?? addresses[0];

  return (
    <div className="space-y-8">
      {active.length > 0 && (
        <section>
          <h2 className="mb-3 font-display text-lg font-bold">Your booking{active.length > 1 ? "s" : ""}</h2>
          <ul className="space-y-2.5">{active.map((j) => <li key={j.id}><JobCard href={`/app/jobs/${j.id}`} job={j} /></li>)}</ul>
        </section>
      )}
      <section>
        <p className="text-sm text-muted-foreground">{greeting()}{first ? `, ${first}` : ""}</p>
        <h1 className="mt-1 font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">What needs repair?</h1>
        <p className="mt-1 text-sm text-muted-foreground">Tap one to book. You pay nothing until we approve it.</p>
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
          <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">We don&apos;t cover pincode {home.pincode} yet, so you can&apos;t book there.</p>
        )}
        <TrustNote society={home?.society ?? null} className="mt-5" />
        <ul className="mt-5 grid grid-cols-2 gap-3">
          {cats.map((c) => (
            <li key={c.id}>
              <Link href={`/app/book?service=${c.id}`} className="group block h-full overflow-hidden rounded-3xl border bg-card transition hover:border-primary/40 hover:shadow-raised active:scale-[.98]">
                <ServiceArt icon={c.icon} className="h-28 sm:h-36" />
                <span className="block px-4 py-3.5 text-lg font-bold leading-tight tracking-[-0.02em]">{c.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {active.length === 0 && (
        <HowItWorks steps={[
          "Describe the problem, add a photo and choose a time.",
          "Our team approves it, and it goes to a society-approved Pro who is free.",
          charges.standard > 0 ? `Pay the ${inr(charges.standard)} visit charge by UPI. Then your Pro sets off.` : "Your Pro sets off at the time you chose.",
          "You approve any extra work, and give a code only when you're happy.",
        ]} />
      )}
    </div>
  );
}
