"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Lock, ShieldAlert } from "lucide-react";
import { completeAdminPasswordResetAction } from "@/app/actions/authActions";

/**
 * Landing page for the emailed reset link. Supabase appends the one-time token to
 * the URL after "#". We read it here, send it to the server (which verifies it,
 * checks the operator allow-list and the password policy), and clear it from the
 * address bar.
 */
export default function AdminResetPasswordPage() {
  const [token, setToken] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const readOnce = useRef(false);

  useEffect(() => {
    // React dev mode runs effects twice; the token is cleared from the URL after the first read.
    if (readOnce.current) return;
    readOnce.current = true;
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const t = params.get("access_token");
    const err = params.get("error_description");
    if (t && params.get("type") === "recovery") setToken(t);
    else if (err) setLinkError(err.replace(/\+/g, " "));
    else setLinkError("This reset link is missing or incomplete. Request a new one from the sign-in page.");
    // Keep the token out of history and screenshots.
    window.history.replaceState(null, "", window.location.pathname);
    setChecked(true);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (pw !== pw2) {
      setError("The two passwords don't match.");
      return;
    }
    if (!token) return;
    setBusy(true);
    const res = await completeAdminPasswordResetAction(token, pw);
    setBusy(false);
    if (res.success) setDone(true);
    else setError(res.error || "Couldn't set the new password.");
  };

  return (
    <div className="min-h-screen bg-brand-grey-50 flex flex-col justify-center py-12 px-4">
      <div className="mx-auto w-full max-w-md">
        <div className="text-center mb-6">
          <h1 className="font-display text-3xl font-semibold text-brand-grey-900">Set a new password</h1>
          <p className="mt-1 text-sm text-brand-grey-600">Tap &amp; Toggle operator console</p>
        </div>

        <div className="bg-white rounded-[2rem] border border-brand-grey-200 p-6 sm:p-8 shadow-lift animate-fade-up">
          {!checked ? (
            <p className="text-sm text-brand-grey-600 text-center">Checking your link…</p>
          ) : done ? (
            <div className="text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <p className="text-sm text-brand-grey-800 font-semibold">Your password has been changed.</p>
              <Link href="/admin/login" className="inline-block w-full py-3 rounded-xl bg-brand-teal-700 hover:bg-brand-teal-800 text-white font-bold text-sm">
                Go to sign in
              </Link>
            </div>
          ) : linkError ? (
            <div className="space-y-4 text-center">
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2 text-left" role="alert">
                <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                <span>{linkError}</span>
              </div>
              <Link href="/admin/login" className="text-xs font-semibold text-brand-teal-800 hover:underline">
                &larr; Back to sign in to request a new link
              </Link>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-5">
              <div>
                <label htmlFor="new-password" className="block text-xs font-semibold text-brand-grey-800 mb-1.5">New password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-brand-grey-600 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="new-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={pw}
                    onChange={(e) => setPw(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-brand-grey-300 text-sm focus:ring-2 focus:ring-brand-teal-500 outline-none"
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-brand-grey-600">At least 12 characters, with letters and numbers.</p>
              </div>
              <div>
                <label htmlFor="confirm-password" className="block text-xs font-semibold text-brand-grey-800 mb-1.5">Confirm new password</label>
                <input
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={pw2}
                  onChange={(e) => setPw2(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-brand-grey-300 text-sm focus:ring-2 focus:ring-brand-teal-500 outline-none"
                />
              </div>
              {error && (
                <p className="text-xs font-semibold text-red-700" role="alert">
                  {error}
                </p>
              )}
              <button type="submit" disabled={busy} className="w-full py-3 rounded-xl bg-brand-teal-700 hover:bg-brand-teal-800 disabled:opacity-60 text-white font-bold text-sm">
                {busy ? "Saving…" : "Save new password"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
