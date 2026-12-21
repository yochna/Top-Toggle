import "server-only";
import { displayName, portalsFor, type AppContext } from "./context";
import { PORTAL_HOME, PORTAL_LABEL, type Portal } from "./permissions";
import type { ShellUser } from "@/components/shell/user-menu";

export function shellUserFor(ctx: AppContext, current: Portal, profileHref?: string): ShellUser {
  return {
    name: displayName(ctx),
    email: ctx.email ?? ctx.phone,
    portals: portalsFor(ctx).map((p) => ({ href: PORTAL_HOME[p], label: PORTAL_LABEL[p], current: p === current })),
    profileHref,
  };
}
