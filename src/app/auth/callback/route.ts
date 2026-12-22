import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/validation/common";

/**
 * Completes email sign-in links with the PKCE `code` flow only. The code works
 * just in the browser that asked for it (it needs the verifier cookie), so a
 * link someone else made can't sign this browser in to their account. Links
 * that carry a ready-made session or token_hash are refused for that reason.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const ok = code ? !(await (await createClient()).auth.exchangeCodeForSession(code)).error : false;
  const res = NextResponse.redirect(new URL(ok ? safeNext(url.searchParams.get("next")) : "/login?error=link", url.origin));
  res.headers.set("Cache-Control", "no-store");
  return res;
}
