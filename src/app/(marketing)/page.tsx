import Link from "next/link";
import { ArrowRight, CalendarCheck, CheckCircle2, ClipboardCheck, Droplets, Hammer, LayoutDashboard, ShieldCheck, Smartphone, UserCheck, Wrench, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";

const steps = [
  { icon: Smartphone, title: "Tap what needs fixing", body: "Pick a service, describe the issue, add a photo and a time that suits you. Your flat is already filled in." },
  { icon: ClipboardCheck, title: "The office assigns a pro", body: "Society staff see every request in one place and assign the right technician — no WhatsApp chasing." },
  { icon: CalendarCheck, title: "Track every step", body: "Assigned, on the way, arrived, done. Approve any extra charges before work goes ahead." },
  { icon: CheckCircle2, title: "Confirm, pay and rate", body: "Confirm the fix, pay the recorded amount, get a receipt and rate the visit." },
];

function PhonePreview() {
  const tiles = [
    { icon: Zap, label: "Electrician" },
    { icon: Droplets, label: "Plumber" },
    { icon: Hammer, label: "Carpenter" },
    { icon: Wrench, label: "General" },
  ];
  return (
    <div className="relative mx-auto w-full max-w-[320px]">
      <div className="rounded-[2.25rem] border-[10px] border-brand-charcoal bg-background shadow-raised">
        <div className="px-5 pb-6 pt-6">
          <p className="text-xs text-muted-foreground">Good evening, Riya</p>
          <p className="mt-0.5 text-xs font-medium">Tower B · Flat 1204</p>
          <p className="mt-4 text-lg font-semibold">What needs fixing?</p>
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            {tiles.map(({ icon: I, label }) => (
              <div key={label} className="rounded-xl border bg-card p-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-secondary text-secondary-foreground"><I className="h-4 w-4" /></span>
                <span className="mt-2 block text-[13px] font-medium">{label}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 rounded-xl border bg-card p-3">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium">Switchboard sparking</span>
              <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-secondary-foreground">On the way</span>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-muted"><div className="h-1.5 w-3/5 rounded-full bg-primary" /></div>
            <p className="mt-2 text-[11px] text-muted-foreground">Suresh · arriving 4:30 pm</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  return (
    <main>
      <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-12 lg:grid-cols-[1.1fr_1fr] lg:pt-20">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs font-medium text-secondary-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" /> For residential societies in India
          </span>
          <h1 className="mt-5 text-4xl font-semibold leading-[1.08] sm:text-5xl">
            Your neighbourhood.<br />Your services.<br /><span className="text-primary">One tap away.</span>
          </h1>
          <p className="mt-5 max-w-lg text-lg text-muted-foreground">
            Residents book the society&apos;s electricians, plumbers and approved vendors in seconds. The office runs every job from one clean console.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg"><Link href="/login">Sign in<ArrowRight /></Link></Button>
            <Button asChild size="lg" variant="outline"><Link href="#societies">Bring it to your society</Link></Button>
          </div>
        </div>
        <PhonePreview />
      </section>

      <section className="border-y bg-card">
        <div className="mx-auto max-w-6xl px-5 py-16">
          <h2 className="text-2xl font-semibold">How it works</h2>
          <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map(({ icon: I, title, body }, i) => (
              <li key={title} className="relative">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-secondary text-secondary-foreground"><I className="h-5 w-5" /></span>
                <span className="absolute right-0 top-0 text-xs font-medium text-muted-foreground">0{i + 1}</span>
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16">
        <div className="grid gap-5 md:grid-cols-3">
          {[
            { icon: Smartphone, who: "Residents", points: ["Book in under a minute", "Live status, no follow-up calls", "Approve estimates before work", "History and receipts in one place"] },
            { icon: LayoutDashboard, who: "Society office", points: ["Every request, one dashboard", "Suggested technicians by skill and availability", "Pricing, slots and holidays per society", "Reports on response time and spend"] },
            { icon: UserCheck, who: "Technicians", points: ["Today’s jobs with flat and contact", "Accept, travel, arrive, complete", "Before / after photos and estimates", "Set availability and leave"] },
          ].map(({ icon: I, who, points }) => (
            <div key={who} className="rounded-2xl border bg-card p-6 shadow-card">
              <I className="h-5 w-5 text-primary" />
              <h3 className="mt-3 font-semibold">{who}</h3>
              <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
                {points.map((p) => <li key={p} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{p}</li>)}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section id="societies" className="mx-auto max-w-6xl px-5 pb-20">
        <div className="flex flex-col gap-6 rounded-3xl bg-brand-deep px-8 py-10 text-white sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-2xl font-semibold text-white">Run maintenance for 500–2,000 flats</h2>
            <p className="mt-2 max-w-xl text-white/80">Each society gets its own private workspace: residents, technicians, pricing and reports stay isolated from every other society.</p>
            <p className="mt-3 inline-flex items-center gap-2 text-sm text-white/80"><ShieldCheck className="h-4 w-4" />Built for India&apos;s DPDP Act — minimal data, clear consent.</p>
          </div>
          <Button asChild size="lg" variant="secondary" className="shrink-0"><Link href="/login">Society admin sign in</Link></Button>
        </div>
      </section>
    </main>
  );
}
