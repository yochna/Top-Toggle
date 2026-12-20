"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  adminForgotPasswordAction,
  adminLoginAction,
} from "@/app/actions/authActions";
import { ShieldAlert, Lock, Mail, ArrowRight, CheckCircle2 } from "lucide-react";
import Link from "next/link";

function safeNext(next: string | null) {
  if (!next) return "/admin";
  if (!next.startsWith("/") || next.startsWith("//")) return "/admin";
  return next;
}

function AdminLoginInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = safeNext(searchParams.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForgot, setShowForgot] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [forgotNotice, setForgotNotice] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append("email", email);
      formData.append("password", password);

      const res = await adminLoginAction(null, formData);
      if (!res.success) {
        setError(res.error || "Failed to sign in. Please verify your credentials.");
        return;
      }
      router.push(nextPath);
    } catch {
      setError("Failed to sign in. Please verify your credentials.");
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotLoading(true);
    setForgotError(null);
    setForgotNotice(null);

    try {
      const formData = new FormData();
      formData.append("email", forgotEmail || email);
      const res = await adminForgotPasswordAction(null, formData);
      if (res.success) {
        setForgotNotice(
          res.message || "If this email belongs to an operator account, a reset link has been sent."
        );
      } else {
        setForgotError(res.error || "Couldn't request a reset. Please try again.");
      }
    } catch {
      setForgotError("Couldn't request a reset. Please try again.");
    } finally {
      setForgotLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-brand-grey-900 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <Link href="/" className="inline-flex items-center gap-2 mb-4 group">
          <div className="w-10 h-10 rounded-xl bg-brand-teal-600 flex items-center justify-center text-white font-extrabold text-xl shadow-md">
            T
          </div>
          <span className="text-2xl font-black text-white tracking-tight">
            Tap &amp; Toggle
          </span>
        </Link>
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-teal-950 border border-brand-teal-800 text-brand-teal-300 text-xs font-semibold mb-2">
          <Lock className="w-3.5 h-3.5 text-brand-amber-400" />
          <span>Dispatch &amp; Operations Portal</span>
        </div>
        <h2 className="text-xl sm:text-2xl font-bold text-brand-grey-100">
          {showForgot ? "Reset Operator Password" : "Operator Sign In"}
        </h2>
        <p className="mt-1 text-xs sm:text-sm text-brand-grey-400">
          Restricted access for NIBM dispatchers and operations team
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md px-4 sm:px-0">
        <div className="bg-brand-grey-800 py-8 px-6 shadow-2xl rounded-2xl border border-brand-grey-700 sm:px-10">
          {!showForgot ? (
            <>
              {error && (
                <div className="mb-5 p-3.5 rounded-xl bg-red-950 border border-red-800 text-red-200 text-xs flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleLogin} className="space-y-5">
                <div>
                  <label
                    htmlFor="admin-email"
                    className="block text-xs font-semibold text-brand-grey-200 mb-1.5"
                  >
                    Operator Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-brand-grey-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="admin-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="dispatcher@tapandtoggle.in"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-brand-grey-900 border border-brand-grey-700 text-brand-grey-100 text-sm focus:ring-2 focus:ring-brand-teal-500 focus:border-brand-teal-500 outline-none transition"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="admin-password"
                    className="block text-xs font-semibold text-brand-grey-200 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-brand-grey-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="admin-password"
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="********"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-brand-grey-900 border border-brand-grey-700 text-brand-grey-100 text-sm focus:ring-2 focus:ring-brand-teal-500 focus:border-brand-teal-500 outline-none transition"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 rounded-xl bg-brand-teal-600 hover:bg-brand-teal-500 text-white font-bold text-sm shadow-lg transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {loading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Verifying...</span>
                    </>
                  ) : (
                    <>
                      <span>Sign In as Dispatcher</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              <div className="mt-6 pt-6 border-t border-brand-grey-700 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setForgotEmail(email);
                    setShowForgot(true);
                    setError(null);
                  }}
                  className="text-xs font-semibold text-brand-teal-300 hover:text-brand-teal-200 transition cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>
            </>
          ) : (
            <>
              {forgotError && (
                <div className="mb-5 p-3.5 rounded-xl bg-red-950 border border-red-800 text-red-200 text-xs flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
                  <span>{forgotError}</span>
                </div>
              )}
              {forgotNotice && (
                <div className="mb-5 p-3.5 rounded-xl bg-emerald-950 border border-emerald-800 text-emerald-200 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{forgotNotice}</span>
                </div>
              )}

              <form onSubmit={handleForgot} className="space-y-5">
                <div>
                  <label
                    htmlFor="forgot-email"
                    className="block text-xs font-semibold text-brand-grey-200 mb-1.5"
                  >
                    Operator Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-brand-grey-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="forgot-email"
                      type="email"
                      required
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="dispatcher@tapandtoggle.in"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-brand-grey-900 border border-brand-grey-700 text-brand-grey-100 text-sm focus:ring-2 focus:ring-brand-teal-500 focus:border-brand-teal-500 outline-none transition"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={forgotLoading}
                  className="w-full py-3 rounded-xl bg-brand-teal-600 hover:bg-brand-teal-500 text-white font-bold text-sm shadow-lg transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {forgotLoading ? "Sending reset link..." : "Send Password Reset Link"}
                </button>
              </form>

              <p className="mt-4 text-[11px] leading-relaxed text-brand-grey-400">
                Reset links are sent only to allow-listed operator emails. If this
                deployment uses a single owner-managed password, ask the project owner
                to rotate it in Vercel.
              </p>

              <div className="mt-6 pt-6 border-t border-brand-grey-700 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setShowForgot(false);
                    setForgotError(null);
                    setForgotNotice(null);
                  }}
                  className="text-xs font-semibold text-brand-grey-300 hover:text-white transition cursor-pointer"
                >
                  ← Back to sign in
                </button>
              </div>
            </>
          )}

          <div className="mt-5 text-center">
            <Link
              href="/"
              className="text-xs text-brand-teal-400 hover:text-brand-teal-300 underline"
            >
              &larr; Return to Customer Landing Page
            </Link>
          </div>
        </div>

        <p className="text-center text-[11px] text-brand-grey-500 mt-6">
          Tap &amp; Toggle Dispatch System &bull; Hyperlocal Home Services for NIBM, Pune
        </p>
      </div>
    </div>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-brand-grey-900" />}>
      <AdminLoginInner />
    </Suspense>
  );
}
