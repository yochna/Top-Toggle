import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PORTAL_HOME, type Permission, type Portal } from "./permissions";

export type ProStatus = "draft" | "pending" | "approved" | "rejected" | "suspended" | "deactivated";

export type AppContext = {
  userId: string;
  email: string | null;
  phone: string | null;
  profile: { id: string; full_name: string | null; email: string | null; phone: string | null; phone_verified?: boolean } | null;
  isStaff: boolean;
  permissions: Permission[];
  pro: { id: string; status: ProStatus; availability: "available" | "off_duty"; full_name: string } | null;
  addresses: number;
  can: (p: Permission) => boolean;
};

/** Signed-in user's identity, staff permissions and Pro record. Cached per request. */
export const getContext = cache(async (): Promise<AppContext | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase.rpc("my_context");
  if (error) throw new Error(`Could not load your account: ${error.message}`);
  const c = (data ?? {}) as {
    profile?: AppContext["profile"];
    is_staff?: boolean;
    permissions?: Permission[];
    pro?: AppContext["pro"];
    addresses?: number;
  };
  const permissions = c.permissions ?? [];
  return {
    userId: user.id,
    email: user.email ?? null,
    phone: user.phone ? `+${user.phone.replace(/^\+/, "")}` : null,
    profile: c.profile ?? null,
    isStaff: Boolean(c.is_staff),
    permissions,
    pro: c.pro ?? null,
    addresses: Number(c.addresses ?? 0),
    can: (p) => permissions.includes(p),
  };
});

export function displayName(ctx: AppContext) {
  return ctx.pro?.full_name || ctx.profile?.full_name || ctx.email || ctx.phone || "Account";
}

/** Portals this user can open, most specific first. */
export function portalsFor(ctx: AppContext): Portal[] {
  const out: Portal[] = [];
  if (ctx.isStaff) out.push("admin");
  if (ctx.pro) out.push("pro");
  if (!ctx.isStaff) out.push("customer");
  return out;
}

export function homePathFor(ctx: AppContext): string {
  return PORTAL_HOME[portalsFor(ctx)[0] ?? "customer"];
}

export async function requireUser(): Promise<AppContext> {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  return ctx;
}

/** Staff console gate; optionally a specific permission. */
export async function requireStaff(permission?: Permission): Promise<AppContext> {
  const ctx = await requireUser();
  if (!ctx.isStaff) redirect("/not-staff");
  if (permission && !ctx.can(permission)) redirect("/admin?denied=" + encodeURIComponent(permission));
  return ctx;
}

/** Pro app gate. Users without a Pro record are sent to onboarding. */
export async function requirePro(opts: { approved?: boolean } = {}): Promise<AppContext & { pro: NonNullable<AppContext["pro"]> }> {
  const ctx = await requireUser();
  if (!ctx.pro) redirect("/pro/join");
  if (opts.approved && ctx.pro.status !== "approved") redirect("/pro");
  return ctx as AppContext & { pro: NonNullable<AppContext["pro"]> };
}

/** Customer app gate. Staff accounts use the console instead. */
export async function requireCustomer(): Promise<AppContext> {
  const ctx = await requireUser();
  if (ctx.isStaff) redirect("/admin");
  return ctx;
}
