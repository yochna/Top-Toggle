import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { Motion } from "@/components/marketing/motion";
import { SiteHeader } from "@/components/marketing/site-header";
import { dispatchWhatsAppNumber, waMeLink } from "@/lib/waLinks";

const link = "text-white/70 transition-colors hover:text-white";

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  const whatsapp = waMeLink(dispatchWhatsAppNumber(), "Hi Tap & Toggle, I need help with a booking.");
  return (
    <Motion>
      <noscript><style>{".js-reveal{opacity:1!important;transform:none!important}"}</style></noscript>
      <div className="min-h-dvh bg-background">
        <SiteHeader />
        {children}
        <footer className="rounded-t-[2.5rem] bg-brand-forest text-white">
          <div className="mx-auto grid max-w-[1240px] grid-cols-2 gap-x-6 gap-y-10 px-5 py-14 lg:grid-cols-[1.6fr_1fr_1fr_1fr] lg:px-8">
            <div className="col-span-2 lg:col-span-1">
              <Logo tone="light" />
              <p className="mt-4 max-w-[34ch] text-sm leading-relaxed text-white/70">Home repairs by Pros who work near you. See the price first, follow the visit, pay when it&apos;s done.</p>
            </div>
            <nav aria-label="Customers" className="space-y-3 text-sm">
              <p className="font-semibold">For your home</p>
              <Link href="/app/book" className={`block ${link}`}>Book a repair</Link>
              <Link href="/#services" className={`block ${link}`}>Services and prices</Link>
              <Link href="/app/jobs" className={`block ${link}`}>My jobs</Link>
            </nav>
            <nav aria-label="Pros" className="space-y-3 text-sm">
              <p className="font-semibold">For Pros</p>
              <Link href="/pro/join" className={`block ${link}`}>Join as a Pro</Link>
              <Link href="/pro" className={`block ${link}`}>Pro sign in</Link>
              <p className="pt-3 font-semibold">For societies</p>
              <Link href="/society" className={`block ${link}`}>Society Admin Login</Link>
            </nav>
            <nav aria-label="Help" className="space-y-3 text-sm">
              <p className="font-semibold">Help</p>
              <Link href="/#about" className={`block ${link}`}>Who we are</Link>
              <Link href="/#faq" className={`block ${link}`}>Questions</Link>
              <Link href="/#feedback" className={`block ${link}`}>Give feedback</Link>
              {whatsapp && <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={`block ${link}`}>WhatsApp</a>}
              <Link href="/privacy" className={`block ${link}`}>Privacy</Link>
              <Link href="/terms" className={`block ${link}`}>Terms</Link>
            </nav>
          </div>
          <div className="border-t border-white/10"><p className="mx-auto max-w-[1240px] px-5 py-6 text-sm text-white/60 lg:px-8">© {new Date().getFullYear()} Tap &amp; Toggle</p></div>
        </footer>
      </div>
    </Motion>
  );
}
