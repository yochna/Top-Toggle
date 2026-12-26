import { NextResponse, type NextRequest } from "next/server";
import { DEMO_COOKIE, demoAllowed, demoCodeOk } from "@/lib/demo";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/**
 * The owner's private demo link. The right code is remembered in this browser
 * and the four buttons open. Opening it again signs out, so the next demo
 * person can be picked.
 */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const to = NextResponse.redirect(new URL("/demo/open", request.nextUrl));
  to.headers.set("Cache-Control", "no-store");
  to.headers.set("Referrer-Policy", "no-referrer");
  if (code && !(await rateLimit(`demo-code:${await clientIp()}`, 20, 10 * 60_000))) return to;
  const right = demoCodeOk(code);
  if (!right && !demoAllowed(request.cookies.get(DEMO_COOKIE)?.value)) return to;
  await (await createClient()).auth.signOut({ scope: "local" });
  if (right) to.cookies.set(DEMO_COOKIE, code!, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/", maxAge: 30 * 86400 });
  return to;
}
