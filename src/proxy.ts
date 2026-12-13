import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export function proxy(request: NextRequest) {
  return updateSession(request);
}

// API routes validate their own bearer tokens. Public catalogue pages carry no
// server-side session data and can be served directly from ISR/CDN.
export const config = {
  matcher: [
    "/auth/:path*", "/dashboard/:path*", "/profile", "/profile/edit/:path*", "/profile/settings/:path*",
    "/notifications/:path*", "/logs/:path*", "/friends/:path*",
    "/share/:path*", "/scan/:path*", "/admin/:path*",
    "/lists/:path*", "/passport/:path*", "/taste/:path*", "/movie-matcher/:path*",
  ],
};
