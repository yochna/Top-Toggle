"use client";

import React, { useState } from "react";
import { ChevronDown, HelpCircle } from "lucide-react";
import { FAQS } from "@/config/faq";

export function FAQSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section className="py-16 sm:py-20 bg-brand-grey-50 border-t border-brand-grey-200">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl mb-10">
          <p className="section-label bg-white border-brand-grey-200 text-brand-grey-700 mb-3">
            <HelpCircle className="w-3.5 h-3.5 text-brand-teal-700" />
            <span>Good questions</span>
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-brand-grey-900 tracking-tight">
            A few things people usually ask.
          </h2>
          <p className="mt-3 text-base text-brand-grey-600 leading-relaxed">
            Straight answers about pricing, parts, warranties, and who actually shows up at your door.
          </p>
        </div>

        <div className="space-y-3">
          {FAQS.map((faq, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div
                key={idx}
                className={`rounded-2xl border transition-all duration-200 ${
                  isOpen ? "bg-white border-brand-teal-200 shadow-soft" : "bg-white/70 border-brand-grey-200 hover:border-brand-grey-300"
                }`}
              >
                <button
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  className="w-full flex items-start justify-between gap-4 p-5 sm:p-6 text-left"
                  aria-expanded={isOpen}
                >
                  <span className={`font-semibold text-[15px] sm:text-base leading-snug pr-2 ${isOpen ? "text-brand-teal-900" : "text-brand-grey-900"}`}>
                    {faq.question}
                  </span>
                  <span className={`mt-0.5 w-8 h-8 rounded-full flex items-center justify-center shrink-0 border transition-all duration-200 ${isOpen ? "bg-brand-teal-700 border-brand-teal-700 text-white rotate-180" : "bg-brand-grey-50 border-brand-grey-200 text-brand-grey-600"}`}>
                    <ChevronDown className="w-4 h-4" />
                  </span>
                </button>
                <div className={`grid transition-all duration-200 ease-out ${isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
                  <div className="overflow-hidden">
                    <div className="px-5 sm:px-6 pb-6 pt-0">
                      <p className="text-sm text-brand-grey-600 leading-relaxed max-w-3xl border-t border-brand-grey-100 pt-4">
                        {faq.answer}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-10 p-5 sm:p-6 rounded-2xl bg-white border border-brand-grey-200 shadow-soft flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-brand-grey-900">Still unsure?</p>
            <p className="text-sm text-brand-grey-600 mt-0.5">Book a visit and we&apos;ll confirm the details before dispatch.</p>
          </div>
          <a href="#book" className="btn-secondary w-full sm:w-auto shrink-0 justify-center">Book a visit</a>
        </div>
      </div>
    </section>
  );
}
