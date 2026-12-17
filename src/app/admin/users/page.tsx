"use client";

export const dynamic = "force-dynamic";

import React, { useEffect, useState } from "react";
import { ShieldCheck, UserPlus, RefreshCw, Mail, KeyRound, AlertTriangle, CheckCircle2 } from "lucide-react";
import { createAdminUserAction, listAdminUsersAction, AdminUserRow } from "@/app/actions/adminUsers";

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await listAdminUsersAction();
    if (res.success) setUsers(res.users);
    else setError(res.error || "Could not load admin users.");
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    const res = await createAdminUserAction({ email, password });
    if (res.success) {
      setSuccess(`Admin access granted to ${email.trim().toLowerCase()}. They can now sign in from the Admin login page.`);
      setEmail("");
      setPassword("");
      await load();
    } else {
      setError(res.error || "Could not create admin user.");
    }
    setSaving(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-white flex items-center gap-2.5">
            <ShieldCheck className="w-6 h-6 text-brand-teal-400" />
            <span>Admin Access</span>
          </h1>
          <p className="text-xs text-brand-grey-400 mt-1">
            You control who can sign in to the admin panel. Add an admin by email and password.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="p-2 rounded-xl bg-brand-grey-800 hover:bg-brand-grey-700 border border-brand-grey-700 text-brand-grey-300 transition cursor-pointer self-start"
          title="Refresh"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="p-4 rounded-2xl bg-brand-teal-950/30 border border-brand-teal-800/60 text-sm text-brand-teal-100 space-y-1">
        <p className="font-semibold text-brand-teal-200">How admin access works</p>
        <p className="text-xs text-brand-teal-100/90">
          The first admin can sign in using the configured <span className="font-semibold">ADMIN_PASSWORD</span> (set in Vercel env). 
          From here, you can add other admins by email. They will sign in on the Admin login page using their email and the password you set.
        </p>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-500/40 bg-red-950/60 px-4 py-3 text-sm text-red-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-950/50 px-4 py-3 text-sm text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{success}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleCreate} className="p-5 rounded-2xl bg-brand-grey-950 border border-brand-grey-800 space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-brand-amber-400" />
            <h2 className="text-sm font-bold text-white">Add admin</h2>
          </div>

          <div>
            <label className="block text-xs font-semibold text-brand-grey-300 mb-1.5">Admin email</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-brand-grey-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-brand-grey-900 border border-brand-grey-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-brand-teal-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-brand-grey-300 mb-1.5">Temporary password</label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-brand-grey-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-brand-grey-900 border border-brand-grey-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-brand-teal-500"
              />
            </div>
            <p className="mt-1.5 text-[11px] text-brand-grey-400">Share this password securely with the admin. They can be asked to change it later.</p>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 rounded-xl bg-brand-teal-600 hover:bg-brand-teal-500 text-white font-bold text-sm transition disabled:opacity-50 cursor-pointer"
          >
            {saving ? "Creating admin..." : "Grant admin access"}
          </button>
        </form>

        <div className="p-5 rounded-2xl bg-brand-grey-950 border border-brand-grey-800">
          <h2 className="text-sm font-bold text-white mb-3">Existing admin users</h2>
          {loading ? (
            <p className="text-xs text-brand-grey-400">Loading users...</p>
          ) : users.length === 0 ? (
            <p className="text-xs text-brand-grey-400">
              No Supabase Auth users found (or Supabase admin API is not available). You can still sign in using the configured <span className="font-semibold">ADMIN_PASSWORD</span>.
            </p>
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
              {users.map((u) => (
                <div key={u.id} className="p-3 rounded-xl bg-brand-grey-900 border border-brand-grey-800">
                  <p className="text-sm font-medium text-white break-all">{u.email || "(no email)"}</p>
                  <p className="text-[11px] text-brand-grey-400 mt-0.5">
                    Added: {u.created_at ? new Date(u.created_at).toLocaleString() : "—"}
                    {u.last_sign_in_at ? ` • Last sign-in: ${new Date(u.last_sign_in_at).toLocaleString()}` : ""}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
