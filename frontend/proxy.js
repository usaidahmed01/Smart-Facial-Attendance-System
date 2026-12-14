import { NextResponse } from "next/server";

const SESSION_COOKIE = "smartface_session";
const ROLE_COOKIE = "smartface_role";

function viewerRouteAllowed(pathname) {
  if (pathname === "/") return true;
  if (pathname === "/students") return true;
  if (pathname === "/account") return true;
  if (pathname === "/forbidden") return true;
  if (pathname.startsWith("/reports")) return true;
  if (pathname.startsWith("/analytics")) return true;

  return false;
}

export function proxy(request) {
  const { pathname, search } = request.nextUrl;
  const session = request.cookies.get(SESSION_COOKIE)?.value;
  const role = request.cookies.get(ROLE_COOKIE)?.value;

  if (pathname === "/login") {
    if (session) {
      return NextResponse.redirect(
        new URL("/", request.url),
      );
    }

    return NextResponse.next();
  }

  if (!session) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  if (role === "viewer" && !viewerRouteAllowed(pathname)) {
    return NextResponse.redirect(
      new URL("/forbidden", request.url),
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api/|_next/static|_next/image|favicon.ico|icon.svg|robots.txt|sitemap.xml).*)",
  ],
};
