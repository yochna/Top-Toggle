import { NextResponse, type NextRequest } from "next/server";
import { forSociety } from "@/lib/auth/society-entry";
import { updateSession } from "@/lib/supabase/middleware";

const PUBLIC = ["/", "/terms", "/privacy"];
const PROTECTED = ["/app", "/admin", "/pro", "/society", "/receipts", "/go"];

/**
 * Authentication gate only. Authorisation (which portal,
 * which permission) is enforced server-side in each layout and by RLS.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  // Public pages are the same for everyone, so they don't wait for a sign-in check.
  if (PUBLIC.includes(pathname)) return NextResponse.next({ request });
  const entry = pathname === "/login" || pathname === "/signup";
  const { response, signedIn } = await updateSession(request, { strict: entry });

  if (!signedIn && PROTECTED.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }

  if (signedIn && entry) {
    const url = request.nextUrl.clone();
    // Somebody already signed in who uses Society Admin Login still wants the society page.
    url.pathname = forSociety(request.nextUrl.searchParams.get("next")) ? "/society" : "/go";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ["/((?!api/webhooks/|_next/static|_next/image|favicon.ico|icons/|manifest.webmanifest|sw.js|offline|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};
