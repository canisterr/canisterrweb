import { NextResponse } from "next/server";
import { getAdminIdentity } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isTmdbPosterUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "image.tmdb.org" && url.pathname.startsWith("/t/p/");
  } catch {
    return false;
  }
}

function isLoginArtworkUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ((url.hostname === "image.tmdb.org" && url.pathname.startsWith("/t/p/")) || url.hostname === "static.tvmaze.com");
  } catch { return false; }
}

function invalidPosterRequest(message: string) {
  console.warn(`[admin/login-poster] ${message}`);
  return NextResponse.json({ error: message }, { status: 400 });
}

export async function GET(request: Request) {
  if (!await getAdminIdentity(request)) return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  try {
    const { data, error } = await createAdminClient().from("site_settings").select("value").eq("key", "login_page_poster").maybeSingle();
    if (error) throw error;
    const poster = data?.value || null;
    return NextResponse.json({ poster }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not load the login poster." }, { status: 503 });
  }
}

export async function PUT(request: Request) {
  if (!await getAdminIdentity(request)) return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  let body: { desktop_posters?: unknown; rotate_desktop?: unknown; mobile_posters?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
  const desktop_posters = Array.isArray(body.desktop_posters) ? body.desktop_posters.map((raw) => {
    if (!raw || typeof raw !== "object") return null;
    const item = raw as Record<string, unknown>;
    const desktopTitle = typeof item.title === "string" ? item.title.trim().slice(0, 120) : "";
    const desktopUrl = typeof item.poster_url === "string" ? item.poster_url.trim() : "";
    return desktopTitle && desktopUrl.length <= 2048 && isTmdbPosterUrl(desktopUrl) ? { title: desktopTitle, poster_url: desktopUrl } : null;
  }) : null;
  const mobile_posters = Array.isArray(body.mobile_posters) ? body.mobile_posters.map((raw) => {
    if (!raw || typeof raw !== "object") return null;
    const item = raw as Record<string, unknown>;
    const mobileTitle = typeof item.title === "string" ? item.title.trim().slice(0, 120) : "";
    const mobileUrl = typeof item.poster_url === "string" ? item.poster_url.trim() : "";
    return mobileTitle && mobileUrl.length <= 2048 && isLoginArtworkUrl(mobileUrl) ? { title: mobileTitle, poster_url: mobileUrl } : null;
  }) : null;
  if (!desktop_posters || desktop_posters.length < 1 || desktop_posters.length > 5) return invalidPosterRequest("Choose 1–5 desktop posters before saving.");
  if (desktop_posters.some((item) => !item)) return invalidPosterRequest("One desktop poster URL is invalid. Remove it and choose it again from search.");
  if (!mobile_posters || mobile_posters.length < 1 || mobile_posters.length > 5) return invalidPosterRequest("Choose 1–5 mobile posters before saving.");
  if (mobile_posters.some((item) => !item)) return invalidPosterRequest("One mobile poster URL is unsupported. Remove it and choose it again from search.");
  try {
    const poster = { title: desktop_posters[0]!.title, poster_url: desktop_posters[0]!.poster_url, desktop_posters, rotate_desktop: body.rotate_desktop === true, mobile_posters, updated_at: new Date().toISOString() };
    const { error } = await createAdminClient().from("site_settings").upsert({ key: "login_page_poster", value: poster, updated_at: poster.updated_at }, { onConflict: "key" });
    if (error) throw error;
    return NextResponse.json({ poster }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not save the login poster." }, { status: 503 });
  }
}
