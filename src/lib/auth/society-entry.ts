/** Society Admin Login is the normal sign-in on its way to /society. This changes where people land and the words they see, never what an account may do. */
export const SOCIETY_HOME = "/society";
export const forSociety = (next: unknown): next is string => typeof next === "string" && /^\/society(?=[/?#]|$)/.test(next);
/** Keeps the way to /society when moving between the sign-in pages. */
export const authHref = (path: string, next: unknown) => (forSociety(next) ? `${path}?next=${encodeURIComponent(next)}` : path);
