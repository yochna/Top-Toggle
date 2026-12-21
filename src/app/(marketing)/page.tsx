import Link from "next/link";
import { Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/icons";
import { SwitchPanel } from "@/components/marketing/switch-panel";
import { PincodeCheck } from "@/components/marketing/pincode-check";
import { getCatalogue, getServedAreas, type CatalogueCategory, type ServedArea } from "@/lib/catalogue";

// Public catalogue and area lists are cached for 5 minutes; staff edits
// revalidate the tags in src/lib/actions/admin.ts.
export const revalidate = 300;

/*
 * Every promise on this page is enforced in the database. If you change one,
 * change the rule it points to (see docs/PROGRESS.md › "Landing page claims").
 */
const PROMISES = [
  {
    claim: "A nearby Pro accepts your request.",
    how: "Well-rated Pros in your area are offered the job in short windows. The first to accept gets it, and you see who's coming.",
  },
  {
    claim: "You see the visit charge before you book.",
    how: "Where a service has a set price, it's shown while you book and saved with the job. Later price-list changes don't affect it.",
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
    claim: "Pay after the work, the way you already do.",
    how: "Pay the Pro in cash or by UPI. They record it and you get a receipt in the app. We don't take online payments yet.",
  },
  {
    claim: "If it isn't right, tell us.",
    how: "Rate every visit and raise a complaint from the job page. Our support team can book a free revisit.",
  },
];

const PRO_STEPS = [
  { title: "Tell us what you do", body: "Your skills, your base location and how far you'll travel." },
  { title: "Add your payout details", body: "A UPI ID or bank details. No photo ID, no waiting for a review." },
  { title: "Go on duty", body: "Open jobs near you appear in your pool, with the area, time slot and distance." },
  { title: "Claim the ones you want", body: "First to claim gets the job. Plans changed? Release it back with a reason." },
];

/* Answers describe what the app actually does; keep them in step with it. */
const FAQ = [
  {
    q: "Who comes to my home?",
    a: "An independent Pro who works in your area. They sign up with basic details and a way to be paid, then go live straight away. Once a Pro takes your job you see their name, photo and rating, and their phone number while the job is active.",
  },
  {
    q: "How is the price decided?",
    a: "Common jobs have a fixed price, listed above and shown again while you book. Everything else starts with a visit charge: the Pro checks the problem and sends an itemised estimate. Parts or extra work are added only if you approve the estimate in the app.",
  },
  {
    q: "When and how do I pay?",
    a: "After the work. Pay the Pro in cash or by UPI; they record the payment and a receipt appears on your job. There is no booking fee, and we don't take online payments yet.",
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
  const [catalogue, areas] = await Promise.all([safe(getCatalogue), safe(getServedAreas)]);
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
        <SwitchPanel />
      </section>

      {/* Services: the live rate card */}
      <section id="services" className="border-t bg-white">
        <div className="mx-auto max-w-6xl px-5 py-16 md:py-24">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-bold leading-tight tracking-[-0.02em] sm:text-4xl">Rate card</h2>
            <p className="mt-3 text-brand-muted">
              The price you see here is the price saved with your job. Parts or extra work are added only through an
              estimate you approve.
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
                        <li key={sub.id} className="flex items-baseline justify-between gap-4 py-3">
                          <span className={sub.isOther ? "text-brand-muted" : undefined}>{sub.name}</span>
                          <span className="shrink-0 font-medium tabular-nums text-brand-deep">{price ?? "Quote after visit"}</span>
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
          {PROMISES.map((p) => (
            <div key={p.claim} className="grid gap-2 py-6 md:grid-cols-[1.1fr_1fr] md:gap-12 md:py-7">
              <dt className="font-display text-xl font-semibold leading-snug tracking-[-0.01em] sm:text-2xl">{p.claim}</dt>
              <dd className="max-w-[52ch] text-brand-muted md:pt-1">{p.how}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* One clear journey, shown with a real scene */}
      <section className="border-t bg-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 md:grid-cols-[1.05fr_1fr] md:items-center md:py-24">
          <div className="animate-rise relative overflow-hidden rounded-[2rem] border bg-brand-bg p-4 shadow-raised">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/repair-scene.svg"
              alt="A Pro repairing a ceiling fan in a bright apartment"
              width={800}
              height={560}
              loading="lazy"
              className="w-full rounded-[1.5rem]"
            />
            <div className="absolute bottom-7 left-7 inline-flex items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-sm font-semibold text-brand-deep shadow-card">
              <span className="h-2.5 w-2.5 rounded-full bg-brand-green" aria-hidden />
              Offers in 5-minute windows
            </div>
          </div>
          <div className="animate-rise [animation-delay:90ms]">
            <p className="text-sm font-semibold uppercase tracking-[0.14em] text-brand-deep">One clear journey</p>
            <h2 className="mt-3 font-display text-3xl font-bold leading-[1.08] tracking-[-0.025em] sm:text-4xl">
              From &ldquo;it&apos;s broken&rdquo; to done, in the same app.
            </h2>
            <p className="mt-4 max-w-[50ch] leading-relaxed text-brand-muted">
              Describe the problem, choose a time and we offer the job to well-rated Pros nearby. Whoever accepts gets
              the work. You get their name, rating and arrival updates, and you approve any extra cost before it happens.
            </p>
            <ul className="mt-8 grid gap-3">
              {[
                "No photo ID upload, no approval wait for Pros.",
                "Your address stays private until a Pro accepts.",
                "Finish with a completion PIN, then pay the Pro in cash or UPI.",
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
            {FAQ.map((f) => (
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
