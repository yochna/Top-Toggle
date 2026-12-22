import Link from "next/link";
import { ChevronRight, Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/icons";
import { HeroDemo } from "@/components/marketing/hero-demo";
import { EstimateDemo } from "@/components/marketing/estimate-demo";
import { bookHref } from "@/lib/book-link";
import { inr } from "@/lib/bookings";
import { paymentsConfig } from "@/lib/payments/service";
import { publicVisitCharge } from "@/lib/visit-fee";
import { PincodeCheck } from "@/components/marketing/pincode-check";
import { getCatalogue, getServedAreas, type CatalogueCategory, type ServedArea } from "@/lib/catalogue";

// Public catalogue and area lists are cached for 5 minutes; staff edits
// revalidate the tags in src/lib/actions/admin.ts.
export const revalidate = 300;

/*
 * Every promise on this page is enforced in the database. If you change one,
 * change the rule it points to (see docs/PROGRESS.md › "Landing page claims").
 */
const promises = (visit: string, online: boolean) => [
  {
    claim: "A nearby Pro accepts your request.",
    how: "Pros nearby who do this kind of work see your request. The first to take it gets the job, and you see who's coming.",
  },
  {
    claim: "You see the visit charge before you book.",
    how: `${visit} is shown before you confirm, and added only when the Pro reaches you. Cancel before that and you owe nothing. If nobody turned up, say so in the app and the charge goes on hold.`,
  },
  {
    claim: "Nothing extra without your yes.",
    how: "Need parts or more work? The Pro sends an itemised estimate. The job pauses until you approve it.",
  },
  {
    claim: "Your address stays private until a Pro takes the job.",
    how: "Pros browsing open jobs see the area, pincode and distance only. The street address and phone go to the one Pro who claims it.",
  },
  {
    claim: "Pay for the work once it's done.",
    how: `You pay the visit charge when the Pro arrives, and the rest after the work, in cash or by UPI${online ? ", or online from the job page once the work is done" : ""}. Each payment gets a receipt in the app.`,
  },
  {
    claim: "If it isn't right, tell us.",
    how: "Rate every visit and raise a complaint from the job page. Our support team can book a free revisit.",
  },
];

const PRO_STEPS = [
  { title: "Tell us what you do", body: "Your skills, your base location and how far you'll travel." },
  { title: "Send your photo ID", body: "Only our verification team can open it. They check it before you can take jobs." },
  { title: "Go on duty", body: "Once you're verified, open jobs near you appear in your pool, with the area, time slot and distance." },
  { title: "Claim the ones you want", body: "First to claim gets the job. Plans changed? Release it back with a reason." },
];

/* Answers describe what the app actually does; keep them in step with it. */
const faq = (visit: string, online: boolean) => [
  {
    q: "Who comes to my home?",
    a: "An independent Pro who works in your area. Our team checks their photo ID before they can take any job. Once a Pro takes your job you see their name, photo and rating, and their phone number while the job is active.",
  },
  {
    q: "How is the price decided?",
    a: `Common jobs have a fixed price, listed above and shown again while you book. Anything else is quoted: the Pro checks the problem and sends an itemised estimate. Parts or extra work are added only if you approve it in the app. ${visit} is added once the Pro reaches you.`,
  },
  {
    q: "When and how do I pay?",
    a: `You pay nothing to book. The visit charge is paid to the Pro when they arrive, before they start. You pay for the work once it's done. Pay in cash or by UPI, which goes straight to the Pro${online ? ", or pay for the work online from the job page" : ""}. A receipt appears on your job each time.`,
  },
  {
    q: "What if my problem isn't on the list?",
    a: "Choose Something else, describe it in your own words and add a photo if it helps. Pros see your description, and you get an estimate to approve before any work is charged.",
  },
  {
    q: "What if the problem comes back?",
    a: "Raise a complaint from the job page. Our support team reviews it and can book a free revisit, offered first to the Pro who did the work.",
  },
  {
    q: "Is this an emergency service?",
    a: "No. For fire, gas leaks, sparking or flooding, call 112 first. Some services accept urgent requests, which go to nearby Pros straight away, but nobody is guaranteed to be free.",
  },
];

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (e) {
    console.error("[landing]", e);
    return null;
  }
}

/** "Plumbers and electricians" when every trade name reads as a person; otherwise null. */
function tradesLine(cats: CatalogueCategory[]): string | null {
  const names = cats.map((c) => c.name.trim());
  if (!names.length || !names.every((n) => /(er|ian|ist)$/i.test(n))) return null;
  const plural = names.map((n, i) => (i === 0 ? n : n.toLowerCase()) + "s");
  return plural.length === 1 ? plural[0] : `${plural.slice(0, -1).join(", ")} and ${plural[plural.length - 1]}`;
}

function areasLine(areas: ServedArea[]): string | null {
  if (!areas.length) return null;
  const cities = [...new Set(areas.map((a) => a.city))];
  return cities.map((city) => `${areas.filter((a) => a.city === city).map((a) => a.area).join(", ")} in ${city}`).join("; ");
}

export default async function LandingPage() {
  const [catalogue, areas, charge] = await Promise.all([safe(getCatalogue), safe(getServedAreas), safe(publicVisitCharge)]);
  const visit = charge ? `A ${inr(charge)} visit charge` : "The visit charge";
  const online = paymentsConfig()?.mode === "live";
  const trades = catalogue ? tradesLine(catalogue) : null;
  const served = areas ? areasLine(areas) : null;

  return (
    <main>
      {/* Hero */}
      <section className="mx-auto grid max-w-6xl gap-10 px-5 pb-16 pt-8 md:grid-cols-[1.15fr_1fr] md:items-center md:gap-12 md:pb-24 md:pt-14">
        <div>
          <h1 className="max-w-[13ch] text-balance font-display text-[2.75rem] font-extrabold leading-[0.98] tracking-[-0.035em] text-brand-charcoal sm:text-6xl lg:text-[4.5rem]">
            Tell us what needs repair. A nearby Pro takes it.
          </h1>
          <p className="mt-6 max-w-[46ch] text-lg leading-relaxed text-brand-muted">
            {trades ? `${trades} near you.` : "Home repairs near you."} Describe what&apos;s wrong, pick a time, and Pros
            who work in your area get it straight away. You&apos;ll know who&apos;s coming and when.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="xl" className="rounded-xl px-7 text-[15px]"><Link href="/app/book">Tell us what needs repair</Link></Button>
            <Button asChild size="xl" variant="outline" className="rounded-xl px-7 text-[15px]"><Link href="/pro/join">Join as a Pro</Link></Button>
          </div>
          <div className="mt-10">
            <p className="mb-2.5 text-sm font-medium text-brand-charcoal">Do we cover your area?</p>
            <PincodeCheck />
            {served && <p className="mt-3 max-w-[46ch] text-sm text-brand-muted">Now serving {served}.</p>}
          </div>
        </div>
        <HeroDemo />
      </section>

      {/* Services: the live rate card */}
      <section id="services" className="border-t bg-white">
        <div className="mx-auto max-w-6xl px-5 py-16 md:py-24">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-bold leading-tight tracking-[-0.02em] sm:text-4xl">Rate card</h2>
            <p className="mt-3 text-brand-muted">
              Choose a job to book it. The price here is saved with your job, and parts or extra work are added only
              through an estimate you approve. {visit} applies once the Pro reaches you.
            </p>
          </div>
          {catalogue === null ? (
            <p className="mt-10 rounded-xl border border-dashed p-6 text-brand-muted">The rate card couldn&apos;t load right now. Refresh to try again.</p>
          ) : catalogue.length === 0 ? (
            <p className="mt-10 rounded-xl border border-dashed p-6 text-brand-muted">No services are open for booking yet.</p>
          ) : (
            <div className="mt-12 grid gap-x-14 gap-y-12 lg:grid-cols-2">
              {catalogue.map((c) => (
                <section key={c.id} aria-labelledby={`rc-${c.id}`}>
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-mint text-brand-deep">
                      <Icon name={c.icon} className="h-5 w-5" />
                    </span>
                    <h3 id={`rc-${c.id}`} className="font-display text-xl font-semibold">{c.name}</h3>
                    {c.allowEmergency && (
                      <span className="ml-auto inline-flex items-center gap-1 text-sm text-[#9a5b00]">
                        <Siren className="h-3.5 w-3.5" aria-hidden /> Urgent requests
                      </span>
                    )}
                  </div>
                  <ul className="mt-4 divide-y divide-brand-charcoal/10 border-y border-brand-charcoal/10">
                    {c.subs.map((sub) => {
                      const price = sub.price ?? c.price;
                      return (
                        <li key={sub.id}>
                          <Link href={bookHref(c.id, sub.id)} className="group -mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-brand-mint/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            <span className="flex-1">{sub.name}</span>
                            <span className="shrink-0 font-medium tabular-nums text-brand-deep">{price ?? "Quote after visit"}</span>
                            <ChevronRight className="h-4 w-4 shrink-0 text-brand-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
          <div className="mt-10">
            <Button asChild size="lg" className="rounded-xl"><Link href="/app/book">Find a Pro for this</Link></Button>
          </div>
        </div>
      </section>

      {/* Promises, each with the rule behind it */}
      <section className="mx-auto max-w-6xl px-5 py-16 md:py-24">
        <h2 className="max-w-[20ch] font-display text-3xl font-bold leading-tight tracking-[-0.02em] sm:text-4xl">
          What we promise, and how the app keeps it
        </h2>
        <dl className="mt-12 divide-y divide-brand-charcoal/10 border-y border-brand-charcoal/10">
          {promises(visit, online).map((p) => (
            <div key={p.claim} className="grid gap-2 py-6 md:grid-cols-[1.1fr_1fr] md:gap-12 md:py-7">
              <dt className="font-display text-xl font-semibold leading-snug tracking-[-0.01em] sm:text-2xl">{p.claim}</dt>
              <dd className="max-w-[52ch] text-brand-muted md:pt-1">{p.how}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* The estimate-approval moment, shown on the job screen */}
      <section className="border-t bg-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 md:grid-cols-[1.05fr_1fr] md:items-center md:py-24">
          <EstimateDemo />
          <div className="animate-rise [animation-delay:90ms]">
            <h2 className="font-display text-3xl font-bold leading-[1.08] tracking-[-0.025em] sm:text-4xl">
              From &ldquo;it&apos;s broken&rdquo; to done, in the same app.
            </h2>
            <p className="mt-4 max-w-[50ch] leading-relaxed text-brand-muted">
              Describe the problem and choose a time. Pros nearby who do that work see it, and the first to take it
              gets the job. You get their name, rating and status updates, and you approve any extra cost before it happens.
            </p>
            <ul className="mt-8 grid gap-3">
              {[
                "Extra parts or work wait for your approval, as shown here.",
                "Your address stays private until a Pro accepts.",
                "Pay when the work is done. Receipt in the app.",
              ].map((line) => (
                <li key={line} className="flex items-start gap-3 rounded-xl border bg-brand-bg px-4 py-3 text-[15px]">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-deep text-white" aria-hidden>
                    <svg viewBox="0 0 20 20" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="3"><path d="M4 10l4 4 8-9" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </span>
                  {line}
                </li>
              ))}
            </ul>
            <div className="mt-8">
              <Button asChild size="lg" className="rounded-xl"><Link href="/app/book">Tell us what needs repair</Link></Button>
            </div>
          </div>
        </div>
      </section>

      {/* For Pros */}
      <section id="pros" className="bg-brand-charcoal text-white">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 py-16 md:grid-cols-[1fr_1.2fr] md:py-24">
          <div>
            <h2 className="font-display text-4xl font-bold leading-[1.02] tracking-[-0.03em] text-white sm:text-5xl">
              Pick the jobs you want.
            </h2>
            <p className="mt-5 max-w-[42ch] text-white/70">
              No middleman calling you with work. Jobs in your trade and your area show up in one list. You choose what
              to take, and the customer&apos;s details unlock when you claim it.
            </p>
            <Button asChild size="xl" variant="secondary" className="mt-8 rounded-xl px-7 text-[15px]">
              <Link href="/pro/join">Apply as a Pro</Link>
            </Button>
          </div>
          <ol className="grid gap-px overflow-hidden rounded-2xl bg-white/10 sm:grid-cols-2">
            {PRO_STEPS.map((s, i) => (
              <li key={s.title} className="bg-brand-charcoal p-6">
                <span className="font-display text-4xl font-extrabold tabular-nums text-brand-green">{i + 1}</span>
                <h3 className="mt-3 font-display text-lg font-semibold text-white">{s.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-white/65">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Questions */}
      <section id="faq" className="border-t bg-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 md:grid-cols-[1fr_1.6fr] md:py-24">
          <h2 className="font-display text-3xl font-bold leading-tight tracking-[-0.02em] sm:text-4xl">Questions people ask</h2>
          <div className="divide-y divide-brand-charcoal/10 border-y border-brand-charcoal/10">
            {faq(visit, online).map((f) => (
              <details key={f.q} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 font-display text-lg font-semibold [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <span aria-hidden className="text-2xl font-normal text-brand-green transition-transform duration-200 group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 max-w-[62ch] leading-relaxed text-brand-muted">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Closing */}
      <section className="mx-auto max-w-6xl px-5 py-16 md:py-20">
        <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
          <h2 className="max-w-[18ch] font-display text-3xl font-bold leading-tight tracking-[-0.02em] sm:text-4xl">
            Something not working at home?
          </h2>
          <Button asChild size="xl" className="rounded-xl px-7 text-[15px]"><Link href="/app/book">Tell us what needs repair</Link></Button>
        </div>
      </section>
    </main>
  );
}
