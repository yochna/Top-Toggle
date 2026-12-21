import "server-only";
import { getContext, type AppContext } from "./context";
import type { Permission } from "./permissions";

/**
 * Server-action guard. Gives a clear error early; the database re-checks
 * every write in its RPCs and RLS, so this is never the only check.
 */
export async function authorize(
  opts: { anyOf?: Permission[]; staff?: boolean; pro?: boolean } = {},
): Promise<{ ok: true; ctx: AppContext } | { ok: false; error: string }> {
  const ctx = await getContext();
  if (!ctx) return { ok: false, error: "Your session has expired. Please sign in again." };
  if (opts.staff && !ctx.isStaff) return { ok: false, error: "You don't have permission to do that." };
  if (opts.pro && !ctx.pro) return { ok: false, error: "Set up your Pro profile first." };
  if (opts.anyOf?.length && !opts.anyOf.some((p) => ctx.can(p))) return { ok: false, error: "You don't have permission to do that." };
  return { ok: true, ctx };
}
