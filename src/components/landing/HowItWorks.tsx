import React from "react";
import { Send, Calculator, UserCheck, ShieldCheck } from "lucide-react";

const STEPS = [
  {
    number: "01",
    icon: Send,
    title: "Book in a minute",
    description: "Tell us what’s leaking or sparking, add a photo if you like, and pick a time slot.",
    tone: "teal",
  },
  {
    number: "02",
    icon: Calculator,
    title: "Get a clear estimate",
    description: "We confirm the scope and price before work starts. No surprise add-ons at the door.",
    tone: "amber",
  },
  {
    number: "03",
    icon: UserCheck,
    title: "A vetted pro arrives",
    description: "A background-verified local technician shows up with the right tools and context.",
    tone: "teal",
  },
  {
    number: "04",
    icon: ShieldCheck,
    title: "Pay after it's fixed",
    description: "Inspect the work, pay transparently, and keep a 7-day workmanship warranty.",
    tone: "amber",
  },
];

export function HowItWorks() {
  return (
    <section className="py-16 sm:py-20 bg-white border-b border-brand-grey-200">
      <div className="container-page">
        <div className="max-w-2xl mb-10">
          <p className="section-label bg-brand-grey-50 border-brand-grey-200 text-brand-grey-700 mb-3">
            Simple &amp; accountable
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-brand-grey-900 tracking-tight">
            How it works.
          </h2>
          <p className="mt-3 text-base text-brand-grey-600 leading-relaxed">
            No endless calls, no mystery pricing. Just a clean, local repair experience.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-5">
          {STEPS.map((step) => {
            const Icon = step.icon;
            const teal = step.tone === "teal";
            return (
              <div
                key={step.number}
                className="relative bg-brand-grey-50 rounded-2xl p-6 border border-brand-grey-200 hover:bg-white hover:shadow-soft hover:-translate-y-0.5 transition-all duration-200 motion-safe:animate-fade-up"
              >
                <div className="flex items-center justify-between mb-5">
                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center border ${teal ? "bg-white text-brand-teal-700 border-brand-teal-200" : "bg-white text-brand-amber-700 border-brand-amber-200"}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <span className="font-display text-lg font-semibold text-brand-grey-300">
                    {step.number}
                  </span>
                </div>
                <h3 className="text-base font-bold text-brand-grey-900 mb-2">{step.title}</h3>
                <p className="text-sm text-brand-grey-600 leading-relaxed">{step.description}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
