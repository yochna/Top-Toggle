import "server-only";
import { PORTAL_HOME, PORTAL_LABEL, type Portal } from "./permissions";
import type { PortalSession } from "./context";
import type { ShellUser } from "@/components/shell/user-menu";

export function shellUserFor(session: PortalSession, current: Portal, profileHref?: string): ShellUser {
  const { ctx, membership, portals } = session;
  return {
    name: ctx.profile?.full_name || ctx.email || ctx.phone || "Account",
    email: ctx.email ?? ctx.phone,
    societies: ctx.memberships.map((m) => ({ id: m.society_id, name: m.society_name })),
    activeSocietyId: membership.society_id,
    portals: portals.map((p) => ({ href: PORTAL_HOME[p], label: PORTAL_LABEL[p], current: p === current })),
    isPlatformAdmin: ctx.isPlatformAdmin,
    profileHref,
  };
}

export function shellUserForContext(ctx: PortalSession["ctx"]): ShellUser {
  return {
    name: ctx.profile?.full_name || ctx.email || ctx.phone || "Account",
    email: ctx.email ?? ctx.phone,
    societies: ctx.memberships.map((m) => ({ id: m.society_id, name: m.society_name })),
    activeSocietyId: null,
    portals: ctx.memberships.length ? [{ href: "/go", label: "My society", current: false }, { href: "/platform", label: "Platform admin", current: true }] : [],
    isPlatformAdmin: false, // already in the platform console; avoid duplicate menu entry
  };
}
