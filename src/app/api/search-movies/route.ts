import { type NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseUserId } from "@/lib/supabase/auth-server";
import { fetchTmdb } from "@/lib/tmdb-transport";
import type { TMDBMovie } from "@/types";

const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const RESULT_LIMIT = 20;
const CACHE_HEADERS = { "Cache-Control": "public, s-maxage=120, stale-while-revalidate=300" };

function normalize(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

function fromRow(row: Record<string, any>): TMDBMovie {
  const metadata = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
  const poster = typeof row.poster_url === "string" ? row.poster_url : null;
  return {
    id: Number(row.id), title: row.title,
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
  const variants = [...new Set([key, key.replace(/^(a|an|the)\s+/, "")])].filter(Boolean);
  const db = createAdminClient();
  const result = await Promise.all(variants.map((variant) => db.from("movies").select("*").ilike("title_lower", `${variant}%`).limit(RESULT_LIMIT)));
  const rows = result.flatMap(({ data, error }) => {
    if (error) throw error;
    return data || [];
  });
  const freshAfter = Date.now() - STALE_AFTER_MS;
  const byId = new Map<number, TMDBMovie>();
  for (const row of rows) {
    if (new Date(row.updated_at).getTime() < freshAfter) continue;
    byId.set(Number(row.id), fromRow(row));
  }
  return [...byId.values()].slice(0, RESULT_LIMIT);
}

async function fetchFromTmdb(query: string, page: number) {
  try {
    const response = await fetchTmdb("search/movie", { query, page });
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
    metadata: { vote_average: movie.vote_average, vote_count: movie.vote_count, popularity: movie.popularity, backdrop_path: movie.backdrop_path, original_language: movie.original_language },
    updated_at: new Date().toISOString(),
  })), { onConflict: "id" });
  if (error) console.warn("Supabase movie cache write failed:", error.message);
}

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q")?.trim() || "";
  const page = Math.max(1, Number(request.nextUrl.searchParams.get("page") || 1));
  if (query.length < 2 || query.length > 120) return NextResponse.json([]);
  try {
    const cached = await readCache(query);
    if (cached.length >= 10 && page === 1) return NextResponse.json(cached, { headers: CACHE_HEADERS });
    const fresh = await fetchFromTmdb(query, page);
    void saveCache(fresh);
    const unique = new Map<number, TMDBMovie>();
    for (const movie of [...cached, ...fresh]) if (!unique.has(movie.id)) unique.set(movie.id, movie);
    return NextResponse.json([...unique.values()].slice(0, RESULT_LIMIT), { headers: CACHE_HEADERS });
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
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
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
