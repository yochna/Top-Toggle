"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BadgeCheck, Clock, Copy, Check, ExternalLink, ShieldCheck, Smartphone } from "lucide-react";
import {
  fetchCustomerBookingFeeAction,
  submitBookingFeePaymentAction,
  CustomerBookingFee,
} from "@/app/actions/bookingFeeActions";
import { buildUpiUri, upiQrImageUrl, UPI_REF_PATTERN } from "@/lib/jobs/fees";

/**
 * Shown once a technician has accepted. The customer pays the non-refundable
 * booking fee to Tap & Toggle by UPI, then enters the 12-digit UPI reference
 * so the operator can verify it. No fee split is shown to customers.
 */
export default function BookingFeePanel({ jobId, ticketRef }: { jobId: string; ticketRef: string }) {
  const [fee, setFee] = useState<CustomerBookingFee | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const res = await fetchCustomerBookingFeeAction(jobId);
    if (res.success) setFee(res.fee || null);
    setLoaded(true);
  }, [jobId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [load]);

  if (!loaded || !fee) return null;

  const uri = buildUpiUri({
    upiId: fee.upiId,
    name: fee.merchantName,
    amount: fee.amount,
    note: `Booking fee ${ticketRef}`,
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!UPI_REF_PATTERN.test(ref.replace(/\s/g, ""))) {
      setError("Enter the 12-digit UPI reference (UTR) from your payment app.");
      return;
    }
    setBusy(true);
    const res = await submitBookingFeePaymentAction(jobId, ref);
    setBusy(false);
    if (res.success) {
      setRef("");
      load();
    } else {
      setError(res.error || "Couldn't save your payment. Please try again.");
    }
  };

  const copyUpi = () => {
    navigator.clipboard?.writeText(fee.upiId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // --- Settled states ---
  if (fee.status === "paid" || fee.status === "waived") {
    return (
      <section className="bg-white rounded-3xl p-5 sm:p-6 border border-emerald-200 shadow-sm flex items-start gap-3">
        <BadgeCheck className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
        <div>
          <h3 className="text-sm font-extrabold text-brand-grey-900">
            {fee.status === "waived" ? "Booking fee waived" : "Booking fee received"}
          </h3>
          <p className="text-xs text-brand-grey-600 mt-1 leading-relaxed">
            Your technician is confirmed for this visit. Thank you!
          </p>
        </div>
      </section>
    );
  }

  if (fee.status === "submitted") {
    return (
      <section className="bg-white rounded-3xl p-5 sm:p-6 border border-amber-200 shadow-sm flex items-start gap-3">
        <Clock className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <h3 className="text-sm font-extrabold text-brand-grey-900">Payment submitted — being verified</h3>
          <p className="text-xs text-brand-grey-600 mt-1 leading-relaxed">
            We received your UPI reference <span className="font-mono font-semibold">{fee.upiRef}</span>. Your technician can
            start the visit. We&apos;ll confirm it shortly.
          </p>
        </div>
      </section>
    );
  }

  // --- Payment due ---
  return (
    <section className="bg-white rounded-3xl p-5 sm:p-6 border border-amber-300 shadow-sm space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-extrabold text-brand-grey-900 uppercase tracking-wider flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-amber-600" />
            <span>Pay ₹{fee.amount} booking fee</span>
          </h3>
          <p className="text-xs text-brand-grey-600 mt-1 leading-relaxed">
            A technician has accepted your request. Pay the booking fee to confirm the visit. It is non-refundable, even if
            you decide not to go ahead with the work.
          </p>
        </div>
        <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold uppercase whitespace-nowrap">
          Due now
        </span>
      </div>

      <div className="grid sm:grid-cols-[auto,1fr] gap-4 items-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={upiQrImageUrl(uri, 180)}
          alt={`UPI QR code to pay ₹${fee.amount}`}
          width={180}
          height={180}
          className="rounded-2xl border border-brand-grey-200 bg-white p-2 mx-auto"
        />
        <div className="space-y-2.5">
          <a
            href={uri}
            className="flex items-center justify-center gap-2 w-full rounded-xl bg-brand-teal-700 hover:bg-brand-teal-800 text-white text-sm font-bold py-3 transition-colors"
          >
            <Smartphone className="w-4 h-4" />
            <span>Open UPI app &amp; pay ₹{fee.amount}</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-70" />
          </a>
          <button
            type="button"
            onClick={copyUpi}
            className="flex items-center justify-between gap-2 w-full rounded-xl border border-brand-grey-200 bg-brand-grey-50 px-3 py-2.5 text-xs text-brand-grey-700"
          >
            <span className="truncate">
              UPI ID: <span className="font-mono font-semibold">{fee.upiId}</span>
            </span>
            {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
          </button>
          <p className="text-[11px] text-brand-grey-500">On a computer? Scan the QR with any UPI app.</p>
        </div>
      </div>

      <form onSubmit={submit} className="space-y-2 pt-3 border-t border-brand-grey-100">
        <label htmlFor="upi-ref" className="block text-xs font-semibold text-brand-grey-700">
          After paying, enter the 12-digit UPI reference (UTR)
        </label>
        <div className="flex gap-2">
          <input
            id="upi-ref"
            inputMode="numeric"
            autoComplete="off"
            maxLength={14}
            value={ref}
            onChange={(e) => setRef(e.target.value.replace(/[^0-9 ]/g, ""))}
            placeholder="e.g. 412345678901"
            className="flex-1 min-w-0 rounded-xl border border-brand-grey-300 px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-brand-teal-500"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white text-sm font-bold px-4 py-2.5 whitespace-nowrap"
          >
            {busy ? "Saving…" : "I've paid"}
          </button>
        </div>
        {error && (
          <p className="text-xs text-red-600" role="alert">
            {error}
          </p>
        )}
      </form>
    </section>
  );
}
