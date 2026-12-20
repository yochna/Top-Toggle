"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { adminSetPasswordAction } from "@/app/actions/authActions";
import { Lock, ShieldAlert, CheckCircle2, ArrowRight } from "lucide-react";

export default function AdminResetPasswordPage() {
  const router = useRouter();
  const [tokens, setTokens] = useState<{ access: string; refresh: string } | null>(null);
  const [linkChecked, setLinkChecked] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const access = params.get("access_token") || "";
    const refresh = params.get("refresh_token") || "";
    if (access && refresh) setTokens({ access, refresh });
    setLinkChecked(true);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokens) {
      setError("This reset link is invalid or has expired. Request a new one.");
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);

    try {
      const formData = new FormData();
      formData.append("access_token", tokens.access);
      formData.append("refresh_token", tokens.refresh);
      formData.append("password", password);
      formData.append("confirm_password", confirmPassword);

      const res = await adminSetPasswordAction(null, formData);
      if (!res.success) {
        setError(res.error || "Couldn't update the password. Please try again.");
        return;
      }
      setNotice(res.message || "Password updated. Redirecting to sign in...");
      router.push("/admin/login");
    } catch {
      setError("Couldn't update the password. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-brand-grey-900 flex flex-col justify-center items-center px-4 py-12">
      <div className="w-full max-w-md text-center mb-8">
        <div className="inline-flex w-12 h-12 rounded-xl bg-brand-teal-600 items-center justify-center text-white shadow-md mb-3">
          <Lock className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-black text-white">Choose a new operator password</h1>
        <p className="text-xs text-brand-grey-400 mt-2">
          Tap &amp; Toggle dispatch and operations portal
        </p>
      </div>

      <div className="w-full max-w-md bg-brand-grey-800 rounded-2xl border border-brand-grey-700 shadow-2xl px-6 py-8 sm:px-10">
        {error && (
          <div className="mb-5 p-3.5 rounded-xl bg-red-950 border border-red-800 text-red-200 text-xs flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="mb-5 p-3.5 rounded-xl bg-emerald-950 border border-emerald-800 text-emerald-200 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {!linkChecked ? (
          <p className="text-xs text-brand-grey-400 text-center">Checking reset link...</p>
        ) : !tokens ? (
          <div className="space-y-5 text-center">
            <p className="text-sm text-brand-grey-200">
              This reset link is missing or has expired.
            </p>
            <Link
              href="/admin/login"
              className="inline-flex items-center justify-center gap-2 w-full py-3 rounded-xl bg-brand-teal-600 hover:bg-brand-teal-500 text-white font-bold text-sm transition"
            >
              Request a new reset link
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="new-password"
                className="block text-xs font-semibold text-brand-grey-200 mb-1.5"
              >
                New Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-brand-grey-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="new-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-brand-grey-900 border border-brand-grey-700 text-brand-grey-100 text-sm focus:ring-2 focus:ring-brand-teal-500 focus:border-brand-teal-500 outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="confirm-password"
                className="block text-xs font-semibold text-brand-grey-200 mb-1.5"
              >
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-brand-grey-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="confirm-password"
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat new password"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-brand-grey-900 border border-brand-grey-700 text-brand-grey-100 text-sm focus:ring-2 focus:ring-brand-teal-500 focus:border-brand-teal-500 outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-brand-teal-600 hover:bg-brand-teal-500 text-white font-bold text-sm shadow-lg transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {loading ? "Updating password..." : "Update Password"}
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
        )}
      </div>

      <div className="mt-6 text-center">
        <Link href="/" className="text-xs text-brand-grey-500 hover:text-brand-grey-300">
          ← Return to customer website
        </Link>
      </div>
    </div>
  );
}
