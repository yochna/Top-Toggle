"use client";

export const dynamic = "force-dynamic";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  UserCheck,
  Phone,

  ShieldCheck,
  Star,
  Plus,
  RefreshCw,
  Wrench,
  Zap,
  CheckCircle2,
  X,
  Send,
  Check,
  AlertCircle,
  KeyRound,
  MessageCircle,
  Copy,
} from "lucide-react";
import { Pro, ServiceType } from "@/types/database";
import {
  fetchAdminProsAction,
  toggleProStatusAction,
  addProAction,
  resetProPinAction,
  fetchPinResetRequestsAction,
  issueTemporaryPinAction,
} from "@/app/actions/adminPros";
import { waMeLink } from "@/lib/waLinks";
export default function AdminProsPage() {
  const [pros, setPros] = useState<Pro[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterService, setFilterService] = useState<string>("all");
  const [showAddModal, setShowAddModal] = useState(false);

  // New Pro Form state
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newService, setNewService] = useState<ServiceType>("plumbing");
  const [newBaseRate, setNewBaseRate] = useState<number>(350);
  const randomPin = () => {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return String(100000 + (buf[0] % 900000));
  };
  const [newPin, setNewPin] = useState(() => randomPin());
  const [newUpiId, setNewUpiId] = useState("");
  const [newVetting, setNewVetting] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Reset PIN modal state
  const [resetPinPro, setResetPinPro] = useState<Pro | null>(null);
  const [newPinValue, setNewPinValue] = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);
  const [copiedPin, setCopiedPin] = useState(false);
  const [resetRequested, setResetRequested] = useState<Set<string>>(new Set());
  const [showOwnPin, setShowOwnPin] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
const loadPros = async () => {
    setLoading(true);
    const res = await fetchAdminProsAction();
    if (res.success && res.pros) {
      setPros(res.pros);
    }
    const reqs = await fetchPinResetRequestsAction();
    if (reqs.success) setResetRequested(new Set(reqs.proIds));
    setLoading(false);
  };

  useEffect(() => {
    loadPros();
  }, []);

  const handleToggleStatus = async (proId: string, currentStatus: boolean) => {
    const nextStatus = !currentStatus;
    setPros((prev) =>
      prev.map((p) =>
        p.id === proId
          ? {
              ...p,
              active: nextStatus,
              gate_list_status: nextStatus && p.gate_list_status === "pending" ? "approved" : p.gate_list_status,
            }
          : p
      )
    );
    await toggleProStatusAction(proId, nextStatus);
  };

  const handleAddPro = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setFormError(null);

    const res = await addProAction({
      name: newName,
      phone: newPhone,
      service: newService,
      base_rate: Number(newBaseRate),
      pin: newPin,
      bank_upi_id: newUpiId || undefined,
      vetting_docs_ref: newVetting,
    });

    if (res.success && res.pro) {
      setPros((prev) => [res.pro!, ...prev]);
      setShowAddModal(false);
      setNewName("");
      setNewPhone("");
      setFormError(null);
    } else {
      setFormError(res.error || "Failed to onboard technician. Please verify database connection.");
    }
    setIsSubmitting(false);
  };

  const filteredPros = pros.filter((p) => {
    if (filterService !== "all" && p.service !== filterService) return false;
    return true;
  });

  const activeCount = pros.filter((p) => p.active).length;
  const plumbersCount = pros.filter((p) => p.service === "plumbing").length;
  const electriciansCount = pros.filter((p) => p.service === "electrical").length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-brand-grey-200">
        <div>
          <h1 className="text-2xl font-black text-brand-grey-900 tracking-tight flex items-center gap-2">
            <span>Vetted Technician Bench</span>
            <span className="px-2 py-0.5 rounded-full bg-brand-teal-50 border border-brand-teal-200 text-brand-teal-800 text-xs font-semibold">
              NIBM Roster
            </span>
          </h1>
          <p className="text-xs text-brand-grey-600 mt-1">
            Gate-cleared local plumbers and electricians backed by Tap &amp; Toggle
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="px-3.5 py-2 rounded-xl bg-brand-teal-600 hover:bg-brand-teal-500 text-white text-xs font-bold shadow transition flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Onboard Technician</span>
          </button>

          <button
            type="button"
            onClick={loadPros}
            className="p-2 rounded-xl bg-brand-grey-100 hover:bg-brand-grey-200 text-brand-grey-700 border border-brand-grey-300 transition cursor-pointer"
            title="Refresh Bench"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-white border border-brand-grey-300">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-brand-teal-800 uppercase tracking-wider">
              On Duty Active
            </span>
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          </div>
          <div className="mt-2 text-2xl font-black text-brand-grey-900">{activeCount}</div>
          <p className="text-[11px] text-brand-grey-600 mt-0.5">Available for instant dispatch</p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-brand-grey-300">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-sky-800 uppercase tracking-wider flex items-center gap-1">
              <Wrench className="w-3.5 h-3.5" />
              <span>Plumbers</span>
            </span>
          </div>
          <div className="mt-2 text-2xl font-black text-brand-grey-900">{plumbersCount}</div>
          <p className="text-[11px] text-brand-grey-600 mt-0.5">Leakage, valves, tanks &amp; pumps</p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-brand-grey-300">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-800 uppercase tracking-wider flex items-center gap-1">
              <Zap className="w-3.5 h-3.5" />
              <span>Electricians</span>
            </span>
          </div>
          <div className="mt-2 text-2xl font-black text-brand-grey-900">{electriciansCount}</div>
          <p className="text-[11px] text-brand-grey-600 mt-0.5">MCB, switches, wiring &amp; fans</p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-brand-grey-300">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-800 uppercase tracking-wider flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Gate Clearance</span>
            </span>
          </div>
          <div className="mt-2 text-2xl font-black text-brand-grey-900">{pros.length ? Math.round((pros.filter((p) => p.gate_list_status !== "pending").length / pros.length) * 100) : 0}%</div>
          <p className="text-[11px] text-brand-grey-600 mt-0.5">MyGate / NoBrokerHood pre-listed</p>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setFilterService("all")}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition ${
            filterService === "all"
              ? "bg-brand-teal-600 text-white"
              : "bg-brand-grey-100 text-brand-grey-600 hover:text-brand-grey-900"
          }`}
        >
          All Technicians ({pros.length})
        </button>
        <button
          type="button"
          onClick={() => setFilterService("plumbing")}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 ${
            filterService === "plumbing"
              ? "bg-brand-teal-700 text-white"
              : "bg-brand-grey-100 text-brand-grey-600 hover:text-brand-grey-900"
          }`}
        >
          <Wrench className="w-3.5 h-3.5" />
          <span>Plumbing Only ({plumbersCount})</span>
        </button>
        <button
          type="button"
          onClick={() => setFilterService("electrical")}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 ${
            filterService === "electrical"
              ? "bg-amber-600 text-white"
              : "bg-brand-grey-100 text-brand-grey-600 hover:text-brand-grey-900"
          }`}
        >
          <Zap className="w-3.5 h-3.5" />
          <span>Electrical Only ({electriciansCount})</span>
        </button>
      </div>

      {/* Technicians Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredPros.map((pro) => (
          <div
            key={pro.id}
            className="p-5 rounded-2xl bg-white border border-brand-grey-300 shadow-sm space-y-4 hover:border-brand-teal-200 transition"
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="bg-brand-grey-200 w-12 h-12 rounded-2xl border border-brand-grey-300 flex items-center justify-center text-brand-grey-900 font-bold text-lg shadow">
                  {pro.name.charAt(0)}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-extrabold text-brand-grey-900 text-base">{pro.name}</h3>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 ${
                        pro.service === "plumbing"
                          ? "bg-brand-teal-50 text-brand-teal-800 border border-brand-teal-200"
                          : "bg-amber-50 text-amber-800 border border-amber-200"
                      }`}
                    >
                      {pro.service === "plumbing" ? (
                        <Wrench className="w-3 h-3" />
                      ) : (
                        <Zap className="w-3 h-3" />
                      )}
                      <span>{pro.service}</span>
                    </span>
                  </div>
                  <a
                    href={`tel:${pro.phone.replace(/\s+/g, "")}`}
                    className="text-xs text-brand-grey-600 hover:text-brand-teal-800 flex items-center gap-1 mt-0.5"
                  >
                    <Phone className="w-3 h-3 text-brand-teal-700" />
                    <span>{pro.phone}</span>
                  </a>
                </div>
              </div>

              {/* Active Toggle Switch */}
              <button
                type="button"
                onClick={() => handleToggleStatus(pro.id, pro.active)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer flex items-center gap-1.5 ${
                  pro.active
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100"
                    : pro.gate_list_status === "pending"
                    ? "bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200"
                    : "bg-brand-grey-100 text-brand-grey-600 border-brand-grey-300 hover:bg-brand-grey-200"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    pro.active ? "bg-emerald-400" : "bg-brand-grey-500"
                  }`}
                />
                <span>
                  {pro.gate_list_status === "pending" && !pro.active
                    ? "Pending — tap to approve"
                    : pro.active
                    ? "On Duty"
                    : "Off Duty"}
                </span>
              </button>
            </div>

            {/* Quality & Vetting Specs */}
            <div className="grid grid-cols-2 gap-2 text-xs bg-white p-3 rounded-xl border border-brand-grey-200">
              <div>
                <span className="text-[10px] text-brand-grey-600 block">Quality Rating</span>
                <span className="text-brand-grey-900 font-bold flex items-center gap-1 mt-0.5">
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-700" />
                  <span>
                    {Number(pro.health_score || 5).toFixed(1)} / 5.0
                    <span className="ml-1.5 font-normal text-brand-grey-600">
                      ({pro.review_count || 0} review{(pro.review_count || 0) === 1 ? "" : "s"})
                    </span>
                  </span>
                </span>
              </div>
              <div>
                <span className="text-[10px] text-brand-grey-600 block">Base Visit Rate</span>
                <span className="text-brand-grey-900 font-bold mt-0.5 block">
                  ₹{pro.base_rate}
                </span>
              </div>
              <div className="col-span-2 pt-2 border-t border-brand-grey-200 flex items-center justify-between text-[11px]">
                <span className="text-brand-grey-600 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-brand-teal-700 shrink-0" />
                  <span className="truncate max-w-[200px]">{pro.vetting_docs_ref}</span>
                </span>
                <span className={pro.gate_list_status === "pending" ? "text-amber-700 font-semibold" : "text-emerald-700 font-semibold"}>
                  {pro.gate_list_status === "pending" ? "Awaiting vetting" : "Gate Cleared"}
                </span>
              </div>
            </div>

            {/* Actions */}
            <div className="pt-1 flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setResetPinPro(pro);
                  setNewPinValue("");
                  setResetSuccess(false);
                  setShowOwnPin(false);
                  setResetError(null);
                }}
                className={`py-2 px-3 rounded-xl border text-xs font-semibold transition flex items-center gap-1 cursor-pointer ${resetRequested.has(pro.id) ? "bg-amber-500 hover:bg-amber-600 border-amber-600 text-white" : "bg-brand-grey-100 hover:bg-brand-grey-200 border-brand-grey-300 text-brand-grey-700"}`}
                title="Reset Technician Access PIN"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{resetRequested.has(pro.id) ? "Issue new PIN" : "Reset PIN"}</span>
              </button>
              {resetRequested.has(pro.id) && (
                <span className="px-2.5 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-bold">
                  PIN reset requested
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
      {/* Onboard technician modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-brand-grey-950/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="add-pro-title">
          <form onSubmit={handleAddPro} className="bg-white border border-brand-grey-200 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-brand-grey-200">
              <h3 id="add-pro-title" className="text-base font-extrabold text-brand-grey-900">Onboard a technician</h3>
              <button type="button" onClick={() => setShowAddModal(false)} aria-label="Close" className="p-1 rounded-lg text-brand-grey-600 hover:text-brand-grey-900">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2 text-xs font-semibold text-brand-grey-800">
                Full name
                <input required value={newName} onChange={(e) => setNewName(e.target.value)} className="mt-1 w-full px-3 py-2.5 rounded-xl border border-brand-grey-300 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-brand-grey-800">
                Mobile number
                <input required inputMode="numeric" maxLength={10} value={newPhone} onChange={(e) => setNewPhone(e.target.value.replace(/\D/g, ""))} className="mt-1 w-full px-3 py-2.5 rounded-xl border border-brand-grey-300 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-brand-grey-800">
                Service
                <select value={newService} onChange={(e) => setNewService(e.target.value as ServiceType)} className="mt-1 w-full px-3 py-2.5 rounded-xl border border-brand-grey-300 text-sm font-normal bg-white">
                  <option value="plumbing">Plumbing</option>
                  <option value="electrical">Electrical</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-brand-grey-800">
                Base visit rate (₹)
                <input type="number" min={0} value={newBaseRate} onChange={(e) => setNewBaseRate(Number(e.target.value))} className="mt-1 w-full px-3 py-2.5 rounded-xl border border-brand-grey-300 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-brand-grey-800">
                Starting PIN (6 digits)
                <input required inputMode="numeric" maxLength={6} value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ""))} className="mt-1 w-full px-3 py-2.5 rounded-xl border border-brand-grey-300 text-sm font-mono tracking-widest" />
              </label>
              <label className="col-span-2 text-xs font-semibold text-brand-grey-800">
                UPI ID (optional)
                <input value={newUpiId} onChange={(e) => setNewUpiId(e.target.value)} placeholder="name@okhdfcbank" className="mt-1 w-full px-3 py-2.5 rounded-xl border border-brand-grey-300 text-sm font-normal" />
              </label>
              <label className="col-span-2 text-xs font-semibold text-brand-grey-800">
                Vetting notes (what you checked)
                <input value={newVetting} onChange={(e) => setNewVetting(e.target.value)} placeholder="e.g. Aadhaar + police verification seen" className="mt-1 w-full px-3 py-2.5 rounded-xl border border-brand-grey-300 text-sm font-normal" />
              </label>
            </div>
            <p className="text-[11px] text-brand-grey-600">Note the PIN and pass it to the technician. They can ask for a new one any time.</p>

            {formError && <p className="text-xs font-semibold text-red-700" role="alert">{formError}</p>}

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 rounded-xl text-xs font-semibold text-brand-grey-700 hover:bg-brand-grey-100">Cancel</button>
              <button type="submit" disabled={isSubmitting} className="px-5 py-2.5 rounded-xl bg-brand-teal-700 hover:bg-brand-teal-800 disabled:opacity-60 text-white text-xs font-extrabold">
                {isSubmitting ? "Adding…" : "Add technician"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset PIN modal: generate a temporary PIN, or choose one */}
      {resetPinPro && (
        <div className="fixed inset-0 z-50 bg-brand-grey-950/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="reset-pin-title">
          <div className="bg-white border border-brand-grey-200 rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-brand-grey-200">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-amber-700" />
                <h3 id="reset-pin-title" className="text-base font-extrabold text-brand-grey-900">Reset technician PIN</h3>
              </div>
              <button type="button" onClick={() => setResetPinPro(null)} aria-label="Close" className="p-1 rounded-lg text-brand-grey-600 hover:text-brand-grey-900">
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-brand-grey-700">
              For <strong className="text-brand-grey-900">{resetPinPro.name}</strong> ({resetPinPro.phone}).
              {resetRequested.has(resetPinPro.id) && <span className="ml-1 font-semibold text-amber-800">They asked for a reset.</span>}
            </p>

            {resetSuccess ? (
              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  <span>New PIN is active. Send it to the technician now.</span>
                </div>
                <div className="p-3 rounded-xl bg-brand-grey-100 border border-brand-grey-300 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-brand-grey-600 font-bold">New PIN</div>
                    <div className="text-2xl font-mono font-black text-brand-grey-900 tracking-widest">{newPinValue}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(newPinValue);
                        setCopiedPin(true);
                        setTimeout(() => setCopiedPin(false), 1500);
                      } catch {}
                    }}
                    className="px-3 py-2 rounded-lg bg-white border border-brand-grey-300 hover:bg-brand-grey-50 text-xs font-semibold text-brand-grey-900 flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedPin ? "Copied" : "Copy"}</span>
                  </button>
                </div>
                {waMeLink(resetPinPro.phone) && (
                  <a
                    href={waMeLink(resetPinPro.phone, `Hi ${resetPinPro.name}, your Tap & Toggle PIN is ${newPinValue}. Log in with your registered mobile number. Please don't share this PIN with anyone.`)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5b] text-white font-bold text-xs flex items-center justify-center gap-2"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Send on WhatsApp</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => { setResetPinPro(null); setCopiedPin(false); loadPros(); }}
                  className="w-full py-2.5 rounded-xl bg-brand-grey-900 hover:bg-brand-grey-800 text-white font-bold text-xs"
                >
                  Done
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={resetLoading}
                  onClick={async () => {
                    setResetLoading(true);
                    setResetError(null);
                    const res = await issueTemporaryPinAction(resetPinPro.id);
                    setResetLoading(false);
                    if (res.success && res.pin) {
                      setNewPinValue(res.pin);
                      setResetSuccess(true);
                    } else {
                      setResetError(res.error || "Could not set a temporary PIN.");
                    }
                  }}
                  className="w-full py-3 rounded-xl bg-brand-teal-700 hover:bg-brand-teal-800 disabled:opacity-60 text-white font-extrabold text-sm"
                >
                  {resetLoading ? "Generating…" : "Generate a temporary PIN"}
                </button>
                <p className="text-[11px] text-brand-grey-600">A random 6-digit PIN is set immediately and the old one stops working.</p>

                {!showOwnPin ? (
                  <button type="button" onClick={() => setShowOwnPin(true)} className="text-[11px] font-semibold text-brand-teal-800 underline underline-offset-2">
                    Or choose a PIN myself
                  </button>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (newPinValue.length !== 6) return;
                      setResetLoading(true);
                      setResetError(null);
                      const res = await resetProPinAction(resetPinPro.id, newPinValue);
                      setResetLoading(false);
                      if (res.success) setResetSuccess(true);
                      else setResetError(res.error || "Could not update the PIN.");
                    }}
                    className="flex gap-2"
                  >
                    <input
                      inputMode="numeric"
                      maxLength={6}
                      required
                      placeholder="6 digits"
                      value={newPinValue}
                      onChange={(e) => setNewPinValue(e.target.value.replace(/[^0-9]/g, ""))}
                      className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-white border border-brand-grey-300 text-sm font-mono tracking-widest text-center"
                    />
                    <button type="submit" disabled={resetLoading || newPinValue.length !== 6} className="px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs disabled:opacity-50">
                      Set
                    </button>
                  </form>
                )}
                {resetError && <p className="text-xs font-semibold text-red-700" role="alert">{resetError}</p>}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
