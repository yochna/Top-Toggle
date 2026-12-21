import React from "react";
import { Clock, Tag, ShieldCheck, UserCheck, CheckCircle2 } from "lucide-react";

const ITEMS = [
  { icon: Clock, title: "Same-day in NIBM", description: "Fast, local response when it matters." },
  { icon: Tag, title: "Upfront pricing", description: "Clear rates before work begins." },
  { icon: ShieldCheck, title: "7-day warranty", description: "Free rework if the same issue returns." },
  { icon: UserCheck, title: "Vetted local pros", description: "ID-verified plumbers & electricians." },
  { icon: CheckCircle2, title: "Pay after the job", description: "Settle the repair bill only once it’s done." },
];

export function TrustBadges() {
  return (
    <section className="py-14 sm:py-16 bg-white border-b border-brand-grey-200">
      <div className="container-page">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-8">
          <div>
            <p className="section-label bg-brand-teal-50 border-brand-teal-200 text-brand-teal-800 mb-3">
              Why neighbours trust us
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-brand-grey-900 tracking-tight">
              Built for calm, reliable home repairs.
            </h2>
          </div>
          <p className="text-sm text-brand-grey-600 max-w-md">
            No marketplace chaos — just a small, accountable local service for everyday plumbing and electrical fixes.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {ITEMS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="group p-5 rounded-2xl bg-brand-grey-50 border border-brand-grey-200 hover:bg-white hover:border-brand-teal-200 hover:shadow-soft hover:-translate-y-0.5 transition-all duration-200"
                style={{ animationDelay: `${idx * 60}ms` }}
              >
                <div className="w-10 h-10 rounded-xl bg-white border border-brand-grey-200 text-brand-teal-700 flex items-center justify-center mb-4 group-hover:border-brand-teal-200 group-hover:bg-brand-teal-50 transition-colors">
                  <Icon className="w-5 h-5" />
                </div>
                <p className="font-semibold text-brand-grey-900 text-sm mb-1.5">{item.title}</p>
                <p className="text-xs text-brand-grey-600 leading-relaxed">{item.description}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
