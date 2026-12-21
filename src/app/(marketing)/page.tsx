import Link from "next/link";
import { Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/icons";
import { SwitchPanel } from "@/components/marketing/switch-panel";
import { PincodeCheck } from "@/components/marketing/pincode-check";
import { getCatalogue, type CatalogueCategory } from "@/lib/catalogue";

export const dynamic = "force-dynamic";

/*
 * Every promise on this page is enforced in the database. If you change one,
 * change the rule it points to (see docs/PROGRESS.md › "Landing page claims").
 */
const PROMISES = [
  {
    claim: "Every Pro is checked before their first job.",
    how: "Pros upload a photo ID. Our team verifies it and approves the account. Until then they can't see or claim jobs.",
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
  { title: "Upload a photo ID", body: "Our team checks it. You'll get a notification when you're approved." },
  { title: "Go on duty", body: "Open jobs near you appear in your pool, with the area, time slot and distance." },
  { title: "Claim the ones you want", body: "First to claim gets the job. Plans changed? Release it back with a reason." },
];

async function loadCatalogue(): Promise<CatalogueCategory[] | null> {
  try {
    return await getCatalogue();
  } catch (e) {
    console.error("[landing]", e);
    return null;
  }
}

export default async function LandingPage() {
  const catalogue = await loadCatalogue();

  return (
    <main>
      {/* Hero */}
      <section className="mx-auto grid max-w-6xl gap-10 px-5 pb-16 pt-8 md:grid-cols-[1.15fr_1fr] md:items-center md:gap-12 md:pb-24 md:pt-14">
        <div>
          <h1 className="max-w-[13ch] text-balance font-display text-[2.75rem] font-extrabold leading-[0.98] tracking-[-0.035em] text-brand-charcoal sm:text-6xl lg:text-[4.5rem]">
            Post the repair. A nearby Pro takes it.
          </h1>
          <p className="mt-6 max-w-[46ch] text-lg leading-relaxed text-brand-muted">
            Electricians, plumbers, carpenters and more. Describe what&apos;s wrong, pick a time, and Pros who work in your
            area get it straight away. You&apos;ll know who&apos;s coming and when.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="xl" className="rounded-xl px-7 text-[15px]"><Link href="/app/book">Post a job</Link></Button>
            <Button asChild size="xl" variant="outline" className="rounded-xl px-7 text-[15px]"><Link href="/pro/join">Join as a Pro</Link></Button>
          </div>
          <div className="mt-10">
            <p className="mb-2.5 text-sm font-medium text-brand-charcoal">Do we cover your area?</p>
            <PincodeCheck />
          </div>
        </div>
        <SwitchPanel />
      </section>

      {/* Services */}
      <section id="services" className="border-t bg-white">
        <div className="mx-auto max-w-6xl px-5 py-16 md:py-24">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-bold leading-tight tracking-[-0.02em] sm:text-4xl">What you can book</h2>
            <p className="mt-3 text-brand-muted">Pick the closest match. If nothing fits, choose &ldquo;Something else&rdquo; and describe it.</p>
          </div>
          {catalogue === null ? (
            <p className="mt-10 rounded-xl border border-dashed p-6 text-brand-muted">The service list couldn&apos;t load right now. Refresh to try again.</p>
          ) : catalogue.length === 0 ? (
            <p className="mt-10 rounded-xl border border-dashed p-6 text-brand-muted">No services are open for booking yet.</p>
          ) : (
            <ul className="mt-12 grid gap-x-12 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {catalogue.map((c) => {
                const named = c.subs.filter((s) => !s.isOther);
                return (
                  <li key={c.id} className="flex gap-4">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-mint text-brand-deep">
                      <Icon name={c.icon} className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-display text-lg font-semibold leading-snug">{c.name}</h3>
                      {c.description && <p className="mt-0.5 text-sm text-brand-muted">{c.description}</p>}
                      {named.length > 0 && (
                        <p className="mt-2 text-sm leading-relaxed text-brand-charcoal/80">
                          {named.slice(0, 4).map((s) => s.name).join(", ")}
                          {named.length > 4 && `, and ${named.length - 4} more`}
                        </p>
                      )}
                      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                        <span className="font-medium text-brand-deep">{c.price ?? "Priced after inspection"}</span>
                        {c.allowEmergency && (
                          <span className="inline-flex items-center gap-1 text-[#9a5b00]">
                            <Siren className="h-3.5 w-3.5" aria-hidden /> Emergency requests
                          </span>
                        )}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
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

      {/* Closing */}
      <section className="mx-auto max-w-6xl px-5 py-16 md:py-20">
        <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
          <h2 className="max-w-[18ch] font-display text-3xl font-bold leading-tight tracking-[-0.02em] sm:text-4xl">
            Something not working at home?
          </h2>
          <Button asChild size="xl" className="rounded-xl px-7 text-[15px]"><Link href="/app/book">Post a job</Link></Button>
        </div>
      </section>
    </main>
  );
}
