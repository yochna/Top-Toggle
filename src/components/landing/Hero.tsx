import React from "react";
import Link from "next/link";
import { Droplets, Zap, ShieldCheck, ArrowRight, MapPin, Clock, BadgeCheck } from "lucide-react";

export function Hero() {
  return (
    <section className="relative overflow-hidden bg-brand-grey-50 border-b border-brand-grey-200">
      {/* Decorative solid shapes (no gradients) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-brand-teal-100/70" />
        <div className="absolute top-24 right-[12%] w-24 h-24 rounded-3xl bg-brand-amber-100 rotate-6" />
        <div className="absolute bottom-0 left-[8%] w-40 h-40 rounded-full bg-brand-teal-50 border border-brand-teal-100" />
        <div className="absolute bottom-10 left-[18%] w-3 h-3 rounded-full bg-brand-amber-400" />
        <div className="absolute top-20 left-[6%] w-2 h-2 rounded-full bg-brand-teal-500" />
      </div>

      <div className="container-page relative py-14 sm:py-20 lg:py-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-end">
          <div className="lg:col-span-7 space-y-7 animate-fade-up">
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-white border border-brand-grey-200 text-brand-grey-800 text-xs sm:text-sm font-semibold shadow-soft">
              <span className="flex items-center justify-center w-6 h-6 rounded-full bg-brand-teal-100 text-brand-teal-700">
                <MapPin className="w-3.5 h-3.5" />
              </span>
              <span>Serving NIBM, Nyati, Sus &amp; Phase 1?2, Pune</span>
            </div>

            <div className="space-y-5">
              <p className="text-[11px] sm:text-xs font-bold uppercase tracking-[0.22em] text-brand-teal-700">
                Your neighbourhood repair desk
              </p>
              <h1 className="font-display text-4xl sm:text-5xl lg:text-[4.1rem] font-semibold text-brand-grey-900 leading-[1.02] tracking-tight text-balance max-w-3xl">
                A plumber &amp; electrician
                <span className="block text-brand-teal-700 mt-1">you can actually trust.</span>
              </h1>
              <p className="text-base sm:text-lg text-brand-grey-600 leading-relaxed max-w-2xl">
                Book a vetted local pro for the small-but-urgent fixes around your home. Clear prices, gate-friendly technicians, and a 7-day workmanship guarantee.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 pt-1">
              <a href="#book" className="btn-primary w-full sm:w-auto">
                <span>Book a visit</span>
                <ArrowRight className="w-4 h-4" />
              </a>
              <a href="#prices" className="btn-secondary w-full sm:w-auto">
                <span>See clear prices</span>
              </a>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-2 pt-2 text-sm text-brand-grey-600">
              <div className="flex items-center gap-2">
                <BadgeCheck className="w-4 h-4 text-brand-teal-700" />
                <span>Background-verified pros</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-brand-teal-700" />
                <span>Same-day in NIBM</span>
              </div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-brand-teal-700" />
                <span>7-day rework warranty</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 animate-fade-up animate-delay-200">
            <div className="relative">
              <div className="absolute -top-3 -left-3 w-full h-full rounded-[2rem] bg-brand-teal-100/60 border border-brand-teal-200/60" aria-hidden="true" />
              <div className="relative bg-white rounded-[2rem] border border-brand-grey-200 shadow-lift p-6 sm:p-7 space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-brand-grey-500 mb-1">What we handle</p>
                    <h2 className="font-display text-2xl sm:text-[1.7rem] font-semibold text-brand-grey-900 leading-tight">
                      Small fixes. <span className="text-brand-teal-700">Done properly.</span>
                    </h2>
                  </div>
                  <div className="hidden sm:flex items-center justify-center w-12 h-12 rounded-2xl bg-brand-amber-100 text-brand-amber-700 border border-brand-amber-200">
                    <ShieldCheck className="w-6 h-6" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="group rounded-2xl border border-brand-teal-200 bg-brand-teal-50/60 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-soft">
                    <div className="flex items-center gap-3 mb-3">
                      <span className="w-10 h-10 rounded-xl bg-white border border-brand-teal-200 text-brand-teal-700 flex items-center justify-center shadow-soft">
                        <Droplets className="w-5 h-5" />
                      </span>
                      <div>
                        <p className="text-sm font-bold text-brand-grey-900">Plumbing</p>
                        <p className="text-[11px] text-brand-teal-800 font-medium">The "Tap" side</p>
                      </div>
                    </div>
                    <p className="text-xs text-brand-grey-600 leading-relaxed">Leaks, taps, flush tanks, clogged drains, fittings &amp; more.</p>
                  </div>

                  <div className="group rounded-2xl border border-brand-amber-200 bg-brand-amber-50/70 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-soft">
                    <div className="flex items-center gap-3 mb-3">
                      <span className="w-10 h-10 rounded-xl bg-white border border-brand-amber-200 text-brand-amber-700 flex items-center justify-center shadow-soft">
                        <Zap className="w-5 h-5" />
                      </span>
                      <div>
                        <p className="text-sm font-bold text-brand-grey-900">Electrical</p>
                        <p className="text-[11px] text-brand-amber-800 font-medium">The "Toggle" side</p>
                      </div>
                    </div>
                    <p className="text-xs text-brand-grey-600 leading-relaxed">Switches, MCB trips, fans, lights, fittings &amp; fault checks.</p>
                  </div>
                </div>

                <div className="rounded-2xl bg-brand-grey-50 border border-brand-grey-200 p-4 flex items-start gap-3">
                  <div className="w-9 h-9 rounded-full bg-white border border-brand-grey-200 flex items-center justify-center text-brand-teal-700 shrink-0">
                    <span className="font-display font-semibold text-base">?</span>
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-brand-grey-900">Transparent by default</p>
                    <p className="text-xs text-brand-grey-600 leading-relaxed mt-0.5">Labour rates shown upfront. Spare parts at actuals with the bill photo shared.</p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-1 text-xs text-brand-grey-500">
                  <span>Built for apartments around NIBM Road</span>
                  <Link href="#book" className="font-semibold text-brand-teal-700 hover:text-brand-teal-800 inline-flex items-center gap-1">
                    Book now <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
