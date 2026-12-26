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
 * The live website: only a browser that opened the owner's private link sees the
 * buttons, because the demo admin can see real people. Off until DEMO_CODE is
 * set, and off again as soon as it is removed or changed.
 */
const codeSet = (env: Env) => (env.DEMO_CODE ?? "").length >= 16 && Boolean(env.SUPABASE_SERVICE_ROLE_KEY);
const digest = (v: string) => createHash("sha256").update(`tt-demo:${v}`).digest();
export function demoCodeOk(code: string | null | undefined, env: Env = process.env): boolean {
  return codeSet(env) && Boolean(code) && timingSafeEqual(digest(code!), digest(env.DEMO_CODE!));
}
/** What the browser keeps. The code can't be read back from it. */
export const demoCookie = (env: Env = process.env) => digest(env.DEMO_CODE ?? "").toString("hex");
export function demoAllowed(cookie: string | undefined, env: Env = process.env): boolean {
  if (demoOpen(env)) return true;
  const want = demoCookie(env);
  return codeSet(env) && cookie?.length === want.length && timingSafeEqual(Buffer.from(cookie), Buffer.from(want));
}
