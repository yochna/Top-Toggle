import { NextResponse, type NextRequest } from "next/server";
import { DEMO_COOKIE, demoAllowed, demoCodeOk, demoCookie } from "@/lib/demo";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/**
 * The owner's private demo link. The right code is remembered in this browser;
 * opening it again signs out, so the next demo person can be picked. A wrong
 * code looks the same as no demo at all.
 */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const login = NextResponse.redirect(new URL("/login", request.nextUrl));
  login.headers.set("Cache-Control", "no-store");
  login.headers.set("Referrer-Policy", "no-referrer");
  if (code && !(await rateLimit(`demo-code:${await clientIp()}`, 20, 10 * 60_000))) return login;
  const right = demoCodeOk(code);
  if (!right && !demoAllowed(request.cookies.get(DEMO_COOKIE)?.value)) return login;
  await (await createClient()).auth.signOut({ scope: "local" });
  if (right) login.cookies.set(DEMO_COOKIE, demoCookie(), { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/", maxAge: 30 * 86400 });
  return login;
}
