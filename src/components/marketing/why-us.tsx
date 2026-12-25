import { EyeOff, Lock, MapPin, Receipt, RotateCcw, Star } from "lucide-react";
import { Reveal, Stagger, StaggerItem } from "@/components/marketing/motion";
import { inr } from "@/lib/bookings";

export type BillExample = { issue: string; price: number };

const CARD = "flex flex-col rounded-[1.75rem] p-6 sm:p-7";
const H3 = "text-[1.45rem] font-extrabold leading-tight tracking-[-0.03em]";

/**
 * Why us. Each card shows the part of the app that keeps the promise.
 * The rules behind them are listed in docs/PROGRESS.md › "Landing page claims".
 */
export function WhyUs({ charge, bill, heading, wrap }: { charge: number | null; bill: BillExample | null; heading: string; wrap: string }) {
  return (
    <section id="why" className="py-16 md:py-24">
      <div className={wrap}>
        <Reveal className="grid gap-5 lg:grid-cols-[1fr_1.1fr] lg:items-end lg:gap-16">
          <h2 className={heading}>Why book with Tap&nbsp;&amp;&nbsp;Toggle?</h2>
          <p className="max-w-[58ch] text-lg leading-relaxed text-brand-muted">
            A small repair often means asking around for a number, guessing the price and waiting at home. We built Tap &amp; Toggle so you know who is coming, what it costs and when they set off.
          </p>
        </Reveal>

        <Stagger as="div" className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          <StaggerItem as="div" className="relative isolate flex min-h-[30rem] flex-col overflow-hidden rounded-[1.75rem] bg-brand-deep p-6 text-white sm:p-7 md:row-span-2">
            <h3 className={`${H3} text-white sm:text-[1.9rem]`}>You know who&apos;s coming</h3>
            <p className="mt-3 max-w-[36ch] leading-relaxed text-white/80">A society admin checks and approves each Pro before they can be given a job. Once yours is chosen, you see their name, photo, society and rating.</p>
            <span aria-hidden className="absolute -bottom-24 left-1/2 -z-10 h-80 w-80 -translate-x-1/2 rotate-[38deg] rounded-[4.5rem] bg-gradient-to-br from-brand-leaf to-brand-green" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/pro.webp" width={945} height={1250} alt="" loading="lazy" className="absolute bottom-0 left-1/2 -z-10 h-[58%] w-auto max-w-none -translate-x-1/2 lg:h-[62%]" />
            <p className="mt-auto flex items-center gap-3 rounded-2xl bg-white p-3.5 text-brand-navy shadow-lift">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-mint text-sm font-bold text-brand-deep" aria-hidden>RP</span>
              <span className="min-w-0 flex-1 text-sm"><span className="block text-base font-bold">Ravi P.</span><span className="text-brand-muted">Electrician, example profile</span></span>
              <Star className="h-5 w-5 fill-brand-spark text-brand-spark" aria-hidden />
            </p>
          </StaggerItem>

          <StaggerItem as="div" className={`${CARD} border bg-white`}>
            <h3 className={H3}>The price comes first</h3>
            <p className="mt-2 leading-relaxed text-brand-muted">Common jobs have a set price. You see it before you book, and extra work needs your yes.</p>
            {bill && charge ? (
              <dl className="mt-auto space-y-2 pt-6 text-[15px]">
                <div className="flex justify-between gap-4"><dt>{bill.issue}</dt><dd className="font-semibold tabular-nums">{inr(bill.price)}</dd></div>
                <div className="flex justify-between gap-4"><dt>Visit charge</dt><dd className="font-semibold tabular-nums">{inr(charge)}</dd></div>
                <div className="flex justify-between gap-4 border-t border-dashed border-brand-navy/25 pt-2.5 text-lg font-extrabold"><dt>You pay</dt><dd className="tabular-nums">{inr(bill.price + charge)}</dd></div>
              </dl>
            ) : null}
          </StaggerItem>

          <StaggerItem as="div" className={`${CARD} bg-brand-mint`}>
            <h3 className={H3}>A code for your door</h3>
            <p className="mt-2 leading-relaxed text-brand-navy/75">You get a 4-digit code in the app. Share it only when the Pro is at your door. A second code confirms that the work is done.</p>
            <p className="mt-auto flex gap-2.5 pt-6" role="img" aria-label="Example arrival code">
              {["6", "8", "5", "3"].map((d) => <span key={d} aria-hidden className="flex h-14 flex-1 items-center justify-center rounded-2xl bg-white text-2xl font-extrabold tabular-nums shadow-card">{d}</span>)}
            </p>
          </StaggerItem>

          <StaggerItem as="div" className={`${CARD} bg-brand-plate`}>
            <h3 className={H3}>Your address stays private</h3>
            <p className="mt-2 leading-relaxed text-brand-muted">It isn&apos;t shown to other Pros. Only our team and the Pro who gets your visit can see it.</p>
            <ul className="mt-auto space-y-2 pt-6 text-[15px] font-medium">
              <li className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3"><MapPin className="h-[18px] w-[18px] text-brand-green" aria-hidden />Your chosen Pro<span className="ml-auto text-sm text-brand-green">Sees it</span></li>
              <li className="flex items-center gap-3 rounded-2xl bg-white/60 px-4 py-3 text-brand-muted"><EyeOff className="h-[18px] w-[18px]" aria-hidden />Everyone else<Lock className="ml-auto h-4 w-4" aria-hidden /><span className="sr-only">Can&apos;t see it</span></li>
            </ul>
          </StaggerItem>

          <StaggerItem as="div" className={`${CARD} border bg-white`}>
            <h3 className={H3}>Not fixed? Tell us</h3>
            <p className="mt-2 leading-relaxed text-brand-muted">Raise it from the job page. Our support team looks into it and can book a free revisit.</p>
            <ul className="mt-auto space-y-3 pt-6 text-[15px] font-medium">
              <li className="flex items-center gap-3"><RotateCcw className="h-5 w-5 text-brand-green" aria-hidden />Followed up with the Pro who did it</li>
              <li className="flex items-center gap-3"><Receipt className="h-5 w-5 text-brand-green" aria-hidden />A receipt for every payment</li>
            </ul>
          </StaggerItem>
        </Stagger>
      </div>
    </section>
  );
}

const ROLES = [
  { who: "You", does: "Say what's wrong, pick a time and approve the cost." },
  { who: "The Pro", does: "Comes to your home, does the repair and is paid for the work." },
  { who: "The society", does: "Has its own admin who checks a Pro and approves them, or says no." },
  { who: "Tap & Toggle", does: "Approves or rejects every request, sends approved ones to an eligible society-approved Pro, sets the listed prices, keeps the record and steps in if something goes wrong." },
];

/** Who we are: a marketplace, said plainly. */
export function WhoWeAre({ city, heading, wrap }: { city: string | null; heading: string; wrap: string }) {
  return (
    <section id="about" className="bg-white py-16 md:py-24">
      <div className={`${wrap} grid items-center gap-10 lg:grid-cols-[1fr_1.05fr] lg:gap-20`}>
        <Reveal className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/room.webp" width={1320} height={1168} alt="" loading="lazy" className="aspect-[5/4] w-full rounded-[2rem] object-cover object-[45%_70%]" />
          <p className="absolute bottom-4 left-4 right-4 rounded-2xl bg-white/95 px-5 py-4 text-lg font-bold leading-snug tracking-[-0.02em] shadow-lift sm:right-auto sm:max-w-[19rem]">Local Pros, one clear way to book them.</p>
        </Reveal>
        <div>
          <Reveal>
            <h2 className={heading}>Who we are</h2>
            <p className="mt-5 max-w-[56ch] text-lg leading-relaxed text-brand-muted">
              Tap &amp; Toggle is a home-repair marketplace{city ? ` in ${city}` : ""}. We don&apos;t send our own staff. We connect you with independent Pros approved by the societies they work with, and give both sides the same clear record of the job.
            </p>
          </Reveal>
          <Stagger as="dl" className="mt-8 divide-y">
            {ROLES.map((r) => (
              <StaggerItem as="div" key={r.who} className="grid gap-1 py-4 sm:grid-cols-[9rem_1fr] sm:gap-6">
                <dt className="text-lg font-extrabold tracking-[-0.02em] text-brand-deep">{r.who}</dt>
                <dd className="leading-relaxed text-brand-muted">{r.does}</dd>
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      </div>
    </section>
  );
}
