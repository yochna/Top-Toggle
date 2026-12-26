/** The live customer database. Its address is public; it is named here so the demo can never open on it. */
const LIVE_PROJECT = "aqomiutmxlqeemmjtrns";

export const DEMO_ROLES = {
  customer: { label: "Customer", hint: "Book, pay and follow a repair", home: "/app/book" },
  pro: { label: "Pro", hint: "An approved electrician", home: "/pro" },
  society: { label: "Society admin", hint: "Check and approve Pros", home: "/society" },
  admin: { label: "Admin", hint: "Approve requests, see everything", home: "/admin" },
} as const;
export type DemoRole = keyof typeof DEMO_ROLES;

/**
 * One-tap sign-in for testing. Every lock must be open: it is switched on by
 * hand, this isn't the live website, and the database isn't the live one.
 */
export function demoOn(env: Record<string, string | undefined> = process.env): boolean {
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  return env.DEMO_LOGIN === "on" && env.VERCEL_ENV !== "production" && url !== "" && !url.includes(LIVE_PROJECT) && Boolean(env.SUPABASE_SERVICE_ROLE_KEY);
}
