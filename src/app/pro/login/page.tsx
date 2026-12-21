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
    <div className="min-h-screen bg-brand-grey-50 flex flex-col justify-center items-center px-4 py-12 relative overflow-hidden">
      {/* Background Glow */}

      <div className="w-full max-w-md relative z-10">
        {/* Brand Header */}
        <div className="text-center mb-8">
          <div className="inline-flex w-16 h-16 rounded-2xl bg-amber-500 items-center justify-center text-brand-grey-950 shadow-soft mb-4 ring-8 ring-amber-100">
            <HardHat className="w-8 h-8" />
          </div>
          <h1 className="font-display text-3xl font-semibold text-brand-grey-900 tracking-tight">
            Tap &amp; Toggle <span className="text-amber-700">PRO</span>
          </h1>
          <p className="text-sm text-brand-grey-600 mt-2 max-w-sm mx-auto leading-relaxed">
            Technician Dispatch &amp; Job Management Portal for Verified Plumbers &amp; Electricians
          </p>
        </div>

        {/* Login Card */}
        <div className="p-6 sm:p-8 rounded-[2rem] bg-white border border-brand-grey-200 shadow-lift space-y-6 animate-fade-up">
          <div className="flex items-center justify-between pb-3 border-b border-brand-grey-200">
            <span className="text-xs font-bold text-brand-grey-700 uppercase tracking-wider">
              {mode === "login" ? "Technician Sign In" : mode === "register" ? "Register as Technician" : "Reset Your PIN"}
            </span>
            <button
              type="button"
              onClick={() => switchMode(mode === "login" ? "register" : "login")}
              className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-bold cursor-pointer"
            >
              {mode === "login" ? "New? Register" : "Have account? Sign in"}
            </button>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "register" && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-brand-grey-700 mb-1.5">Your Name</label>
                  <input
                    type="text"
                    required
                    placeholder="Full name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-white border border-brand-grey-300 text-brand-grey-900 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 placeholder:text-brand-grey-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-brand-grey-700 mb-1.5">Service</label>
                  <select
                    value={service}
                    onChange={(e) => setService(e.target.value as "plumbing" | "electrical")}
                    className="w-full px-4 py-3 rounded-xl bg-white border border-brand-grey-300 text-brand-grey-900 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="plumbing">Plumbing</option>
                    <option value="electrical">Electrical</option>
                  </select>
                </div>
              </>
            )}

            {/* Phone Number */}
            <div>
              <label className="block text-xs font-semibold text-brand-grey-700 mb-1.5">
                Mobile Number
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-brand-grey-600 font-medium text-xs">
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
                  className="w-full pl-12 pr-4 py-3 rounded-xl bg-white border border-brand-grey-300 text-brand-grey-900 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 placeholder:text-brand-grey-500 font-mono tracking-wide"
                />
              </div>
            </div>

            {/* One-time code (forgot-PIN step 2) */}
            {mode === "forgot" && resetStep === "confirm" && (
              <div>
                <label className="block text-xs font-semibold text-brand-grey-700 mb-1.5">
                  6-digit code we sent you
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
                  className="w-full px-4 py-3 rounded-xl bg-white border border-brand-grey-300 text-brand-grey-900 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 placeholder:text-brand-grey-500 tracking-widest font-mono"
                />
              </div>
            )}

            {/* PIN Entry */}
            {(mode !== "forgot" || resetStep === "confirm") && (
              <div>
                <label className="block text-xs font-semibold text-brand-grey-700 mb-1.5">
                  {mode === "login" ? "PIN" : "Create a 6-Digit PIN"}
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-brand-grey-600">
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
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-white border border-brand-grey-300 text-brand-grey-900 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 placeholder:text-brand-grey-500 tracking-widest font-mono"
                  />
                </div>
                {mode !== "login" && (
                  <p className="mt-1.5 text-[11px] text-brand-grey-600">
                    Avoid easy PINs like 123456 or 111111.
                  </p>
                )}
              </div>
            )}
            {/* Submit Button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-sm shadow-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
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
                        ? "Request PIN reset"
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
                className="w-full py-2.5 rounded-xl bg-white hover:bg-brand-grey-100 border border-brand-grey-300 text-brand-grey-800 text-xs font-semibold transition cursor-pointer"
              >
                Forgot PIN? Request a reset
              </button>
            )}
          </form>

          {/* Help */}
          <div className="p-3 rounded-xl bg-white border border-brand-grey-200 text-[11px] text-brand-grey-600 space-y-1">
            <div className="flex items-center gap-1.5 text-brand-grey-700 font-semibold">
              <HelpCircle className="w-3.5 h-3.5 text-amber-700" />
              <span>How access works</span>
            </div>
            <p>
              New technicians register here, then Tap &amp; Toggle dispatch verifies your ID before you can take jobs.
              Forgot your PIN? Tap &ldquo;Request PIN reset&rdquo; and dispatch will help you get back in.
            </p>
          </div>
        </div>

        {/* Back Link */}
        <div className="mt-6 text-center">
          <Link
            href="/"
            className="text-xs text-brand-grey-500 hover:text-brand-grey-700 transition"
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
    <Suspense fallback={<div className="min-h-screen bg-white" />}>
      <ProLoginInner />
    </Suspense>
  );
}