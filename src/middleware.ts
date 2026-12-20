import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

function hasCookie(req: NextRequest, name: string) {
  return Boolean(req.cookies.get(name)?.value);
}

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  if (pathname.startsWith("/admin")) {
    if (pathname === "/admin/login" || pathname === "/admin/reset-password") return NextResponse.next();
    if (!hasCookie(req, "tt_admin_session")) {
      const url = req.nextUrl.clone();
      url.pathname = "/admin/login";
      url.searchParams.set("next", pathname + search);
      return NextResponse.redirect(url);
    }
  }

  if (pathname.startsWith("/pro")) {
    if (pathname === "/pro/login") return NextResponse.next();
    if (!hasCookie(req, "tt_pro_session")) {
      const url = req.nextUrl.clone();
      url.pathname = "/pro/login";
      url.searchParams.set("next", pathname + search);
      return NextResponse.redirect(url);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*", "/pro/:path*"],
};
