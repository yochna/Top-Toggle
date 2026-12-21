import "server-only";
import { getActiveMembership, getContext, type AppContext, type Membership } from "./context";
import type { Permission } from "./permissions";

export type Authorized = { ctx: AppContext; membership: Membership; societyId: string };

/**
 * Server-action guard: resolves the active society and checks a permission
 * without redirecting. RLS re-checks every write; this gives a clear error
 * early and stops actions from running against the wrong society.
 */
export async function authorize(...anyOf: Permission[]): Promise<{ ok: true; auth: Authorized } | { ok: false; error: string }> {
  const ctx = await getContext();
  if (!ctx) return { ok: false, error: "Your session has expired. Please sign in again." };
  const membership = getActiveMembership(ctx);
  if (!membership) return { ok: false, error: "Choose a society first." };
  if (anyOf.length && !anyOf.some((p) => membership.permissions.includes(p))) {
    return { ok: false, error: "You don't have permission to do that." };
  }
  return { ok: true, auth: { ctx, membership, societyId: membership.society_id } };
}
