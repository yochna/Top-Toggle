import type { Metadata } from "next";
import { DM_Sans, Fraunces } from "next/font/google";
import "./globals.css";
import { SITE_CONFIG } from "@/config/site";
import Link from "next/link";
import SiteChrome from "@/components/layout/SiteChrome";
import { Droplets, Zap, ShieldCheck, Lock, HardHat, ArrowUpRight } from "lucide-react";

const bodyFont = DM_Sans({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});

const displayFont = Fraunces({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

export const metadata: Metadata = {
  title: `${SITE_CONFIG.name} — ${SITE_CONFIG.tagline}`,
  description: SITE_CONFIG.description,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${bodyFont.variable} ${displayFont.variable}`}>
      <body className="min-h-screen flex flex-col bg-brand-grey-50 text-brand-grey-900 antialiased selection:bg-brand-teal-100 selection:text-brand-teal-900">
        <SiteChrome
          header={
            <>
              {/* Header Navigation */}
              <header className="sticky top-0 z-50 w-full bg-[#fbfaf7]/92 backdrop-blur-md border-b border-brand-grey-200/90">
                <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-[72px] flex items-center justify-between gap-4">
                  <Link href="/" className="flex items-center gap-3 group">
                    <div className="flex items-center justify-center w-10 h-10 rounded-2xl bg-brand-teal-700 text-white font-display font-semibold text-xl shadow-soft ring-1 ring-brand-teal-800/20 transition-transform duration-200 group-hover:-translate-y-0.5">
                      T
                    </div>
                    <div className="leading-none">
                      <div className="flex items-center gap-2">
                        <span className="text-[1.35rem] font-semibold tracking-tight text-brand-grey-900 font-display">
                          Tap <span className="text-brand-grey-400">&amp;</span> Toggle
                        </span>
                      </div>
                      <span className="hidden sm:block mt-1 text-[10px] font-bold uppercase tracking-[0.18em] text-brand-teal-700">
                        NIBM • Pune
                      </span>
                    </div>
                  </Link>

                  <nav className="hidden md:flex items-center gap-7 text-[13px] font-semibold text-brand-grey-600">
                    <Link href="/#what-we-fix" className="hover:text-brand-grey-900 transition-colors relative after:absolute after:-bottom-1 after:left-0 after:h-px after:w-0 after:bg-brand-teal-700 after:transition-all hover:after:w-full">What we fix</Link>
                    <Link href="/#prices" className="hover:text-brand-grey-900 transition-colors relative after:absolute after:-bottom-1 after:left-0 after:h-px after:w-0 after:bg-brand-teal-700 after:transition-all hover:after:w-full">Prices</Link>
                    <Link href="/#questions" className="hover:text-brand-grey-900 transition-colors relative after:absolute after:-bottom-1 after:left-0 after:h-px after:w-0 after:bg-brand-teal-700 after:transition-all hover:after:w-full">Questions</Link>
                  </nav>

                  <div className="flex items-center gap-2 sm:gap-3">
                    <Link
                      href="/pro/login"
                      className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-semibold text-brand-grey-600 hover:text-brand-grey-900 hover:bg-brand-grey-100 transition-colors"
                      title="Technician Login"
                    >
                      <HardHat className="w-4 h-4" />
                      <span>Pro login</span>
                    </Link>
                    <Link
                      href="#book"
                      className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 bg-brand-amber-500 hover:bg-brand-amber-400 text-brand-grey-950 font-bold rounded-xl text-sm transition-all shadow-soft hover:shadow-lift hover:-translate-y-0.5 active:translate-y-0"
                    >
                      <span>Book a visit</span>
                      <ArrowUpRight className="w-4 h-4" />
                    </Link>
                  </div>
                </div>
              </header>
            </>
          }
          footer={
            <footer className="bg-[#141413] text-brand-grey-300 pt-16 pb-10 border-t border-brand-grey-800">
              <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-10 md:gap-8">

                  <div className="space-y-5 md:col-span-5">
                    <div className="flex items-center gap-3">
                      <div className="flex items-center justify-center w-10 h-10 rounded-2xl bg-brand-teal-700 text-white font-display font-semibold text-xl">
                        T
                      </div>
                      <span className="text-2xl font-semibold tracking-tight text-white font-display">
                        Tap <span className="text-brand-grey-500">&amp;</span> Toggle
                      </span>
                    </div>
                    <p className="text-[15px] text-brand-grey-400 max-w-sm leading-relaxed">
                      {SITE_CONFIG.tagline} Reliable, hyperlocal plumbing &amp; electrical help for NIBM and nearby Pune societies.
                    </p>
                    <div className="flex items-center gap-5 pt-1">
                      <div className="flex items-center gap-2 text-brand-grey-300">
                        <span className="w-8 h-8 rounded-full bg-brand-grey-800 border border-brand-grey-700 flex items-center justify-center">
                          <Droplets className="w-4 h-4 text-brand-teal-400" />
                        </span>
                        <span className="text-xs font-semibold tracking-wide">Plumbing</span>
                      </div>
                      <div className="flex items-center gap-2 text-brand-grey-300">
                        <span className="w-8 h-8 rounded-full bg-brand-grey-800 border border-brand-grey-700 flex items-center justify-center">
                          <Zap className="w-4 h-4 text-brand-amber-400" />
                        </span>
                        <span className="text-xs font-semibold tracking-wide">Electrical</span>
                      </div>
                    </div>
                    <p className="text-xs text-brand-grey-500 max-w-sm leading-relaxed pt-2 border-t border-brand-grey-800/80">
                      {SITE_CONFIG.name} is a service facilitation platform. On-site repairs are performed by independent, vetted trade professionals.
                    </p>
                  </div>

                  <div className="space-y-4 md:col-span-3 md:col-start-7">
                    <h4 className="text-[11px] font-bold text-brand-grey-400 uppercase tracking-[0.18em]">Service</h4>
                    <ul className="space-y-3 text-sm">
                      <li><Link href="/#what-we-fix" className="hover:text-white transition-colors">What we fix</Link></li>
                      <li><Link href="/#prices" className="hover:text-white transition-colors">Prices</Link></li>
                      <li><Link href="/#book" className="hover:text-white transition-colors">Book a visit</Link></li>
                      <li><Link href="/#questions" className="hover:text-white transition-colors">Questions</Link></li>
                      <li className="pt-2">
                        <Link href="/pro/login" className="hover:text-white transition-colors text-brand-grey-400 inline-flex items-center gap-2">
                          <HardHat className="w-3.5 h-3.5" />
                          <span>Technician portal</span>
                        </Link>
                      </li>
                    </ul>
                  </div>

                  <div className="space-y-4 md:col-span-3">
                    <h4 className="text-[11px] font-bold text-brand-grey-400 uppercase tracking-[0.18em]">Company</h4>
                    <ul className="space-y-3 text-sm">
                      <li><Link href="/society-partner" className="hover:text-white transition-colors">For societies</Link></li>
                      <li><Link href="/privacy" className="hover:text-white transition-colors">Privacy policy</Link></li>
                      <li><Link href="/terms" className="hover:text-white transition-colors">Terms of service</Link></li>
                      <li className="pt-2">
                        <Link href="/admin/login" className="hover:text-white transition-colors inline-flex items-center gap-2 text-brand-grey-500">
                          <Lock className="w-3.5 h-3.5" />
                          <span>Operator login</span>
                        </Link>
                      </li>
                    </ul>
                  </div>

                </div>

                <div className="mt-14 pt-6 border-t border-brand-grey-800 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-brand-grey-500">
                  <p>&copy; {new Date().getFullYear()} {SITE_CONFIG.name}. All rights reserved.</p>
                  <div className="flex items-center gap-2.5 text-brand-grey-400">
                    <ShieldCheck className="w-4 h-4 text-brand-teal-400" />
                    <span>Verified local pros <span className="text-brand-grey-600 mx-1">•</span> DPDP compliant</span>
                  </div>
                </div>
              </div>
            </footer>
          }
        >
          {children}
        </SiteChrome>
      </body>
    </html>
  );
}
