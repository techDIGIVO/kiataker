import { NextResponse, type NextRequest } from "next/server";

const ADMIN_HOST = "admin.kiataker.ng";
const PUBLIC_HOSTS = /^(www\.)?kiataker\.ng$/;

/**
 * Hosts: kiataker.ng serves the landing page and admin.kiataker.ng serves the admin. The admin
 * host opens straight into the admin; the public host sends /admin to the admin host. Other hosts
 * (localhost, *.vercel.app previews) keep serving both, unchanged.
 */
export function middleware(req: NextRequest) {
  const host = (req.headers.get("host") ?? "").toLowerCase().split(":")[0] ?? "";
  const { pathname, search } = req.nextUrl;

  if (host.startsWith("admin.")) {
    if (pathname === "/") return NextResponse.rewrite(new URL("/admin", req.url));
    if (pathname === "/login") return NextResponse.rewrite(new URL("/admin/login", req.url));
    return NextResponse.next();
  }

  if (PUBLIC_HOSTS.test(host) && (pathname === "/admin" || pathname.startsWith("/admin/"))) {
    return NextResponse.redirect(`https://${ADMIN_HOST}${pathname}${search}`, 308);
  }
  return NextResponse.next();
}

export const config = {
  // Pages only: never static assets, images or Next internals.
  matcher: ["/((?!_next/|favicon|.*\\.[\\w]+$).*)"],
};
