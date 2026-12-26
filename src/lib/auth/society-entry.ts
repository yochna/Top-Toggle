/** Society Admin Login is the normal sign-in on its way to /society. This changes where people land and the words they see, never what an account may do. */
export const SOCIETY_HOME = "/society";
export const forSociety = (next: unknown): next is string => typeof next === "string" && /^\/society(?=[/?#]|$)/.test(next);
/** The personal link a society admin sends to a Pro they added. */
export const forInvite = (next: unknown): next is string => typeof next === "string" && /^\/pro\/join\?invite=[0-9a-f-]{36}$/.test(next);
/** Places people must still reach after signing up, instead of the usual home page. */
export const keepsNext = (next: unknown): next is string => forSociety(next) || forInvite(next);
/** Keeps that way when moving between the sign-in pages. */
export const authHref = (path: string, next: unknown) => (keepsNext(next) ? `${path}?next=${encodeURIComponent(next)}` : path);
