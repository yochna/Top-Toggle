import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/validation/common";

/**
 * Completes email sign-in links. Supports both the default PKCE `code` flow and
 * `token_hash` links (if the Supabase email templates are customised).
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"));
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const supabase = createClient();

  // Admin-generated links (invites) carry tokens in the URL fragment, which
  // the server never sees. Browsers keep the fragment across a redirect, so
  // hand over to the client-side completion page.
  if (!code && !(tokenHash && type)) {
    return NextResponse.redirect(new URL(`/auth/complete?next=${encodeURIComponent(next)}`, url.origin));
  }

  let ok = false;
  if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  } else if (tokenHash && type) {
    ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type })).error;
  }

  if (!ok) {
    return NextResponse.redirect(new URL("/login?error=link", url.origin));
  }
  // Roster linking runs in a DB trigger on verification; claim once more in
  // case the roster row was added between sign-up and confirmation.
  await supabase.rpc("claim_my_memberships");
  return NextResponse.redirect(new URL(next, url.origin));
}
