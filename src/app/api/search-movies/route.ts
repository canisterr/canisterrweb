import { type NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseUserId } from "@/lib/supabase/auth-server";
import { fetchTmdb } from "@/lib/tmdb-transport";
import { movieSearchMatchScore, normalizeMovieSearchText, toTmdbMovieSearchQuery } from "@/lib/movie-search-text";
import type { TMDBMovie } from "@/types";
import { readRequestJson, RequestBodyTooLarge } from "@/lib/request-json";

const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const RESULT_LIMIT = 20;
const CACHE_HEADERS = { "Cache-Control": "public, s-maxage=120, stale-while-revalidate=300" };

function normalize(value: string) {
  return normalizeMovieSearchText(value);
}

function fromRow(row: Record<string, any>): TMDBMovie {
  const metadata = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
  const poster = typeof row.poster_url === "string" ? row.poster_url : null;
  return {
    id: Number(row.id), title: row.title,
    original_title: metadata.original_title || undefined,
    poster_path: poster?.startsWith("https://image.tmdb.org/t/p/") ? poster.replace(/^https:\/\/image\.tmdb\.org\/t\/p\/[^/]+/, "") : poster,
    genres: row.genres || [], genre_ids: row.genres || [], director: row.director || null,
    release_date: row.release_date || "", overview: row.overview || "", runtime: row.runtime || 0,
    vote_average: metadata.vote_average ?? row.rating ?? 0, popularity: metadata.popularity || 0,
    vote_count: metadata.vote_count || 0, backdrop_path: metadata.backdrop_path || undefined,
    original_language: metadata.original_language || undefined,
  };
}

async function readCache(query: string): Promise<TMDBMovie[]> {
  const key = normalize(query).replace(/[%_]/g, "");
  if (!key) return [];
  const variants = [...new Set([
    key,
    key.replace(/\band\b/g, "&"),
    key.replace(/^(a|an|the)\s+/, ""),
  ])].filter(Boolean);
  const db = createAdminClient();
  const { data, error } = await db.from("movies").select("id,title,poster_url,genres,director,release_date,overview,runtime,rating,metadata,updated_at")
    .or(variants.map((variant) => `title_lower.ilike.${variant}%`).join(","))
    .gte("updated_at", new Date(Date.now() - STALE_AFTER_MS).toISOString())
    .limit(RESULT_LIMIT);
  if (error) throw error;
  const freshAfter = Date.now() - STALE_AFTER_MS;
  const byId = new Map<number, TMDBMovie>();
  for (const row of data || []) {
    if (new Date(row.updated_at).getTime() < freshAfter) continue;
    byId.set(Number(row.id), fromRow(row));
  }
  return [...byId.values()].slice(0, RESULT_LIMIT);
}

async function fetchFromTmdb(query: string, page: number) {
  try {
    const response = await fetchTmdb("search/movie", { query: toTmdbMovieSearchQuery(query), page });
    if (!response.ok) return [];
    const data = await response.json() as { results?: TMDBMovie[] };
    return data.results || [];
  } catch { return []; }
}

async function saveCache(movies: TMDBMovie[]) {
  if (!movies.length) return;
  const { error } = await createAdminClient().from("movies").upsert(movies.filter((movie) => movie.id && movie.title).map((movie) => ({
    id: movie.id, title: movie.title, poster_url: movie.poster_path ? `https://image.tmdb.org/t/p/w500${movie.poster_path}` : null,
    genres: movie.genre_ids || movie.genres || [], director: movie.director || null,
    release_date: movie.release_date || null, overview: movie.overview || null, runtime: movie.runtime || null,
    rating: movie.vote_average || null,
    metadata: { vote_average: movie.vote_average, vote_count: movie.vote_count, popularity: movie.popularity, backdrop_path: movie.backdrop_path, original_language: movie.original_language, original_title: movie.original_title },
    updated_at: new Date().toISOString(),
  })), { onConflict: "id" });
  if (error) console.warn("Supabase movie cache write failed:", error.message);
}

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q")?.trim() || "";
  const rawPage = request.nextUrl.searchParams.get("page") || "1";
  if (!/^\d{1,3}$/.test(rawPage) || Number(rawPage) < 1 || Number(rawPage) > 500) {
    return NextResponse.json({ error: "Page must be between 1 and 500." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  const page = Number(rawPage);
  if (query.length < 2 || query.length > 120) return NextResponse.json([]);
  try {
    const cached = await readCache(query);
    const titleQuery = normalize(query).replace(/\b(19\d{2}|20\d{2})\b/g, " ").replace(/\s+/g, " ").trim();
    const hasExactCachedTitle = cached.some((movie) => normalize(movie.title) === titleQuery);
    if (page === 1 && (cached.length >= 10 || hasExactCachedTitle)) {
      const rankedCached = cached.sort((a, b) => {
        const score = (movie: TMDBMovie) => Math.max(
          movieSearchMatchScore(movie.title, titleQuery),
          movieSearchMatchScore(movie.original_title || "", titleQuery)
        );
        return score(b) - score(a);
      });
      return NextResponse.json(rankedCached, { headers: CACHE_HEADERS });
    }
    const fresh = await fetchFromTmdb(query, page);
    void saveCache(fresh);
    const unique = new Map<number, TMDBMovie>();
    for (const movie of [...cached, ...fresh]) if (!unique.has(movie.id)) unique.set(movie.id, movie);
    const ranked = [...unique.values()].sort((a, b) => {
      const score = (movie: TMDBMovie) => Math.max(
        movieSearchMatchScore(movie.title, titleQuery),
        movieSearchMatchScore(movie.original_title || "", titleQuery)
      );
      return score(b) - score(a);
    });
    return NextResponse.json(ranked.slice(0, RESULT_LIMIT), { headers: CACHE_HEADERS });
  } catch (error) {
    console.error("Movie search failed:", error);
    const fresh = await fetchFromTmdb(query, page);
    void saveCache(fresh);
    return NextResponse.json(fresh.slice(0, RESULT_LIMIT), { headers: CACHE_HEADERS });
  }
}

export async function POST(request: Request) {
  if (!await getSupabaseUserId(request)) return NextResponse.json({ error: "Sign in to cache catalogue results." }, { status: 401 });
  let body: { movies?: TMDBMovie[] };
  try { body = await readRequestJson(request, 512 * 1024); } catch (error) {
    return NextResponse.json({ error: error instanceof RequestBodyTooLarge ? error.message : "Invalid request body." }, { status: error instanceof RequestBodyTooLarge ? 413 : 400, headers: { "Cache-Control": "private, no-store" } });
  }
  if (!Array.isArray(body.movies) || body.movies.length > 100) return NextResponse.json({ error: "Provide at most 100 movie results." }, { status: 400 });
  const movies = body.movies.filter((item) => item && Number.isSafeInteger(item.id) && item.id > 0 && typeof item.title === "string" && item.title.length <= 300);
  try {
    await saveCache(movies);
    return NextResponse.json({ ok: true, cached: movies.length });
  } catch (error) {
    console.error("Movie cache write failed:", error);
    return NextResponse.json({ error: "Could not update the movie catalogue cache." }, { status: 503 });
  }
}
