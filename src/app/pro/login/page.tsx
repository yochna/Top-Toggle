"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  HardHat,
  Phone,
  ArrowRight,
  AlertCircle,
  HelpCircle,
  KeyRound,
  CheckCircle2,
  UserPlus,
} from "lucide-react";
import {
  proLoginAction,
  registerProAction,
  requestProPinResetAction,
  resetOwnProPinAction,
} from "@/app/actions/proAuthActions";

function safeNext(next: string | null) {
  if (!next) return "/pro";
  if (!next.startsWith("/") || next.startsWith("//")) return "/pro";
  return next;
}

function ProLoginInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = safeNext(searchParams.get("next"));
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [resetStep, setResetStep] = useState<"request" | "confirm">("request");
  const [otp, setOtp] = useState("");
  const [name, setName] = useState("");
  const [service, setService] = useState<"plumbing" | "electrical">("plumbing");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const switchMode = (next: "login" | "register" | "forgot") => {
    setMode(next);
    setResetStep("request");
    setOtp("");
    setPin("");
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);

    const formData = new FormData();
    formData.append("phone", phone);

    if (mode === "forgot") {
      if (resetStep === "request") {
        const res = await requestProPinResetAction(formData);
        if (res.success && res.manual) {
          setNotice(res.message || "Please contact dispatch to reset your PIN.");
        } else if (res.success) {
          setResetStep("confirm");
          setNotice(res.message || "If this number is registered, a code has been sent by SMS.");
        } else {
          setError(res.error || "Couldn't send a code. Please try again.");
        }
        setLoading(false);
        return;
      }
      formData.append("otp", otp);
      formData.append("pin", pin);
      const res = await resetOwnProPinAction(formData);
      if (res.success && res.pending) {
        switchMode("login");
        setNotice(res.message || "PIN updated. Your account is awaiting approval.");
      } else if (res.success) {
        router.push(nextPath);
        return;
      } else {
        setError(res.error || "Couldn't reset PIN. Please try again.");
      }
      setLoading(false);
      return;
    }

    formData.append("pin", pin);

    if (mode === "register") {
      formData.append("name", name);
      formData.append("service", service);
      const res = await registerProAction(formData);
      if (res.success) {
        // No session is issued: an admin must vet the account first.
        switchMode("login");
        setNotice(res.message || "Submitted. Dispatch will contact you after verification.");
      } else {
        setError(res.error || "Couldn't create account. Please try again.");
      }
      setLoading(false);
      return;
    }

    const res = await proLoginAction(null, formData);
    if (res.success) {
      router.push(nextPath);
    } else {
      setError(res.error || "Login failed. Check your mobile number and PIN.");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-brand-grey-950 flex flex-col justify-center items-center px-4 py-12 relative overflow-hidden">
      {/* Background Glow */}
      <div className="absolute top-1/4 -left-20 w-80 h-80 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 -right-20 w-80 h-80 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md relative z-10">
        {/* Brand Header */}
        <div className="text-center mb-8">
          <div className="inline-flex w-16 h-16 rounded-2xl bg-amber-500 items-center justify-center text-black shadow-xl shadow-amber-500/20 mb-4 ring-4 ring-amber-500/20">
            <HardHat className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-black text-white tracking-tight">
            Tap &amp; Toggle <span className="text-amber-400">PRO</span>
          </h1>
          <p className="text-xs text-brand-grey-400 mt-1.5 max-w-xs mx-auto">
            Technician Dispatch &amp; Job Management Portal for Verified Plumbers &amp; Electricians
          </p>
        </div>

        {/* Login Card */}
        <div className="p-6 sm:p-8 rounded-3xl bg-brand-grey-900 border border-brand-grey-800 shadow-2xl space-y-6">
          <div className="flex items-center justify-between pb-3 border-b border-brand-grey-800">
            <span className="text-xs font-bold text-brand-grey-300 uppercase tracking-wider">
              {mode === "login" ? "Technician Sign In" : mode === "register" ? "Register as Technician" : "Reset Your PIN"}
            </span>
            <button
              type="button"
              onClick={() => switchMode(mode === "login" ? "register" : "login")}
              className="px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400 text-[10px] font-bold cursor-pointer"
            >
              {mode === "login" ? "New? Register" : "Have account? Sign in"}
            </button>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "register" && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-brand-grey-300 mb-1.5">Your Name</label>
                  <input
                    type="text"
                    required
                    placeholder="Full name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-brand-grey-800/80 border border-brand-grey-700 text-white text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 placeholder:text-brand-grey-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-brand-grey-300 mb-1.5">Service</label>
                  <select
                    value={service}
                    onChange={(e) => setService(e.target.value as "plumbing" | "electrical")}
                    className="w-full px-4 py-3 rounded-xl bg-brand-grey-800/80 border border-brand-grey-700 text-white text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="plumbing">Plumbing</option>
                    <option value="electrical">Electrical</option>
                  </select>
                </div>
              </>
            )}

            {/* Phone Number */}
            <div>
              <label className="block text-xs font-semibold text-brand-grey-300 mb-1.5">
                Mobile Number
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-brand-grey-400 font-medium text-xs">
                  <span>+91</span>
                </div>
                <input
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={10}
                  required
                  placeholder="98220 11111"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/[^0-9]/g, ""))}
                  className="w-full pl-12 pr-4 py-3 rounded-xl bg-brand-grey-800/80 border border-brand-grey-700 text-white text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 placeholder:text-brand-grey-500 font-mono tracking-wide"
                />
              </div>
            </div>

            {/* One-time code (forgot-PIN step 2) */}
            {mode === "forgot" && resetStep === "confirm" && (
              <div>
                <label className="block text-xs font-semibold text-brand-grey-300 mb-1.5">
                  6-digit code from SMS
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]*"
                  maxLength={6}
                  required
                  placeholder="123456"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, ""))}
                  className="w-full px-4 py-3 rounded-xl bg-brand-grey-800/80 border border-brand-grey-700 text-white text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 placeholder:text-brand-grey-500 tracking-widest font-mono"
                />
              </div>
            )}

            {/* PIN Entry */}
            {(mode !== "forgot" || resetStep === "confirm") && (
              <div>
                <label className="block text-xs font-semibold text-brand-grey-300 mb-1.5">
                  {mode === "login" ? "PIN" : "Create a 6-Digit PIN"}
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-brand-grey-400">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                    pattern="[0-9]*"
                    maxLength={6}
                    required
                    placeholder={mode === "login" ? "Enter PIN" : "Choose a 6-digit PIN"}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ""))}
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-brand-grey-800/80 border border-brand-grey-700 text-white text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 placeholder:text-brand-grey-500 tracking-widest font-mono"
                  />
                </div>
                {mode !== "login" && (
                  <p className="mt-1.5 text-[11px] text-brand-grey-400">
                    Avoid easy PINs like 123456 or 111111.
                  </p>
                )}
              </div>
            )}
            {/* Submit Button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-sm shadow-lg shadow-amber-500/20 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {loading ? (
                <span>Please wait...</span>
              ) : (
                <>
                  <span>
                    {mode === "register"
                      ? "Submit for Verification"
                      : mode === "forgot"
                      ? resetStep === "request"
                        ? "Send Code by SMS"
                        : "Set New PIN & Sign In"
                      : "Sign In to Dashboard"}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            {mode === "login" && (
              <button
                type="button"
                onClick={() => switchMode("forgot")}
                className="w-full py-2.5 rounded-xl bg-brand-grey-800/70 hover:bg-brand-grey-800 border border-brand-grey-700 text-brand-grey-200 text-xs font-semibold transition cursor-pointer"
              >
                Forgot PIN? Reset with SMS code
              </button>
            )}
          </form>

          {/* Help */}
          <div className="p-3 rounded-xl bg-brand-grey-950/60 border border-brand-grey-800 text-[11px] text-brand-grey-400 space-y-1">
            <div className="flex items-center gap-1.5 text-brand-grey-300 font-semibold">
              <HelpCircle className="w-3.5 h-3.5 text-amber-400" />
              <span>How access works</span>
            </div>
            <p>
              New technicians register here, then Tap &amp; Toggle dispatch verifies your ID before you can take jobs.
              Forgot your PIN? We&apos;ll send a one-time code by SMS to the number on your account.
            </p>
          </div>
        </div>

        {/* Back Link */}
        <div className="mt-6 text-center">
          <Link
            href="/"
            className="text-xs text-brand-grey-500 hover:text-brand-grey-300 transition"
          >
            ← Return to Tap &amp; Toggle Public Website
          </Link>
        </div>
      </div>
    </div>
  );
}
export default function ProLoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-brand-grey-950" />}>
      <ProLoginInner />
    </Suspense>
  );
}