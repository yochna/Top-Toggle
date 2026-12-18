"use client";

import React from "react";
import Link from "next/link";
import { Star, Building2, ShieldCheck, IndianRupee, Wrench, ArrowRight } from "lucide-react";

export function SocietyEmpanelSection() {
  return (
    <section className="py-14 bg-brand-grey-50 border-b border-brand-grey-200">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-brand-teal-200 bg-gradient-to-br from-brand-teal-50 to-white p-6 sm:p-8 shadow-sm">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-brand-teal-100 text-brand-teal-900 text-xs font-bold uppercase tracking-wider mb-3">
                <Building2 className="w-3.5 h-3.5" />
                <span>For Societies & RWAs</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-brand-grey-900 tracking-tight">
                Empanel your own society technicians. We streamline the workflow.
              </h2>
              <p className="text-sm sm:text-base text-brand-grey-600 mt-3 leading-relaxed">
                Tap & Toggle helps housing societies run a clean, transparent service desk for plumbing and electrical work using your trusted local workers (or our vetted bench). Residents book in one tap, admins track jobs, and payments stay transparent.
              </p>

              <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div className="p-3 rounded-xl bg-white border border-brand-grey-200 flex items-start gap-2">
                  <Wrench className="w-4 h-4 text-brand-teal-700 mt-0.5" />
                  <span><strong>Empanel your workers</strong><br /><span className="text-brand-grey-600 text-xs">Use your society-approved plumber/electrician</span></span>
                </div>
                <div className="p-3 rounded-xl bg-white border border-brand-grey-200 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-brand-teal-700 mt-0.5" />
                  <span><strong>Track every job</strong><br /><span className="text-brand-grey-600 text-xs">Requests, estimates, status, and history</span></span>
                </div>
                <div className="p-3 rounded-xl bg-white border border-brand-grey-200 flex items-start gap-2">
                  <IndianRupee className="w-4 h-4 text-brand-teal-700 mt-0.5" />
                  <span><strong>Simple pricing</strong><br /><span className="text-brand-grey-600 text-xs">₹50 booking fee per accepted job (₹30 to the technician, ₹20 to Tap & Toggle) — no subscription for societies</span></span>
                </div>
                <div className="p-3 rounded-xl bg-white border border-brand-grey-200 flex items-start gap-2">
                  <Star className="w-4 h-4 text-brand-amber-500 mt-0.5" />
                  <span><strong>No hidden costs</strong><br /><span className="text-brand-grey-600 text-xs">Transparent bills and service records</span></span>
                </div>
              </div>

              <div className="mt-6 flex flex-col sm:flex-row gap-3">
                <Link href="/society-partner" className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-brand-teal-700 hover:bg-brand-teal-800 text-white font-bold text-sm shadow">
                  Partner Your Society <ArrowRight className="w-4 h-4" />
                </Link>
                <a href="#booking-form" className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-white border border-brand-grey-300 hover:bg-brand-grey-50 text-brand-grey-800 font-semibold text-sm">
                  Book a Service
                </a>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-brand-grey-200 p-5 sm:p-6">
              <h3 className="text-base font-extrabold text-brand-grey-900">How it works for a society</h3>
              <ol className="mt-4 space-y-3 text-sm text-brand-grey-700">
                <li className="flex gap-3"><span className="w-6 h-6 rounded-full bg-brand-teal-100 text-brand-teal-800 text-xs font-bold flex items-center justify-center shrink-0">1</span><span>Society/RWA shares approved technician contacts (or asks us to onboard).</span></li>
                <li className="flex gap-3"><span className="w-6 h-6 rounded-full bg-brand-teal-100 text-brand-teal-800 text-xs font-bold flex items-center justify-center shrink-0">2</span><span>Residents raise requests on the website and track status live.</span></li>
                <li className="flex gap-3"><span className="w-6 h-6 rounded-full bg-brand-teal-100 text-brand-teal-800 text-xs font-bold flex items-center justify-center shrink-0">3</span><span>Admin/dispatcher assigns the society's empanelled worker and manages updates.</span></li>
                <li className="flex gap-3"><span className="w-6 h-6 rounded-full bg-brand-teal-100 text-brand-teal-800 text-xs font-bold flex items-center justify-center shrink-0">4</span><span>Payment is recorded transparently. Platform fee is just Rs 10 per completed transaction.</span></li>
              </ol>
              <p className="mt-4 text-xs text-brand-grey-500">
                Also available: yearly maintenance plans for societies (custom quote).
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
