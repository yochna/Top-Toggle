"use client";

import React, { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { verifyCustomerAccessAction } from "@/app/actions/trackJob";

/**
 * Shown when a tracking/invoice link is opened in a browser that has not
 * booked this job. The customer proves they own the booking by entering the
 * last 4 digits of the mobile number they booked with.
 */
export default function VerifyAccess({ jobId, onVerified }: { jobId: string; onVerified: () => void }) {
  const [digits, setDigits] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (digits.length !== 4) {
      setError("Enter the last 4 digits of your mobile number.");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await verifyCustomerAccessAction(jobId, digits);
    setBusy(false);
    if (res.success) onVerified();
    else setError(res.error || "Couldn't verify. Please try again.");
  };

  return (
    <form
      onSubmit={submit}
      className="p-8 text-center bg-white rounded-3xl border border-brand-grey-200 shadow-sm space-y-4 max-w-md mx-auto"
    >
      <div className="w-14 h-14 rounded-2xl bg-brand-teal-100 text-brand-teal-800 flex items-center justify-center mx-auto">
        <ShieldCheck className="w-7 h-7" />
      </div>
      <h2 className="text-xl font-extrabold text-brand-grey-900">Verify it&apos;s your booking</h2>
      <p className="text-xs text-brand-grey-600">
        To protect your details, enter the last 4 digits of the mobile number you booked with.
      </p>
      <input
        inputMode="numeric"
        autoComplete="off"
        pattern="[0-9]{4}"
        maxLength={4}
        value={digits}
        onChange={(e) => setDigits(e.target.value.replace(/\D/g, "").slice(0, 4))}
        placeholder="••••"
        aria-label="Last 4 digits of mobile number"
        className="w-full text-center tracking-[0.5em] text-lg font-bold rounded-xl border border-brand-grey-300 px-4 py-3 focus:outline-none focus:ring-2 focus:ring-brand-teal-500"
      />
      {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
      <button
        type="submit"
        disabled={busy || digits.length !== 4}
        className="w-full rounded-xl bg-brand-teal-700 text-white font-bold py-3 text-sm disabled:opacity-50"
      >
        {busy ? "Verifying..." : "View my booking"}
      </button>
    </form>
  );
}
