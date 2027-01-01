import Link from "next/link";
import { ArrowRight, Building2, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Reveal, Ribbon } from "@/components/marketing/motion";

const POINTS = [
  ["Linked to a society", "Pros are associated with participating societies, not picked from an open list."],
  ["Approved before any job", "No approval, no jobs. The society can also take its approval back."],
  ["Your society, not a stranger's", "Only Pros approved for your society are eligible to receive your service request. If your society isn't listed, the Pro must be approved by another participating society."],
  ["You can follow the booking", "Each step shows on your job page, from request to finished work."],
  ["Arrival and completion are verified", "You hold a code for each. The Pro can't see either one."],
  ["Extra work needs your yes", "The Pro sends an estimate first. You approve it or decline it."],
];

/**
 * The society approval, said plainly. `checks` is the live list that society
 * admins must complete, so the page never lists a check that isn't done.
 */
export function SocietyTrust({ checks, heading, wrap }: { checks: string[] | null; heading: string; wrap: string }) {
  return (
    <section id="trust" className="relative isolate scroll-mt-16 overflow-hidden bg-brand-forest py-16 text-white md:py-24">
      <Ribbon path="low" className="text-brand-deep/70" width={96} />
      <div className={`${wrap} grid gap-12 lg:grid-cols-[1.15fr_1fr] lg:gap-20`}>
        <div>
          <Reveal>
            <h2 className={heading.replace("text-brand-navy", "text-white")}>Society-Approved Pros You Can Trust</h2>
            <p className="mt-5 max-w-[54ch] text-lg leading-relaxed text-white/80">Before a Pro can be sent to your home, the admin of a participating society has to check them and approve them. Book from a listed society and your request can go only to a Pro that society has approved.</p>
          </Reveal>
          <dl className="mt-9 divide-y divide-white/15 border-y border-white/15">
            {POINTS.map(([t, d]) => (
              <div key={t} className="grid gap-1 py-4 sm:grid-cols-[15rem_1fr] sm:gap-6"><dt className="font-bold">{t}</dt><dd className="leading-relaxed text-white/75">{d}</dd></div>
            ))}
          </dl>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg" variant="secondary"><Link href="/app/book">Book a repair<ArrowRight /></Link></Button>
            <Button asChild size="lg" variant="ghost" className="text-white hover:bg-white/10 hover:text-white"><Link href="/#how">See how a booking works</Link></Button>
          </div>
        </div>
        {!!checks?.length && (
          <Reveal className="space-y-4 lg:self-center">
            <div className="rounded-[1.75rem] bg-white p-6 text-brand-navy shadow-lift sm:p-8">
              <h3 className="text-xl font-extrabold tracking-[-0.02em]">What the society admin checks</h3>
              <ul className="mt-5 space-y-1">
                {checks.map((c) => <li key={c} className="flex items-center gap-3 rounded-xl py-2 text-[17px] font-medium"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-green text-white"><Check className="h-3.5 w-3.5" strokeWidth={3.5} aria-hidden /></span>{c}</li>)}
              </ul>
              <p className="mt-5 border-t pt-4 text-sm leading-relaxed text-brand-muted">These checks are done by the society, not by the police or the government.</p>
            </div>
            <Link href="/society" className="flex min-h-14 items-center gap-3 rounded-2xl border border-white/20 px-5 py-3.5 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
              <Building2 className="h-5 w-5 shrink-0 text-brand-leaf" aria-hidden />
              <span className="flex-1"><span className="block font-bold">Society Admin Login</span><span className="block text-sm text-white/70">Check and approve the Pros for your society</span></span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
            </Link>
          </Reveal>
        )}
      </div>
    </section>
  );
}
