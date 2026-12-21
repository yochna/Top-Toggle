"use client";

import React from "react";
import Link from "next/link";
import { Building2, ShieldCheck, IndianRupee, Wrench, ArrowRight } from "lucide-react";

export function SocietyEmpanelSection() {
  return (
    <section className="py-16 sm:py-20 bg-brand-grey-50 border-b border-brand-grey-200">
      <div className="container-page">
        <div className="bg-white rounded-[2rem] border border-brand-grey-200 p-6 sm:p-8 lg:p-10 shadow-soft">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            <div className="lg:col-span-7">
              <p className="section-label bg-brand-teal-50 border-brand-teal-200 text-brand-teal-800 mb-4">
                <Building2 className="w-3.5 h-3.5" />
                <span>For societies &amp; RWAs</span>
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-semibold text-brand-grey-900 tracking-tight text-balance">
                A calmer repair desk for your whole society.
              </h2>
              <p className="text-base text-brand-grey-600 mt-4 leading-relaxed max-w-2xl">
                Empanel your trusted technicians or use our vetted bench. Residents book in one tap, admins track every job, and billing stays transparent.
              </p>

              <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { icon: Wrench, title: "Empanel your workers", text: "Use society-approved plumbers and electricians." },
                  { icon: ShieldCheck, title: "Track every job", text: "Requests, estimates, status, and history in one place." },
                  { icon: IndianRupee, title: "Simple pricing", text: "Flat ₹50 booking fee per accepted job. No society subscription." },
                  { icon: Building2, title: "Built for RWAs", text: "A clean workflow for residents, guards, and committees." },
                ].map(({ icon: Icon, title, text }) => (
                  <div key={title} className="p-4 rounded-2xl bg-brand-grey-50 border border-brand-grey-200 flex items-start gap-3">
                    <span className="w-9 h-9 rounded-xl bg-white border border-brand-grey-200 text-brand-teal-700 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-brand-grey-900">{title}</p>
                      <p className="text-xs text-brand-grey-600 mt-0.5 leading-relaxed">{text}</p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-7 flex flex-col sm:flex-row gap-3">
                <Link href="/society-partner" className="btn-primary">
                  Partner your society <ArrowRight className="w-4 h-4" />
                </Link>
                <a href="#book" className="btn-secondary">
                  Book a service
                </a>
              </div>
            </div>

            <div className="lg:col-span-5 bg-brand-teal-50/70 rounded-3xl border border-brand-teal-100 p-6">
              <h3 className="font-display text-xl font-semibold text-brand-grey-900">How it works for a society</h3>
              <ol className="mt-5 space-y-4 text-sm text-brand-grey-700">
                {[
                  "Share approved technician contacts (or ask us to onboard them).",
                  "Residents raise requests and track status live.",
                  "Dispatcher assigns the empanelled worker and manages updates.",
                  "Payment is recorded transparently with a simple platform fee.",
                ].map((step, i) => (
                  <li key={step} className="flex gap-3">
                    <span className="w-7 h-7 rounded-full bg-white border border-brand-teal-200 text-brand-teal-800 text-xs font-bold flex items-center justify-center shrink-0">{i + 1}</span>
                    <span className="leading-relaxed pt-0.5">{step}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-5 text-xs text-brand-grey-600 border-t border-brand-teal-100 pt-4">
                Also available: yearly maintenance plans (custom quote).
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
