import Link from "next/link";
import { ArrowRight, Check, ChevronRight, MapPin, PenLine, ShieldCheck, Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ServiceArt } from "@/components/service-art";
import { InstallApp } from "@/components/marketing/install-app";
import { Reveal, Stagger, StaggerItem, Underline } from "@/components/marketing/motion";
import { ServiceSearch, type SearchItem } from "@/components/marketing/service-search";
import { HeroDemo } from "@/components/marketing/hero-demo";
import { EstimateDemo } from "@/components/marketing/estimate-demo";
import { WhoWeAre, WhyUs, type BillExample } from "@/components/marketing/why-us";
import { dispatchWhatsAppNumber, waMeLink } from "@/lib/waLinks";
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
    q: "What is the visit charge for?",
    a: `It pays for the Pro's trip to your home. ${visit} is shown before you confirm and applies only once the Pro reaches you. If the job is cancelled before then, you owe nothing. If nobody turned up, say so in the app and the charge goes on hold while our team checks.`,
  },
  {
    q: "Can I follow the Pro on the way?",
    a: "You get an alert when they set off. If they share their location, you can follow them on a map until they arrive.",
  },
  {
    q: "What if no Pro takes my job?",
    a: "The job page shows we're still looking. Until a Pro takes the job you can cancel it any time, and there's nothing to pay.",
  },
  {
    q: "Can I cancel a booking?",
    a: "Yes, from the job page. Before a Pro takes it, cancel any time. After that, you can cancel online until shortly before the visit; closer than that, contact support.",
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
  // A long list is no help to anyone: name a few, and let the pincode box answer the rest.
  const few = areas.slice(0, 8);
  const cities = [...new Set(few.map((a) => a.city))];
  const line = cities.map((city) => `${few.filter((a) => a.city === city).map((a) => a.area).join(", ")} in ${city}`).join("; ");
  return areas.length > few.length ? `${line}, and ${areas.length - few.length} more` : line;
}

/** Jobs with one fixed price; inspections and quotes are left out. */
function fixedPrices(c: CatalogueCategory): BillExample[] {
  return c.subs.flatMap((s) => (s.price && /^₹[\d,]+$/.test(s.price) ? [{ issue: s.name, price: Number(s.price.replace(/\D/g, "")) }] : []));
}

/** "From ₹120": the lowest fixed price listed for a service. */
function fromPrice(c: CatalogueCategory): string | null {
  const fixed = fixedPrices(c).map((x) => x.price);
  return fixed.length ? `From ${inr(Math.min(...fixed))}` : null;
}

/** A sample bill built from a job that is really on the rate card. */
const billExample = (cats: CatalogueCategory[]): BillExample | null => cats.flatMap(fixedPrices)[0] ?? null;

const H2 = "text-balance text-[2rem] font-extrabold leading-[1.1] tracking-[-0.035em] text-brand-navy sm:text-[2.6rem]";
const WRAP = "mx-auto max-w-[1240px] px-5 lg:px-8";

export default async function LandingPage() {
  const [catalogue, areas, charge] = await Promise.all([safe(getCatalogue), safe(getServedAreas), safe(publicVisitCharge)]);
  const visit = charge ? `A ${inr(charge)} visit charge` : "The visit charge";
  const online = paymentsConfig()?.mode === "live";
  const trades = catalogue ? tradesLine(catalogue) : null;
  const cities = [...new Set((areas ?? []).map((a) => a.city))];
  const city = cities.length === 1 ? cities[0] : null;
  const served = areas ? areasLine(areas) : null;
  const search: SearchItem[] = (catalogue ?? []).flatMap((c) => c.subs.filter((s) => !s.isOther).map((s) => ({ serviceId: c.id, service: c.name, issueId: s.id, issue: s.name, price: s.price ?? c.price })));
  const whatsapp = waMeLink(dispatchWhatsAppNumber(), "Hi Tap & Toggle, I have a question.");
  const steps = [
    { title: "Book", body: "Pick the problem, your address and a time. You see the price first, and pay nothing yet." },
    { title: "Track", body: "A nearby Pro takes the job. You get their name, photo and rating, and an alert when they set off." },
    { title: "Pay", body: `${charge ? `${inr(charge)} when the Pro arrives` : "The visit charge when the Pro arrives"}, and the work once it's done. Cash or UPI, with a receipt.` },
  ];

  return (
    <main className="overflow-x-clip">
      {/* Hero */}
      <section className="relative isolate -mt-[72px] overflow-hidden pt-[72px]">
        <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(105deg,#FBF9F3_30%,#EAF6EF_62%,#CFEBDC_100%)]" />
        <div className={`${WRAP} relative grid lg:min-h-[600px] lg:grid-cols-[1.12fr_1fr]`}>
          <div className="relative z-10 pb-10 pt-10 sm:pt-14 lg:self-center lg:pb-24 lg:pt-10">
            <h1 className="animate-rise text-[clamp(2.4rem,11.4vw,4.6rem)] lg:text-[clamp(3.6rem,5.5vw,4.6rem)] font-extrabold leading-[0.98] tracking-[-0.05em] text-brand-navy">
              <span className="whitespace-nowrap">Book. Track. Pay.</span>
              <span className="relative block w-fit text-brand-green">Hassle-free.<Underline className="absolute -bottom-3 left-0 h-4 w-full" /></span>
            </h1>
            <p className="mt-8 max-w-[42ch] animate-rise text-lg leading-relaxed text-brand-muted [animation-delay:80ms]">
              {trades ? `${trades} near you.` : "Home repairs near you."} See the price before you book, and approve any extra work before it&apos;s done.
            </p>
            <div className="mt-7 animate-rise [animation-delay:160ms] relative z-20"><ServiceSearch items={search} /></div>
            <ul className="mt-6 flex animate-rise flex-wrap gap-x-6 gap-y-2.5 text-[15px] font-medium [animation-delay:240ms]">
              {["ID-checked Pros", "Prices shown first", "Free to book"].map((t) => (
                <li key={t} className="flex items-center gap-2"><span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-green text-white"><Check className="h-3 w-3" strokeWidth={3.5} aria-hidden /></span>{t}</li>
              ))}
            </ul>
          </div>
          <div className="relative h-[340px] sm:h-[440px] lg:h-auto">
            {/* The room fades into the page; the Pro stands in front of it. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/room.webp" width={1320} height={1168} alt="" className="absolute bottom-0 left-1/2 h-full w-screen max-w-none -translate-x-1/2 object-cover object-[30%_60%] [mask-image:linear-gradient(to_bottom,transparent,#000_16%,#000_70%,transparent)] lg:-top-[72px] lg:bottom-auto lg:left-[-16%] lg:h-[calc(100%+72px)] lg:w-[max(116%,58vw)] lg:translate-x-0 lg:[mask-composite:intersect] lg:[mask-image:linear-gradient(to_right,transparent,#000_30%,#000_62%,transparent_96%),linear-gradient(to_top,transparent,#000_26%)]" />
            <span aria-hidden className="absolute bottom-[-18%] right-[-14%] h-[96%] w-[min(86%,30rem)] rotate-[38deg] rounded-[5.5rem] bg-gradient-to-br from-brand-leaf to-brand-green lg:right-[-22%] lg:w-[94%] lg:max-w-none" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/pro.webp" srcSet="/images/pro-sm.webp 473w, /images/pro.webp 945w" sizes="(min-width:1024px) 450px, 300px" width={945} height={1250} alt="A Tap &amp; Toggle Pro in a navy uniform" className="absolute bottom-0 right-[2%] h-[98%] w-auto max-w-none animate-rise [animation-delay:120ms] lg:right-[-2%] lg:h-[96%]" />
            <p className="absolute bottom-8 left-0 flex animate-rise items-center gap-3 rounded-2xl bg-white/95 py-3 pl-3 pr-5 text-sm shadow-lift backdrop-blur [animation-delay:420ms] lg:bottom-16 lg:left-[-4%]">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-mint text-brand-deep"><ShieldCheck className="h-5 w-5" aria-hidden /></span>
              <span><span className="block font-bold">Photo ID checked</span><span className="text-brand-muted">before any Pro takes a job</span></span>
            </p>
          </div>
        </div>
      </section>

      {/* Services: the live rate card */}
      <section id="services" className="relative z-10 rounded-t-[2.5rem] bg-white pb-16 pt-14 md:pb-24 md:pt-20">
        <div className={WRAP}>
          <Reveal className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-16">
            <h2 className={`${H2} lg:shrink-0 lg:whitespace-nowrap`}>What do you need fixed?</h2>
            <p className="max-w-[56ch] text-brand-muted">Tap a job to book it at the price shown. Parts or extra work are added only if you approve them. {visit} applies once the Pro reaches you.</p>
          </Reveal>
          {catalogue === null ? (
            <p className="mt-10 rounded-2xl border border-dashed p-6 text-brand-muted">The rate card couldn&apos;t load right now. Refresh to try again.</p>
          ) : catalogue.length === 0 ? (
            <p className="mt-10 rounded-2xl border border-dashed p-6 text-brand-muted">No services are open for booking yet.</p>
          ) : (
            <Stagger as="div" className={`mt-10 grid gap-5 md:grid-cols-2 ${catalogue.length === 2 ? "lg:grid-cols-[1fr_1fr_.72fr]" : "lg:grid-cols-3"}`}>
              {catalogue.map((c) => (
                <StaggerItem as="div" key={c.id} className="group flex flex-col overflow-hidden rounded-[1.75rem] border bg-brand-bg transition-shadow duration-300 hover:shadow-lift">
                  <ServiceArt icon={c.icon} className="h-44" />
                  <div className="flex flex-1 flex-col px-3 pb-3 pt-5">
                    <div className="flex items-center gap-3 px-3">
                      <h3 className="text-2xl font-extrabold tracking-[-0.03em]">{c.name}</h3>
                      <span className="ml-auto text-sm font-semibold text-brand-green">{fromPrice(c)}</span>
                    </div>
                    {c.allowEmergency && <p className="mt-1.5 flex items-center gap-1.5 px-3 text-sm text-[#8a5300]"><Siren className="h-4 w-4" aria-hidden />Takes urgent requests</p>}
                    <ul className="mt-3">
                      {c.subs.map((sub) => (
                        <li key={sub.id}>
                          <Link href={bookHref(c.id, sub.id)} className="group/row flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-[15px] transition-colors hover:bg-brand-mint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            <span className="flex-1">{sub.name}</span>
                            <span className="shrink-0 text-right text-sm font-semibold tabular-nums text-brand-deep">{sub.price ?? c.price ?? "Quote after visit"}</span>
                            <ChevronRight className="h-4 w-4 shrink-0 text-brand-muted transition-transform group-hover/row:translate-x-1" aria-hidden />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                </StaggerItem>
              ))}
              <StaggerItem as="div" className="flex flex-col gap-8 rounded-[1.75rem] bg-gradient-to-b from-brand-deep to-brand-forest p-7 text-white md:max-lg:col-span-2">
                <div>
                  <PenLine className="h-9 w-9 text-brand-leaf" aria-hidden />
                  <h3 className="mt-6 text-2xl font-extrabold leading-tight tracking-[-0.03em] text-white">Not on the list?</h3>
                  <p className="mt-3 leading-relaxed text-white/75">Describe it in your own words and add a photo. The Pro looks at it, then sends an estimate for you to approve.</p>
                </div>
                <div className="flex flex-1 flex-col justify-between gap-8">
                  <ul className="space-y-3" aria-label="Examples">
                    {["“Low water pressure upstairs”", "“Fan regulator gets hot”", "“Pipe bangs at night”", "“Doorbell stopped ringing”"].map((t) => <li key={t} className="w-fit rounded-2xl rounded-bl-md bg-white/10 px-4 py-2.5 text-[15px]">{t}</li>)}
                  </ul>
                  <Button asChild size="lg" variant="secondary" className="w-full"><Link href="/app/book">Tell us what&apos;s wrong</Link></Button>
                </div>
              </StaggerItem>
            </Stagger>
          )}

          {/* Coverage: asks the database */}
          <Reveal className="mt-6 grid items-center gap-6 rounded-[1.75rem] bg-brand-mint p-6 sm:p-8 lg:grid-cols-[1fr_1fr] lg:gap-14">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white text-brand-green"><MapPin className="h-6 w-6" aria-hidden /></span>
              <div>
                <h3 className="text-xl font-extrabold tracking-[-0.02em]">Do we cover your area?</h3>
                <p className="mt-1 text-[15px] text-brand-navy/70">{served ? `Now serving ${served}.` : "Check your pincode before you book."}</p>
              </div>
            </div>
            <PincodeCheck />
          </Reveal>
        </div>
      </section>

      <WhyUs charge={charge || null} bill={catalogue ? billExample(catalogue) : null} heading={H2} wrap={WRAP} />

      {/* How it works, with the example job beside it */}
      <section id="how" className="bg-brand-plate py-16 md:py-24">
        <div className={`${WRAP} grid items-center gap-12 lg:grid-cols-[1.1fr_1fr] lg:gap-20`}>
          <div>
            <Reveal><h2 className={H2}>Three steps, all in one app</h2></Reveal>
            <Stagger as="ol" className="mt-10 space-y-8">
              {steps.map((s, i) => (
                <StaggerItem key={s.title} className="relative flex gap-5">
                  <span className="relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-deep text-lg font-extrabold text-white" aria-hidden>{i + 1}</span>
                  {i < steps.length - 1 && <span aria-hidden className="absolute left-6 top-12 h-[calc(100%-1rem)] w-0.5 -translate-x-1/2 bg-brand-green/25" />}
                  <div className="pt-1.5">
                    <h3 className="text-2xl font-extrabold tracking-[-0.03em]">{s.title}</h3>
                    <p className="mt-1.5 max-w-[46ch] leading-relaxed text-brand-muted">{s.body}</p>
                  </div>
                </StaggerItem>
              ))}
            </Stagger>
            <Reveal className="mt-10"><Button asChild size="xl"><Link href="/app/book">Book a repair<ArrowRight /></Link></Button></Reveal>
          </div>
          <Reveal delay={0.1}><HeroDemo /></Reveal>
        </div>
      </section>

      {/* The estimate-approval moment, shown on the job screen */}
      <section className="py-16 md:py-24">
        <div className={`${WRAP} grid items-center gap-12 md:grid-cols-[1fr_1.1fr] lg:gap-20`}>
          <Reveal className="relative isolate">
            <span aria-hidden className="absolute inset-x-4 inset-y-10 -z-10 rounded-[3rem] bg-gradient-to-br from-brand-mint to-[#bfe5d1]" />
            <EstimateDemo />
          </Reveal>
          <Reveal delay={0.1}>
            <h2 className={H2}>No surprise on the bill</h2>
            <p className="mt-5 max-w-[50ch] text-lg leading-relaxed text-brand-muted">If the Pro finds more work, they send an itemised estimate and the job pauses. You approve it or decline it on your phone. Only what you approve is added.</p>
            <ul className="mt-7 space-y-3.5">
              {["Parts and labour are listed separately.", "The Pro can't approve it for you.", "Every payment gets a receipt in the app."].map((t) => (
                <li key={t} className="flex items-start gap-3 font-medium"><span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-mint text-brand-deep"><Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden /></span>{t}</li>
              ))}
            </ul>
          </Reveal>
        </div>
      </section>

      <WhoWeAre city={city} heading={H2} wrap={WRAP} />

      {/* For Pros */}
      <section id="pros" className="bg-gradient-to-b from-white from-50% to-transparent to-50% px-3 sm:px-5">
        <div className="mx-auto max-w-[1360px] rounded-[2.5rem] bg-brand-navy text-white">
          <div className={`${WRAP} grid gap-12 py-14 lg:grid-cols-[1fr_1.25fr] lg:gap-20 lg:py-20`}>
            <Reveal>
              <h2 className="text-balance text-[2.3rem] font-extrabold leading-[1.05] tracking-[-0.04em] text-white sm:text-5xl">Pick the jobs you want.</h2>
              <p className="mt-5 max-w-[42ch] text-lg leading-relaxed text-white/75">Jobs in your trade and your area show up in one list. You choose what to take, and the customer&apos;s details unlock when you claim it.</p>
              <Button asChild size="xl" variant="secondary" className="mt-8"><Link href="/pro/join">Apply as a Pro<ArrowRight /></Link></Button>
            </Reveal>
            <Stagger as="ol" className="grid gap-x-10 gap-y-9 sm:grid-cols-2">
              {PRO_STEPS.map((s, i) => (
                <StaggerItem key={s.title}>
                  <span className="text-3xl font-extrabold tabular-nums text-brand-leaf" aria-hidden>{i + 1}</span>
                  <h3 className="mt-2 text-lg font-bold text-white">{s.title}</h3>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-white/70">{s.body}</p>
                </StaggerItem>
              ))}
            </Stagger>
          </div>
        </div>
      </section>

      {/* Questions */}
      <section id="faq" className="py-16 md:py-24">
        <div className={`${WRAP} grid gap-8 md:grid-cols-[1fr_1.7fr] md:gap-16`}>
          <Reveal className="md:sticky md:top-28 md:self-start">
            <h2 className={H2}>Questions people ask</h2>
            {whatsapp && (
              <>
                <p className="mt-4 max-w-[34ch] leading-relaxed text-brand-muted">Can&apos;t find your answer? Send us a message.</p>
                <Button asChild size="lg" variant="outline" className="mt-5"><a href={whatsapp} target="_blank" rel="noopener noreferrer">Ask on WhatsApp</a></Button>
              </>
            )}
          </Reveal>
          <Reveal className="space-y-3">
            {faq(visit, online).map((f) => (
              <details key={f.q} className="group rounded-2xl border bg-white transition-shadow open:shadow-raised">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 px-5 py-4 text-[17px] font-bold tracking-[-0.01em] [&::-webkit-details-marker]:hidden sm:px-6 sm:py-5">
                  {f.q}
                  <span aria-hidden className="text-2xl font-normal leading-none text-brand-green transition-transform duration-200 group-open:rotate-45">+</span>
                </summary>
                <p className="max-w-[64ch] px-5 pb-5 leading-relaxed text-brand-muted sm:px-6">{f.a}</p>
              </details>
            ))}
          </Reveal>
        </div>
      </section>

      {/* Closing */}
      <section className="px-3 pb-16 sm:px-5 md:pb-24">
        <Reveal className="relative isolate mx-auto max-w-[1360px] overflow-hidden rounded-[2.5rem] bg-brand-deep">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/room.webp" width={1320} height={1168} alt="" loading="lazy" className="absolute inset-y-0 right-0 -z-10 h-full w-full object-cover object-[50%_62%] opacity-30 [mask-image:linear-gradient(to_left,#000_20%,transparent_85%)] md:w-2/3 md:opacity-80" />
          <div className={`${WRAP} py-14 md:py-20`}>
            <h2 className="max-w-[14ch] text-balance text-[2.3rem] font-extrabold leading-[1.05] tracking-[-0.04em] text-white sm:text-5xl">Something not working at home?</h2>
            <div className="mt-8 flex flex-col items-start gap-6 sm:flex-row sm:items-center">
              <Button asChild size="xl" variant="secondary"><Link href="/app/book">Book a repair<ArrowRight /></Link></Button>
              <InstallApp />
            </div>
          </div>
        </Reveal>
      </section>
    </main>
  );
}
