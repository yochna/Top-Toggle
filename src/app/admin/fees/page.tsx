"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { BadgeCheck, Check, Copy, ExternalLink, RefreshCw, Wallet } from "lucide-react";
import {
  AdminFeeRow,
  fetchAdminBookingFeesAction,
  markProPayoutAction,
  verifyBookingFeeAction,
  waiveBookingFeeAction,
} from "@/app/actions/bookingFeeActions";
import { buildUpiUri, upiQrImageUrl } from "@/lib/jobs/fees";

type Tab = "verify" | "payout" | "done";

const STATUS_LABEL: Record<string, string> = {
  recorded: "Not paid yet",
  submitted: "Customer says paid",
  paid: "Received",
  waived: "Waived",
};

function money(n: number) {
  return `₹${n}`;
}

export default function AdminFeesPage() {
  const [rows, setRows] = useState<AdminFeeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("verify");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchAdminBookingFeesAction();
    if (res.success) {
      setRows(res.rows);
      setError(null);
    } else {
      setError(res.error || "Could not load booking fees.");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const groups = useMemo(() => {
    const verify = rows.filter((r) => r.status === "recorded" || r.status === "submitted");
    const payout = rows.filter((r) => r.status === "paid" && r.pro_payout_status === "pending");
    const done = rows.filter((r) => r.status === "waived" || (r.status === "paid" && r.pro_payout_status === "paid"));
    return { verify, payout, done };
  }, [rows]);

  const visible = groups[tab];

  const run = async (id: string, fn: () => Promise<{ success: boolean; error?: string }>) => {
    setBusyId(id);
    setError(null);
    const res = await fn();
    if (!res.success) setError(res.error || "Something went wrong.");
    await load();
    setBusyId(null);
  };

  const copy = (text: string, key: string) => {
    navigator.clipboard?.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1800);
  };

  const owedToPros = groups.payout.reduce((sum, r) => sum + r.pro_amount, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-brand-grey-900 flex items-center gap-2">
            <Wallet className="w-6 h-6 text-brand-teal-700" />
            <span>Booking Fees</span>
          </h1>
          <p className="text-xs text-brand-grey-600 mt-1">
            Customers pay ₹50 to the business UPI. Confirm it arrived, then pay the technician&apos;s share by hand.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-brand-grey-100 border border-brand-grey-300 text-xs font-semibold text-brand-grey-800 hover:text-brand-grey-900"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Stat label="To verify" value={String(groups.verify.length)} hint="₹50 payments to confirm" />
        <Stat label="Technicians to pay" value={String(groups.payout.length)} hint={`${money(owedToPros)} owed in total`} />
        <Stat label="Completed" value={String(groups.done.length)} hint="Fully settled" />
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["verify", `1 · Verify payment (${groups.verify.length})`],
            ["payout", `2 · Pay technician (${groups.payout.length})`],
            ["done", `Done (${groups.done.length})`],
          ] as [Tab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-4 py-2 rounded-full text-xs font-bold border transition ${
              tab === key
                ? "bg-brand-teal-600 text-brand-grey-900 border-brand-teal-500"
                : "bg-brand-grey-100 text-brand-grey-700 border-brand-grey-300 hover:text-brand-grey-900"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <p className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-800" role="alert">
          {error}
        </p>
      )}

      {!loading && visible.length === 0 && (
        <div className="rounded-2xl border border-dashed border-brand-grey-300 p-10 text-center text-sm text-brand-grey-600">
          Nothing here right now.
        </div>
      )}

      <div className="space-y-3">
        {visible.map((r) => {
          const busy = busyId === r.id;
          const proUri = r.pro_upi_id
            ? buildUpiUri({
                upiId: r.pro_upi_id,
                name: r.pro_name || "Technician",
                amount: r.pro_amount,
                note: `TT payout #${r.job_id.slice(0, 6)}`,
              })
            : null;
          return (
            <div key={r.id} className="rounded-2xl bg-white border border-brand-grey-200 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs text-brand-grey-600">#{r.job_id.slice(0, 8)}</span>
                    <span className="px-2 py-0.5 rounded-full bg-brand-grey-100 border border-brand-grey-300 text-[10px] font-bold uppercase text-brand-grey-700">
                      {r.service || "job"}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                        r.status === "paid"
                          ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                          : r.status === "submitted"
                          ? "bg-amber-50 text-amber-800 border-amber-200"
                          : "bg-brand-grey-100 text-brand-grey-700 border-brand-grey-300"
                      }`}
                    >
                      {STATUS_LABEL[r.status] || r.status}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-brand-grey-900 mt-1.5">
                    {r.customer_name || "Customer"}{" "}
                    <span className="font-normal text-brand-grey-600">· {r.customer_phone || "no phone"}</span>
                  </p>
                  <p className="text-xs text-brand-grey-600">
                    Technician: <span className="text-brand-grey-800 font-semibold">{r.pro_name || "—"}</span>
                    {r.pro_phone ? ` · ${r.pro_phone}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-lg font-black text-emerald-700">{money(r.amount)}</p>
                  <p className="text-[11px] text-brand-grey-600">
                    Tech {money(r.pro_amount)} · Business {money(r.platform_amount)}
                  </p>
                </div>
              </div>

              {r.upi_ref_no && (
                <p className="text-xs text-brand-grey-700">
                  Customer&apos;s UPI reference: <span className="font-mono font-bold text-brand-grey-900">{r.upi_ref_no}</span>
                  <span className="text-brand-grey-500"> — match it in your bank/UPI app before confirming.</span>
                </p>
              )}

              {/* Step 1 */}
              {(r.status === "recorded" || r.status === "submitted") && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(r.id, () => verifyBookingFeeAction(r.id))}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-extrabold flex items-center gap-1.5"
                  >
                    <BadgeCheck className="w-4 h-4" />
                    <span>{busy ? "Saving…" : `Yes, ${money(r.amount)} received`}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(r.id, () => waiveBookingFeeAction(r.id))}
                    className="px-4 py-2.5 rounded-xl bg-brand-grey-100 hover:bg-brand-grey-200 border border-brand-grey-300 text-brand-grey-700 text-xs font-bold"
                  >
                    Waive fee
                  </button>
                </div>
              )}

              {/* Step 2 */}
              {r.status === "paid" && r.pro_payout_status === "pending" && (
                <div className="rounded-xl bg-white border border-brand-grey-200 p-4 space-y-3">
                  <p className="text-xs font-bold text-brand-grey-900">
                    Pay {r.pro_name || "the technician"} {money(r.pro_amount)}
                  </p>
                  {r.pro_upi_id && proUri ? (
                    <div className="grid sm:grid-cols-[auto,1fr] gap-4 items-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={upiQrImageUrl(proUri, 150)}
                        alt={`UPI QR to pay ${money(r.pro_amount)} to ${r.pro_name}`}
                        width={150}
                        height={150}
                        className="rounded-xl bg-white p-2 mx-auto"
                      />
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => copy(r.pro_upi_id!, r.id)}
                          className="w-full flex items-center justify-between gap-2 rounded-lg bg-brand-grey-100 border border-brand-grey-300 px-3 py-2 text-xs text-brand-grey-800"
                        >
                          <span className="truncate">
                            UPI ID: <span className="font-mono font-semibold">{r.pro_upi_id}</span>
                          </span>
                          {copied === r.id ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4" />}
                        </button>
                        <a
                          href={proUri}
                          className="flex items-center justify-center gap-1.5 w-full rounded-lg bg-brand-teal-700 hover:bg-brand-teal-600 text-white text-xs font-bold py-2.5 sm:hidden"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open UPI app</span>
                        </a>
                        <p className="text-[11px] text-brand-grey-500">Scan with your own UPI app to pay the {money(r.pro_amount)}.</p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-amber-800">
                      This technician hasn&apos;t saved a UPI ID yet. Ask them to add it in the app (it asks when they collect a
                      payment) or pay them another way.
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={refs[r.id] || ""}
                      onChange={(e) => setRefs((prev) => ({ ...prev, [r.id]: e.target.value }))}
                      placeholder="Your payout reference / UTR (optional)"
                      className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-brand-grey-100 border border-brand-grey-300 text-xs text-brand-grey-900"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => run(r.id, () => markProPayoutAction(r.id, refs[r.id] || ""))}
                      className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-extrabold"
                    >
                      {busy ? "Saving…" : `Mark ${money(r.pro_amount)} paid`}
                    </button>
                  </div>
                </div>
              )}

              {r.status === "paid" && r.pro_payout_status === "paid" && (
                <p className="text-xs text-emerald-800">
                  ✓ Technician paid{r.pro_payout_ref && r.pro_payout_ref !== "waived" ? ` · ref ${r.pro_payout_ref}` : ""}
                  {r.pro_payout_at ? ` · ${new Date(r.pro_payout_at).toLocaleDateString("en-IN")}` : ""}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-2xl bg-white border border-brand-grey-200 p-4">
      <p className="text-[11px] font-bold uppercase tracking-wider text-brand-grey-600">{label}</p>
      <p className="text-3xl font-black text-brand-grey-900 mt-1">{value}</p>
      <p className="text-[11px] text-brand-grey-500 mt-0.5">{hint}</p>
    </div>
  );
}
