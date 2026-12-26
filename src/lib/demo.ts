import { createHash, timingSafeEqual } from "node:crypto";

/** The live customer database. Its address is public; it is named here so the open demo can never run on it. */
const LIVE_PROJECT = "aqomiutmxlqeemmjtrns";

export const DEMO_ROLES = {
  customer: { label: "Customer", hint: "Book, pay and follow a repair", home: "/app/book" },
  pro: { label: "Pro", hint: "An approved electrician", home: "/pro" },
  society: { label: "Society admin", hint: "Check and approve Pros", home: "/society" },
  admin: { label: "Admin", hint: "Approve requests, see everything", home: "/admin" },
} as const;
export type DemoRole = keyof typeof DEMO_ROLES;

type Env = Record<string, string | undefined>;
export const DEMO_COOKIE = "tt_demo";

/**
 * A test site with its own database: anyone who opens the sign-in page sees the
 * demo buttons. Every lock must be open: it is switched on by hand, this isn't
 * the live website, and the database isn't the live one.
 */
export function demoOpen(env: Env = process.env): boolean {
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  return env.DEMO_LOGIN === "on" && env.VERCEL_ENV !== "production" && url !== "" && !url.includes(LIVE_PROJECT) && Boolean(env.SUPABASE_SERVICE_ROLE_KEY);
}

/**
 * The live website: only a browser that opened the owner's private link can use
 * the demo, because the demo admin can see real people. This is the fingerprint
 * of a random 128-bit code; the code can't be worked out from it. To end the
 * demo, empty it here, or set DEMO_LOGIN=off in Vercel and redeploy.
 */
const LINK_FINGERPRINT = "8daa71e55d1b3072e08208b0ee4a2843da0ba913c31c3570e8ae50b54d716b5f";

const digest = (v: string) => createHash("sha256").update(`tt-demo:${v}`).digest();
/** The browser keeps the code itself, never the fingerprint: that one is public. */
export function demoCodeOk(code: string | null | undefined, env: Env = process.env): boolean {
  if (!code || code.length < 16 || code.length > 200 || env.DEMO_LOGIN === "off" || !env.SUPABASE_SERVICE_ROLE_KEY) return false;
  const got = digest(code);
  const wanted = [LINK_FINGERPRINT && Buffer.from(LINK_FINGERPRINT, "hex"), (env.DEMO_CODE ?? "").length >= 16 && digest(env.DEMO_CODE!)];
  return wanted.some((w) => Boolean(w) && timingSafeEqual(got, w as Buffer));
}
export const demoAllowed = (cookie: string | undefined, env: Env = process.env) => demoOpen(env) || demoCodeOk(cookie, env);
