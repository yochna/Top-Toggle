import React from "react";
import { Droplets, Zap, Check, ArrowRight } from "lucide-react";

const plumbing = ["Leaking taps & mixers", "Clogged drains & traps", "Flush tank / cistern repairs", "Shower & fitting installs"];
const electrical = ["Switch & socket replacement", "MCB trips & fault checks", "Fan & light fitting", "Safe appliance points"];

export function ServicesSection() {
  return (
    <section className="py-16 sm:py-20 bg-brand-grey-50 border-b border-brand-grey-200">
      <div className="container-page">
        <div className="max-w-2xl mb-10">
          <p className="section-label bg-brand-amber-50 border-brand-amber-200 text-brand-amber-800 mb-3">
            Two specialties, done well
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-brand-grey-900 tracking-tight">
            Plumbing &amp; electrical.
            <span className="text-brand-grey-500"> Nothing else.</span>
          </h2>
          <p className="mt-3 text-base text-brand-grey-600 leading-relaxed">
            By focusing on the two most common home issues, we send the right person with the right tools — the first time.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-8">
          <div className="group relative bg-white rounded-[2rem] p-7 sm:p-8 border border-brand-grey-200 shadow-soft hover:shadow-lift hover:-translate-y-1 transition-all duration-300 overflow-hidden motion-safe:animate-fade-up">
            <div className="absolute top-0 right-0 w-28 h-28 bg-brand-teal-50 rounded-bl-[4rem] border-b border-l border-brand-teal-100" aria-hidden="true" />
            <div className="relative">
              <div className="w-14 h-14 rounded-2xl bg-brand-teal-700 text-white flex items-center justify-center mb-6 shadow-soft">
                <Droplets className="w-7 h-7" />
              </div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-brand-teal-700 mb-2">Plumbing</p>
              <h3 className="font-display text-2xl font-semibold text-brand-grey-900 mb-3">The “Tap” team</h3>
              <p className="text-sm text-brand-grey-600 leading-relaxed mb-6 max-w-sm">
                From annoying drips to stubborn clogs — neat, practical fixes for everyday plumbing problems.
              </p>
              <ul className="space-y-3 mb-7">
                {plumbing.map((item) => (
                  <li key={item} className="flex items-start gap-3 text-sm text-brand-grey-700">
                    <span className="mt-0.5 w-5 h-5 rounded-full bg-brand-teal-50 border border-brand-teal-200 text-brand-teal-700 flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3" />
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <a href="#book" className="inline-flex items-center gap-2 text-sm font-bold text-brand-teal-700 hover:text-brand-teal-800">
                Book a plumber <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              </a>
            </div>
          </div>

          <div className="group relative bg-white rounded-[2rem] p-7 sm:p-8 border border-brand-grey-200 shadow-soft hover:shadow-lift hover:-translate-y-1 transition-all duration-300 overflow-hidden motion-safe:animate-fade-up">
            <div className="absolute top-0 right-0 w-28 h-28 bg-brand-amber-50 rounded-bl-[4rem] border-b border-l border-brand-amber-100" aria-hidden="true" />
            <div className="relative">
              <div className="w-14 h-14 rounded-2xl bg-brand-amber-500 text-brand-grey-950 flex items-center justify-center mb-6 shadow-soft">
                <Zap className="w-7 h-7" />
              </div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-brand-amber-800 mb-2">Electrical</p>
              <h3 className="font-display text-2xl font-semibold text-brand-grey-900 mb-3">The “Toggle” team</h3>
              <p className="text-sm text-brand-grey-600 leading-relaxed mb-6 max-w-sm">
                Safe, tidy electrical work for the switches, fittings, and faults you shouldn’t have to live with.
              </p>
              <ul className="space-y-3 mb-7">
                {electrical.map((item) => (
                  <li key={item} className="flex items-start gap-3 text-sm text-brand-grey-700">
                    <span className="mt-0.5 w-5 h-5 rounded-full bg-brand-amber-50 border border-brand-amber-200 text-brand-amber-700 flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3" />
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <a href="#book" className="inline-flex items-center gap-2 text-sm font-bold text-brand-amber-800 hover:text-brand-amber-900">
                Book an electrician <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
