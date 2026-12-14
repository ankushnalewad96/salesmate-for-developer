import { NextResponse, type NextRequest } from "next/server";

const PUBLIC = ["/login", "/signup", "/setup", "/home", "/pricing", "/api/billing/razorpay", "/api/cron", "/api/health", "/api/v1"];

/**
 * Fast gate: requests without a session cookie go to /login. The session itself
 * is verified against the database in server components and route handlers.
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (req.cookies.has("sa_session")) {
    // Lets layouts know the current path (used to keep Billing reachable when a plan lapses).
    const headers = new Headers(req.headers);
    headers.set("x-pathname", pathname);
    return NextResponse.next({ request: { headers } });
  }
  // Visitors who aren't signed in see the marketing page at the root.
  if (pathname === "/") return NextResponse.rewrite(new URL("/home", req.url));
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
