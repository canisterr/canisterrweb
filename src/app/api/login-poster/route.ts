import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchTheDrama2026Poster, getHomepagePosters } from "@/lib/posters";

export const runtime = "nodejs";
export const dynamic = "force-static";
export const revalidate = 300;
const PUBLIC_CACHE = "public, s-maxage=300, stale-while-revalidate=1800";

const DEFAULT_POSTER = {
  title: "Dune: Part Three",
  poster_url: "https://image.tmdb.org/t/p/w1280/gknAq4pAuToh1Aq5CJfVkGQkExT.jpg",
};

export async function GET() {
  try {
    const { data: row } = await createAdminClient().from("site_settings").select("value").eq("key", "login_page_poster").maybeSingle();
    const value = row?.value as { title?: unknown; poster_url?: unknown; desktop_posters?: unknown; rotate_desktop?: unknown; mobile_posters?: unknown } | null;
    const legacyDesktop = { title: typeof value?.title === "string" ? value.title : DEFAULT_POSTER.title, poster_url: typeof value?.poster_url === "string" && value.poster_url.startsWith("https://") ? value.poster_url : DEFAULT_POSTER.poster_url };
    const storedDesktop = Array.isArray(value?.desktop_posters) ? value.desktop_posters as Array<{ title?: unknown; poster_url?: unknown }> : [];
    const desktop_posters = storedDesktop.length > 0
      ? storedDesktop.filter((poster) => typeof poster.title === "string" && typeof poster.poster_url === "string").slice(0, 5) as Array<{ title: string; poster_url: string }>
      : [legacyDesktop];
    const { title, poster_url } = desktop_posters[0] || legacyDesktop;
    const storedMobile = Array.isArray(value?.mobile_posters) ? value.mobile_posters as Array<{ title?: unknown; poster_url?: unknown }> : [];
    const validStoredMobile = storedMobile.flatMap((poster) => typeof poster.title === "string" && typeof poster.poster_url === "string" ? [{ title: poster.title, poster_url: poster.poster_url }] : []).slice(0, 5);
    let mobile_posters = validStoredMobile.length > 0
      ? validStoredMobile
      : await getDefaultMobilePosters(poster_url, title);
    const hasOldDrama = validStoredMobile.some((poster) => /^(the\s+)?drama(?:\s*\(?2012\)?)?$/i.test(poster.title.trim()));
    if (hasOldDrama) {
      const currentDrama = await fetchTheDrama2026Poster();
      if (currentDrama?.posterUrl) {
        mobile_posters = mobile_posters.map((poster) => /^(the\s+)?drama(?:\s*\(?2012\)?)?$/i.test(poster.title.trim())
          ? { title: "The Drama (2026)", poster_url: currentDrama.posterUrl! }
          : poster);
      }
    }
    return NextResponse.json({ title, poster_url, desktop_posters, rotate_desktop: value?.rotate_desktop === true, mobile_posters }, { headers: { "Cache-Control": PUBLIC_CACHE } });
  } catch {
    return NextResponse.json({ ...DEFAULT_POSTER, desktop_posters: [DEFAULT_POSTER], rotate_desktop: false, mobile_posters: await getDefaultMobilePosters(DEFAULT_POSTER.poster_url, DEFAULT_POSTER.title) }, { headers: { "Cache-Control": PUBLIC_CACHE } });
  }
}

async function getDefaultMobilePosters(desktopUrl: string, desktopTitle: string) {
  const artwork = await getHomepagePosters();
  const drama2026 = await fetchTheDrama2026Poster();
  const otherMovies = artwork.filter((poster) => poster.source === "tmdb" && poster.posterUrl && poster.posterUrl !== desktopUrl && poster.title !== "The Drama (2026)");
  const movies = [drama2026, ...otherMovies].filter((poster, index, all) => poster.posterUrl && all.findIndex((candidate) => candidate.posterUrl === poster.posterUrl) === index && poster.posterUrl !== desktopUrl);
  const tv = artwork.find((poster) => poster.source === "tvmaze" && poster.posterUrl);
  const picks = [movies[0], movies[1], tv, movies[2]].filter((poster): poster is NonNullable<typeof poster> => Boolean(poster?.posterUrl));
  return [...picks.map(({ title, posterUrl }) => ({ title, poster_url: posterUrl! })), { title: desktopTitle, poster_url: desktopUrl }];
}
