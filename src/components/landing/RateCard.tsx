"use client";

import React, { useState } from "react";
import { RATE_CARD_ITEMS, RATE_CARD_POLICY } from "@/config/rates";
import { Droplets, Zap, ShieldAlert, ArrowRight, CheckCircle2 } from "lucide-react";

export function RateCard() {
  const [activeTab, setActiveTab] = useState<"all" | "plumbing" | "electrical">("all");
  const filteredItems = RATE_CARD_ITEMS.filter((item) => activeTab === "all" || item.category === activeTab);

  return (
    <section id="rate-card" className="py-16 sm:py-20 bg-white border-b border-brand-grey-200">
      <div className="container-page">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6 mb-10">
          <div className="max-w-2xl">
            <p className="section-label bg-brand-teal-50 border-brand-teal-200 text-brand-teal-800 mb-3">
              Clear, upfront pricing
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-brand-grey-900 tracking-tight">
              Know the cost before the work begins.
            </h2>
            <p className="mt-3 text-base text-brand-grey-600 leading-relaxed">
              Standard labour rates for common jobs. For anything unusual, you get a free estimate first — and the visit charge is waived if you go ahead.
            </p>
          </div>

          <div className="inline-flex p-1.5 rounded-2xl bg-brand-grey-100 border border-brand-grey-200 self-start">
            {([
              { id: "all", label: "All services" },
              { id: "plumbing", label: "Plumbing" },
              { id: "electrical", label: "Electrical" },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2.5 rounded-xl text-sm font-semibold transition-all duration-200 ${
                  activeTab === tab.id
                    ? "bg-white text-brand-grey-900 shadow-soft border border-brand-grey-200"
                    : "text-brand-grey-600 hover:text-brand-grey-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredItems.map((item) => (
            <div
              key={item.id}
              className="group p-5 rounded-2xl bg-brand-grey-50 border border-brand-grey-200 hover:bg-white hover:border-brand-teal-200 hover:shadow-soft hover:-translate-y-0.5 transition-all duration-200 flex flex-col"
            >
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="flex items-center gap-2.5">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center border ${item.category === "plumbing" ? "bg-white border-brand-teal-200 text-brand-teal-700" : "bg-white border-brand-amber-200 text-brand-amber-700"}`}>
                    {item.category === "plumbing" ? <Droplets className="w-4 h-4" /> : <Zap className="w-4 h-4" />}
                  </span>
                  <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand-grey-500">
                    {item.category}
                  </span>
                </div>
                {item.popular && (
                  <span className="px-2.5 py-1 rounded-full bg-brand-amber-100 text-brand-amber-900 text-[10px] font-bold uppercase tracking-wider border border-brand-amber-200">
                    Popular
                  </span>
                )}
              </div>

              <h3 className="text-base font-bold text-brand-grey-900 leading-snug pr-2">{item.title}</h3>
              <p className="text-sm text-brand-grey-600 mt-1.5 mb-5 leading-relaxed flex-grow">{item.description}</p>

              <div className="pt-4 border-t border-brand-grey-200 flex items-end justify-between gap-4">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-brand-grey-500 mb-1">
                    {item.priceType === "fixed" ? "Labour" : "Estimate"}
                  </p>
                  {item.priceType === "fixed" ? (
                    <p className="text-2xl font-display font-semibold text-brand-grey-900">₹{item.price}</p>
                  ) : (
                    <p className="text-sm font-bold text-brand-teal-800">Free estimate</p>
                  )}
                </div>
                <a href="#book" className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-grey-700 hover:text-brand-teal-700 transition-colors">
                  Book <ArrowRight className="w-4 h-4" />
                </a>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 p-5 sm:p-6 rounded-2xl bg-brand-grey-50 border border-brand-grey-200 flex gap-4">
            <div className="w-10 h-10 rounded-xl bg-white border border-brand-grey-200 text-brand-grey-700 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-brand-grey-900 mb-1">How pricing works</p>
              <p className="text-sm text-brand-grey-600 leading-relaxed">
                {RATE_CARD_POLICY.partsPolicy} <span className="text-brand-grey-800">{RATE_CARD_POLICY.summaryNote}</span>
              </p>
            </div>
          </div>
          <div className="lg:col-span-4 p-5 sm:p-6 rounded-2xl bg-brand-teal-700 text-white border border-brand-teal-800 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-brand-teal-100 mt-0.5 shrink-0" />
            <p className="text-sm leading-relaxed text-brand-teal-50">
              <span className="font-semibold text-white">No surprises.</span> You approve the estimate before any repair starts.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
