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
} from "lucide-react";
import { Pro, ServiceType } from "@/types/database";
import {
  fetchAdminProsAction,
  toggleProStatusAction,
  addProAction,
  resetProPinAction,
} from "@/app/actions/adminPros";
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
const loadPros = async () => {
    setLoading(true);
    const res = await fetchAdminProsAction();
    if (res.success && res.pros) {
      setPros(res.pros);
    }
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
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-brand-grey-800">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight flex items-center gap-2">
            <span>Vetted Technician Bench</span>
            <span className="px-2 py-0.5 rounded-full bg-brand-teal-900/80 border border-brand-teal-700 text-brand-teal-300 text-xs font-semibold">
              NIBM Roster
            </span>
          </h1>
          <p className="text-xs text-brand-grey-400 mt-1">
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
            className="p-2 rounded-xl bg-brand-grey-800 hover:bg-brand-grey-700 text-brand-grey-300 border border-brand-grey-700 transition cursor-pointer"
            title="Refresh Bench"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-brand-grey-800/80 border border-brand-grey-700">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-brand-teal-300 uppercase tracking-wider">
              On Duty Active
            </span>
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          </div>
          <div className="mt-2 text-2xl font-black text-white">{activeCount}</div>
          <p className="text-[11px] text-brand-grey-400 mt-0.5">Available for instant dispatch</p>
        </div>

        <div className="p-4 rounded-2xl bg-brand-grey-800/80 border border-brand-grey-700">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-sky-300 uppercase tracking-wider flex items-center gap-1">
              <Wrench className="w-3.5 h-3.5" />
              <span>Plumbers</span>
            </span>
          </div>
          <div className="mt-2 text-2xl font-black text-white">{plumbersCount}</div>
          <p className="text-[11px] text-brand-grey-400 mt-0.5">Leakage, valves, tanks &amp; pumps</p>
        </div>

        <div className="p-4 rounded-2xl bg-brand-grey-800/80 border border-brand-grey-700">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1">
              <Zap className="w-3.5 h-3.5" />
              <span>Electricians</span>
            </span>
          </div>
          <div className="mt-2 text-2xl font-black text-white">{electriciansCount}</div>
          <p className="text-[11px] text-brand-grey-400 mt-0.5">MCB, switches, wiring &amp; fans</p>
        </div>

        <div className="p-4 rounded-2xl bg-brand-grey-800/80 border border-brand-grey-700">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-300 uppercase tracking-wider flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Gate Clearance</span>
            </span>
          </div>
          <div className="mt-2 text-2xl font-black text-white">100%</div>
          <p className="text-[11px] text-brand-grey-400 mt-0.5">MyGate / NoBrokerHood pre-listed</p>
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
              : "bg-brand-grey-800 text-brand-grey-400 hover:text-white"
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
              : "bg-brand-grey-800 text-brand-grey-400 hover:text-white"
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
              : "bg-brand-grey-800 text-brand-grey-400 hover:text-white"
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
            className="p-5 rounded-2xl bg-brand-grey-800/60 border border-brand-grey-700/80 shadow-sm space-y-4 hover:border-brand-teal-600/50 transition"
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-brand-grey-700 to-brand-grey-800 border border-brand-grey-600 flex items-center justify-center text-white font-bold text-lg shadow">
                  {pro.name.charAt(0)}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-extrabold text-white text-base">{pro.name}</h3>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 ${
                        pro.service === "plumbing"
                          ? "bg-brand-teal-950 text-brand-teal-300 border border-brand-teal-800"
                          : "bg-amber-950 text-amber-300 border border-amber-800"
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
                    className="text-xs text-brand-grey-400 hover:text-brand-teal-300 flex items-center gap-1 mt-0.5"
                  >
                    <Phone className="w-3 h-3 text-brand-teal-400" />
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
                    ? "bg-emerald-950/80 text-emerald-300 border-emerald-700 hover:bg-emerald-900"
                    : "bg-brand-grey-800 text-brand-grey-400 border-brand-grey-700 hover:bg-brand-grey-700"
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
            <div className="grid grid-cols-2 gap-2 text-xs bg-brand-grey-900/60 p-3 rounded-xl border border-brand-grey-800">
              <div>
                <span className="text-[10px] text-brand-grey-400 block">Quality Rating</span>
                <span className="text-white font-bold flex items-center gap-1 mt-0.5">
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                  <span>
                    {Number(pro.health_score || 5).toFixed(1)} / 5.0
                    <span className="ml-1.5 font-normal text-brand-grey-400">
                      ({pro.review_count || 0} review{(pro.review_count || 0) === 1 ? "" : "s"})
                    </span>
                  </span>
                </span>
              </div>
              <div>
                <span className="text-[10px] text-brand-grey-400 block">Base Visit Rate</span>
                <span className="text-white font-bold mt-0.5 block">
                  ₹{pro.base_rate}
                </span>
              </div>
              <div className="col-span-2 pt-2 border-t border-brand-grey-800/80 flex items-center justify-between text-[11px]">
                <span className="text-brand-grey-400 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-brand-teal-400 shrink-0" />
                  <span className="truncate max-w-[200px]">{pro.vetting_docs_ref}</span>
                </span>
                <span className="text-emerald-400 font-semibold">
                  Gate Cleared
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
                }}
                className="py-2 px-3 rounded-xl bg-brand-grey-800 hover:bg-brand-grey-700 border border-brand-grey-700 text-brand-grey-300 hover:text-amber-400 text-xs font-semibold transition flex items-center gap-1 cursor-pointer"
                title="Reset Technician Access PIN"
              >
                <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                <span>Reset PIN</span>
              </button>
            </div>
          </div>
        ))}
      </div>
      {/* Reset PIN Modal */}
      {resetPinPro && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-brand-grey-900 border border-brand-grey-700 rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-brand-grey-800">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-amber-400" />
                <h3 className="text-base font-extrabold text-white">
                  Reset Technician PIN
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setResetPinPro(null)}
                className="p-1 rounded-lg text-brand-grey-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-brand-grey-300">
              Set a new 4 to 6-digit access code for{" "}
              <strong className="text-white">{resetPinPro.name}</strong> ({resetPinPro.phone}).
            </p>

            {resetSuccess ? (
              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-emerald-950/80 border border-emerald-700 text-emerald-300 text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>PIN updated. Share it with the technician directly (no SMS needed).</span>
                </div>
                <div className="p-3 rounded-xl bg-brand-grey-800 border border-brand-grey-700 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-brand-grey-400 font-bold">New PIN</div>
                    <div className="text-xl font-mono font-black text-white tracking-widest">{newPinValue}</div>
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
                    className="px-3 py-2 rounded-lg bg-brand-grey-700 hover:bg-brand-grey-600 text-xs font-semibold text-white cursor-pointer"
                  >
                    {copiedPin ? "Copied" : "Copy PIN"}
                  </button>
                </div>
                <p className="text-[11px] text-brand-grey-400">Tell the technician to log in with their registered number and this PIN.</p>
                <button
                  type="button"
                  onClick={() => { setResetPinPro(null); setCopiedPin(false); }}
                  className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs cursor-pointer"
                >
                  Done
                </button>
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newPinValue || newPinValue.length !== 6) return;
                  setResetLoading(true);
                  const res = await resetProPinAction(resetPinPro.id, newPinValue);
                  setResetLoading(false);
                  if (res.success) {
                    setResetSuccess(true);
                  }
                }}
                className="space-y-4"
              >
                <div>
                  <label className="text-xs font-semibold text-brand-grey-200 block mb-1">
                    New Numerical PIN (4–6 Digits)
                  </label>
                  <input
                    type="password"
                    maxLength={6}
                    required
                    placeholder="••••"
                    value={newPinValue}
                    onChange={(e) => setNewPinValue(e.target.value.replace(/[^0-9]/g, ""))}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-brand-grey-800 border border-brand-grey-700 text-sm text-white font-mono tracking-widest text-center"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setResetPinPro(null)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-brand-grey-400 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={resetLoading || newPinValue.length < 4}
                    className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs shadow-lg transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {resetLoading ? "Updating..." : "Update PIN"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
