"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { adminLoginAction, requestAdminPasswordResetAction } from "@/app/actions/authActions";
import { SITE_CONFIG } from "@/config/site";
import { ShieldAlert, Lock, Mail, ArrowRight, Sparkles, CheckCircle2 } from "lucide-react";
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
  const [mode, setMode] = useState<"login" | "forgot">("login");
  const [notice, setNotice] = useState<string | null>(null);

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
        setLoading(false);
        return;
      }

      // Set operator flag for UI presentation
      if (typeof window !== "undefined") {
        localStorage.setItem("tt_admin_authenticated", "true");
        localStorage.setItem("tt_admin_user", res.email || email);
      }

      router.push(nextPath);
    } catch (err: any) {
      setError(err?.message || "Failed to sign in. Please verify your credentials.");
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    const res = await requestAdminPasswordResetAction(email);
    setLoading(false);
    if (res.success) setNotice(res.message || "If that email belongs to an operator, a reset link is on its way.");
    else setError(res.error || "Couldn't send the reset email. Please try again.");
  };

  const handleDemoLogin = async () => {
    setLoading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("demo", "true");
      formData.append("email", "nibm_dispatcher@tapandtoggle.in");

      const res = await adminLoginAction(null, formData);

      if (res.success) {
        if (typeof window !== "undefined") {
          localStorage.setItem("tt_admin_authenticated", "true");
          localStorage.setItem("tt_admin_user", res.email || "nibm_dispatcher@tapandtoggle.in");
        }
        router.push(nextPath);
      } else {
        setError(res.error || "Failed to launch demo mode.");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to launch demo mode.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-brand-grey-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8 relative overflow-hidden">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        {/* Brand Header */}
        <Link href="/" className="flex w-fit mx-auto items-center gap-2 mb-4 group">
          <div className="bg-brand-teal-700 w-11 h-11 rounded-2xl flex items-center justify-center text-white font-display font-semibold text-xl shadow-soft">
            T
          </div>
          <span className="text-2xl font-semibold text-brand-grey-900 tracking-tight font-display">
            Tap &amp; Toggle
          </span>
        </Link>
        <div className="flex w-fit mx-auto items-center gap-1.5 px-3 py-1 rounded-full bg-brand-teal-50 border border-brand-teal-200 text-brand-teal-800 text-xs font-semibold mb-3">
          <Lock className="w-3.5 h-3.5 text-brand-amber-700" />
          <span>Dispatch &amp; Operations Portal</span>
        </div>
        <h2 className="font-display text-2xl sm:text-3xl font-semibold text-brand-grey-900">
          {mode === "login" ? "Operator Sign In" : "Reset your password"}
        </h2>
        <p className="mt-1 text-xs sm:text-sm text-brand-grey-600">
          {mode === "login"
            ? "Restricted access for NIBM dispatchers and operations team"
            : "We'll email a secure link to the operator address on file"}
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md px-4 sm:px-0">
        <div className="bg-white py-8 px-6 shadow-lift rounded-[2rem] border border-brand-grey-200 sm:px-10 animate-fade-up">
          {error && (
            <div className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="mb-5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2" role="status">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {mode === "forgot" ? (
          <form onSubmit={handleForgot} className="space-y-5">
            <div>
              <label htmlFor="reset-email" className="block text-xs font-semibold text-brand-grey-800 mb-1.5">
                Operator Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-brand-grey-600 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-brand-grey-300 text-brand-grey-900 text-sm focus:ring-2 focus:ring-brand-teal-500 focus:border-brand-teal-500 outline-none transition"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-brand-teal-700 hover:bg-brand-teal-800 text-white font-bold text-sm transition disabled:opacity-50"
            >
              {loading ? "Sending…" : "Send reset link"}
            </button>
            <button
              type="button"
              onClick={() => { setMode("login"); setError(null); setNotice(null); }}
              className="w-full text-xs font-semibold text-brand-teal-800 hover:underline"
            >
              &larr; Back to sign in
            </button>
          </form>
          ) : (
          <form onSubmit={handleLogin} className="space-y-5">
            <div>
              <label
                htmlFor="admin-email"
                className="block text-xs font-semibold text-brand-grey-800 mb-1.5"
              >
                Operator Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-brand-grey-600 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="admin-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="dispatcher@tapandtoggle.in"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-brand-grey-300 text-brand-grey-900 text-sm focus:ring-2 focus:ring-brand-teal-500 focus:border-brand-teal-500 outline-none transition"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="block text-xs font-semibold text-brand-grey-800 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-brand-grey-600 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="admin-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="********"
                  autoComplete="current-password"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-brand-grey-300 text-brand-grey-900 text-sm focus:ring-2 focus:ring-brand-teal-500 focus:border-brand-teal-500 outline-none transition"
                />
              </div>
              <div className="mt-2 text-right">
                <button
                  type="button"
                  onClick={() => { setMode("forgot"); setError(null); setNotice(null); }}
                  className="text-xs font-semibold text-brand-teal-800 hover:underline"
                >
                  Forgot password?
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-brand-teal-700 hover:bg-brand-teal-800 text-white font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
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
          )}

          {/* Local Dev & Demo Instant Access (never shown on deployed sites) */}
          {process.env.NODE_ENV !== "production" && (
          <div className="mt-6 pt-6 border-t border-brand-grey-300 text-center">
            <p className="text-xs text-brand-grey-600 mb-3">
              Testing locally without remote Supabase auth configured?
            </p>
            <button
              type="button"
              onClick={handleDemoLogin}
              className="w-full py-2.5 px-4 rounded-xl bg-brand-amber-50 hover:bg-brand-amber-50 border border-brand-amber-200 text-brand-amber-800 font-semibold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-brand-amber-700" />
              <span>Instant Launch in Operator Demo Mode</span>
            </button>
          </div>
          )}

          <div className="mt-5 text-center">
            <Link
              href="/"
              className="text-xs text-brand-teal-700 hover:text-brand-teal-800 underline"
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
    <Suspense fallback={<div className="min-h-screen bg-brand-grey-50" />}>
      <AdminLoginInner />
    </Suspense>
  );
}