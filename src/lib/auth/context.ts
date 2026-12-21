import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PORTAL_HOME, portalsFor, type Permission, type Portal } from "./permissions";

export const ACTIVE_SOCIETY_COOKIE = "tt_society";

export type Membership = {
  member_id: string;
  society_id: string;
  society_name: string;
  society_code: string;
  society_status: "onboarding" | "active" | "suspended" | "deactivated";
  roles: string[];
  permissions: Permission[];
};

export type AppContext = {
  userId: string;
  email: string | null;
  phone: string | null;
  isPlatformAdmin: boolean;
  profile: { id: string; full_name: string | null; email: string | null; phone: string | null } | null;
  memberships: Membership[];
};

/** Signed-in user's memberships, roles and permissions. Cached per request. */
export const getContext = cache(async (): Promise<AppContext | null> => {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data, error } = await supabase.rpc("my_context");
  if (error) throw new Error(`Could not load your account: ${error.message}`);
  const ctx = (data ?? {}) as {
    is_platform_admin?: boolean;
    profile?: AppContext["profile"];
    memberships?: Membership[];
  };
  return {
    userId: user.id,
    email: user.email ?? null,
    phone: user.phone ? `+${user.phone.replace(/^\+/, "")}` : null,
    isPlatformAdmin: Boolean(ctx.is_platform_admin),
    profile: ctx.profile ?? null,
    memberships: ctx.memberships ?? [],
  };
});

export function getActiveMembership(ctx: AppContext): Membership | null {
  if (ctx.memberships.length === 0) return null;
  const chosen = cookies().get(ACTIVE_SOCIETY_COOKIE)?.value;
  const match = ctx.memberships.find((m) => m.society_id === chosen);
  if (match) return match;
  return ctx.memberships.length === 1 ? ctx.memberships[0]! : null;
}

/** Where a signed-in user should land. */
export function homePathFor(ctx: AppContext): string {
  if (ctx.memberships.length === 0) return ctx.isPlatformAdmin ? "/platform" : "/no-access";
  const active = getActiveMembership(ctx);
  if (!active) return "/select-society";
  const portals = portalsFor(active.permissions);
  if (portals.length === 0) return ctx.isPlatformAdmin ? "/platform" : "/no-access";
  return PORTAL_HOME[portals[0]!];
}

export async function requireUser(): Promise<AppContext> {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  return ctx;
}

export async function requirePlatformAdmin(): Promise<AppContext> {
  const ctx = await requireUser();
  if (!ctx.isPlatformAdmin) redirect(homePathFor(ctx));
  return ctx;
}

export type PortalSession = {
  ctx: AppContext;
  membership: Membership;
  portals: Portal[];
  can: (p: Permission) => boolean;
};

/** Gate for a portal layout/page. Redirects if the user cannot use it. */
export async function requirePortal(portal: Portal): Promise<PortalSession> {
  const ctx = await requireUser();
  const membership = getActiveMembership(ctx);
  if (!membership) redirect(ctx.memberships.length ? "/select-society" : homePathFor(ctx));
  const portals = portalsFor(membership.permissions);
  if (!portals.includes(portal)) redirect(homePathFor(ctx));
  return {
    ctx,
    membership,
    portals,
    can: (p: Permission) => membership.permissions.includes(p),
  };
}

/** Use inside server actions/pages that need a specific permission. */
export async function requirePermission(portal: Portal, permission: Permission): Promise<PortalSession> {
  const session = await requirePortal(portal);
  if (!session.can(permission)) redirect(PORTAL_HOME[portal] + "?denied=" + encodeURIComponent(permission));
  return session;
}
