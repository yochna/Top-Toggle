import Link from "next/link";
import { Check } from "lucide-react";
import { Logo } from "@/components/brand/logo";

export function AuthShell({ title, subtitle, children, footer }: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[1fr_1.05fr]">
      <div className="flex flex-col">
        <header className="px-5 py-5 lg:px-10">
          <Link href="/" aria-label="Tap & Toggle home" className="inline-flex"><Logo /></Link>
        </header>
        <main className="flex flex-1 items-start justify-center px-5 pb-16 pt-6 sm:items-center sm:pt-0">
          <div className="w-full min-w-0 max-w-[420px]">
            <h1 className="text-[2rem] font-extrabold leading-tight tracking-[-0.035em]">{title}</h1>
            {subtitle && <p className="mt-2 text-muted-foreground">{subtitle}</p>}
            <div className="mt-7 rounded-3xl border bg-card p-5 shadow-raised sm:p-7">{children}</div>
            {footer && <div className="mt-6 text-center text-sm text-muted-foreground">{footer}</div>}
          </div>
        </main>
      </div>
      {/* Wide screens only: the phone layout stays one task per screen. */}
      <aside className="relative isolate m-3 hidden overflow-hidden rounded-[2.5rem] bg-brand-deep text-white lg:block">
        <span aria-hidden className="absolute -bottom-[22%] -right-[18%] -z-10 aspect-square w-[88%] rotate-[38deg] rounded-[7rem] bg-gradient-to-br from-brand-leaf to-brand-green" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/pro.webp" width={945} height={1250} alt="" className="absolute bottom-0 right-[-4%] -z-10 h-[66%] w-auto max-w-none" />
        <div className="p-12">
          <p className="max-w-[12ch] text-[2.75rem] font-extrabold leading-[1.02] tracking-[-0.045em]">Book. Track. Pay. Hassle-free.</p>
          <ul className="mt-7 space-y-3 font-medium text-white/90">
            {["Society-approved Pros", "Prices shown first", "Free to book"].map((t) => <li key={t} className="flex items-center gap-2.5"><Check className="h-5 w-5 text-brand-leaf" strokeWidth={3} aria-hidden />{t}</li>)}
          </ul>
        </div>
      </aside>
    </div>
  );
}
