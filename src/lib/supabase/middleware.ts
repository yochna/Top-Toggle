import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";

/**
 * Refreshes the Supabase session cookie and says whether someone is signed in.
 * getClaims() checks the token's signature here when the project uses asymmetric
 * signing keys, and asks Supabase otherwise. `strict` always asks, which also
 * notices an account that was deleted.
 */
export async function updateSession(request: NextRequest, { strict = false } = {}) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return { response, signedIn: false };

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const signedIn = strict ? !!(await supabase.auth.getUser()).data.user : !!(await supabase.auth.getClaims()).data;
  // `response` is replaced when cookies are refreshed, so read it last.
  return { response, signedIn };
}
