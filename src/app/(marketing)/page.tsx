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
import { publicVisitCharges } from "@/lib/visit-fee";
import { AppTour } from "@/components/marketing/app-tour";
import { SocietyTrust } from "@/components/marketing/society-trust";
import { FeedbackForm } from "@/components/feedback/feedback-form";
import { getRequiredChecks } from "@/lib/societies";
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
  { title: "Send your photo ID", body: "Only the people who check you can open it." },
  { title: "Get approved by a society", body: "Apply to a society you work with. Its admin goes through a checklist and approves you, or tells you why not." },
  { title: "Go on duty", body: "You get visits that match your trade, area and society. You see the address, the problem and the time before you set off." },
];

/* Answers describe what the app actually does; keep them in step with it. */
const faq = (visit: string, urgent: string | null, online: boolean) => [
  {
    q: "Who comes to my home?",
    a: "An independent Pro who has been checked and approved by the admin of a participating society. Only Pros approved for your society are eligible to receive your request. If your society isn't listed, the Pro must be approved by another participating society. Once a Pro has your job you see their name, photo, society and rating, and their phone number while the job is active. We don't run police or government background checks.",
  },
  {
    q: "What happens after I send a request?",
    a: "Our team reads it, looks at your photos, and approves or rejects it. An approved request goes to a free Pro approved for your society. If nobody is free, we tell you and nothing is confirmed. You get an alert either way. You then pay the visit charge, and the Pro sets off for the time you picked. The job page shows every step.",
  },
  {
    q: "How is the price decided?",
    a: "Common jobs have a fixed price, listed above and shown again while you book. Anything else is quoted: the Pro checks the problem and sends an itemised estimate. Parts or extra work are added only if you approve it in the app.",
  },
  {
    q: "What is the visit charge?",
    a: `It pays for the Pro's visit to your home. ${visit} is shown before you send your request.${urgent ? ` For an urgent booking it is ${urgent} instead.` : ""} You pay it by UPI after we approve the request, and the Pro sets off once we've checked the payment. It is never paid in cash.`,
  },
  {
    q: "How do I pay for the work?",
    a: `After it's done. Pay the Pro in cash or by UPI${online ? ", or pay online from the job page" : ""}. A receipt appears on your job each time.`,
  },
  {
    q: "What are the two codes for?",
    a: "The arrival code proves the right Pro is at your door. The completion code says you've checked the work. Give the first only when the Pro is standing there, and the second only when you're happy with the job.",
  },
  {
    q: "Can I cancel a booking?",
    a: "Yes, on your own and for free, until our team approves the request. After that a Pro is booked for you, so you ask to cancel from the job page and our team decides.",
  },
  {
    q: "What if my problem isn't on the list?",
    a: "Choose Something else and describe it in your own words, with a photo. You get an estimate to approve before any work is charged.",
  },
  {
    q: "What if the problem comes back?",
    a: "Raise a complaint from the job page. Our support team reviews it and can book a free revisit.",
  },
  {
    q: "Is this an emergency service?",
    a: "No. For fire, gas leaks, sparking or flooding, call 112 first. Some services accept urgent requests, which our team looks at first, but nobody is guaranteed to be free.",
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
  const [catalogue, areas, charges, checks] = await Promise.all([safe(getCatalogue), safe(getServedAreas), safe(publicVisitCharges), safe(async () => (await getRequiredChecks()).map((c) => c.label))]);
  const charge = charges?.standard ?? 0;
  const urgent = charges?.urgent && charges.urgent !== charge && catalogue?.some((c) => c.allowEmergency) ? inr(charges.urgent) : null;
  const visit = charge ? `A ${inr(charge)} visit charge` : "The visit charge";
  const online = paymentsConfig()?.mode === "live";
  const trades = catalogue ? tradesLine(catalogue) : null;
  const cities = [...new Set((areas ?? []).map((a) => a.city))];
  const city = cities.length === 1 ? cities[0] : null;
  const served = areas ? areasLine(areas) : null;
  const search: SearchItem[] = (catalogue ?? []).flatMap((c) => c.subs.filter((s) => !s.isOther).map((s) => ({ serviceId: c.id, service: c.name, issueId: s.id, issue: s.name, price: s.price ?? c.price })));
  const whatsapp = waMeLink(dispatchWhatsAppNumber(), "Hi Tap & Toggle, I have a question.");
  const steps = [
    { title: "Send your request", body: "Pick the service, describe the problem, add a photo and choose a time. You see the price first, and sending it is free." },
    { title: "We approve it, a society-approved Pro gets it", body: `Only Pros approved for your society are eligible. You then pay the ${charge ? `${inr(charge)} ` : ""}visit charge by UPI, and they set off once it's confirmed.` },
    { title: "Check the Pro at your door", body: "Give the arrival code when they're there. If more work is needed, you approve the estimate first." },
    { title: "Confirm the finished work", body: "The Pro adds photos. You check the work and give the completion code. Then you pay for the work and rate it." },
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
              {["Society-approved Pros", "Prices shown first", "Free to send a request"].map((t) => (
                <li key={t} className="flex items-center gap-2"><span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-green text-white"><Check className="h-3 w-3" strokeWidth={3.5} aria-hidden /></span>{t}</li>
              ))}
            </ul>
            <div className="mt-3"><AppTour steps={steps} /></div>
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
              <span><span className="block font-bold">Approved by a society</span><span className="text-brand-muted">before any Pro gets a job</span></span>
            </p>
          </div>
        </div>
      </section>

      {/* Services: the live rate card */}
      <section id="services" className="relative z-10 rounded-t-[2.5rem] bg-white pb-16 pt-14 md:pb-24 md:pt-20">
        <div className={WRAP}>
          <Reveal className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-16">
            <h2 className={`${H2} lg:shrink-0 lg:whitespace-nowrap`}>What do you need fixed?</h2>
            <p className="max-w-[56ch] text-brand-muted">Tap a job to book it at the price shown. Parts or extra work are added only if you approve them. {visit} is paid by UPI once we approve your request.</p>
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

          <Reveal className="mt-6 flex items-center gap-4 rounded-[1.75rem] border bg-white p-5 sm:p-6">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-mint text-brand-deep"><ShieldCheck className="h-6 w-6" aria-hidden /></span>
            <p className="text-[15px] leading-relaxed text-brand-muted"><span className="block text-lg font-extrabold tracking-[-0.02em] text-brand-navy">Every service, same rule</span>Only Pros approved for your society are eligible to receive your service request. <Link href="/#trust" className="font-semibold text-brand-deep underline underline-offset-4">How Pros are approved</Link></p>
          </Reveal>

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

      <SocietyTrust checks={checks} heading={H2} wrap={WRAP} />

      <WhyUs charge={charge || null} bill={catalogue ? billExample(catalogue) : null} heading={H2} wrap={WRAP} />

      {/* How it works, with the example job beside it */}
      <section id="how" className="bg-brand-plate py-16 md:py-24">
        <div className={`${WRAP} grid items-center gap-12 lg:grid-cols-[1.1fr_1fr] lg:gap-20`}>
          <div>
            <Reveal><h2 className={H2}>From request to finished work</h2></Reveal>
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
              <h2 className="text-balance text-[2.3rem] font-extrabold leading-[1.05] tracking-[-0.04em] text-white sm:text-5xl">Get steady work near you.</h2>
              <p className="mt-5 max-w-[42ch] text-lg leading-relaxed text-white/75">Get approved by a society, go on duty, and get visits in your trade and area. The visit charge is collected before you travel.</p>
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
            {faq(visit, urgent, online).map((f) => (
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

      {/* Feedback, from anyone */}
      <section id="feedback" className="scroll-mt-20 px-3 pb-16 sm:px-5 md:pb-24">
        <div className="mx-auto grid max-w-[1360px] gap-8 rounded-[2.5rem] bg-white p-6 sm:p-10 lg:grid-cols-[1fr_1.4fr] lg:gap-16 lg:p-14">
          <div>
            <h2 className={H2}>Tell us what to fix</h2>
            <p className="mt-4 max-w-[42ch] text-lg leading-relaxed text-brand-muted">Something broken on the site, an idea, or how your booking went. You don&apos;t need an account, and a person on our team reads every message.</p>
          </div>
          <FeedbackForm kinds={["problem", "suggestion", "experience"]} />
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
