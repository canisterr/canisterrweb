import type { TMDBMovie } from "@/types";
import { createClient } from "@/lib/supabase/client";

const MOVIE_CATALOG_LIMIT = 20;
const IMAGE_ROOT = "https://image.tmdb.org/t/p/w500";
const readInFlight = new Map<string, Promise<TMDBMovie[]>>();
let writeInFlight: Promise<void> | null = null;

function asMovie(row: Record<string, any>): TMDBMovie | null {
  const id = Number(row.id);
  if (!Number.isFinite(id) || !row.title) return null;
  const metadata = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
  const poster = typeof row.poster_url === "string" ? row.poster_url : null;
  return {
    id,
    title: row.title,
    original_title: metadata.original_title || undefined,
    poster_path: poster?.startsWith("https://image.tmdb.org/t/p/") ? poster.replace(/^https:\/\/image\.tmdb\.org\/t\/p\/[^/]+/, "") : poster,
    genres: Array.isArray(row.genres) ? row.genres : [],
    genre_ids: Array.isArray(row.genres) ? row.genres : [],
    director: row.director || null,
    release_date: row.release_date || "",
    overview: row.overview || "",
    runtime: Number(row.runtime || 0),
    vote_average: Number(metadata.vote_average ?? row.rating ?? 0),
    popularity: Number(metadata.popularity || 0),
    vote_count: Number(metadata.vote_count || 0),
    backdrop_path: metadata.backdrop_path || undefined,
    original_language: metadata.original_language || undefined,
  };
}

export async function getMovieCatalogById(movieId: number): Promise<TMDBMovie | null> {
  try {
    const { data, error } = await createClient().from("movies").select("*").eq("id", movieId).maybeSingle();
    if (error || !data) return null;
    return asMovie(data);
  } catch { return null; }
}

export async function searchMovieCatalog(queryText: string, limit = MOVIE_CATALOG_LIMIT): Promise<TMDBMovie[]> {
  if (!queryText.trim()) return [];
  const key = `${queryText.trim().toLowerCase()}:${limit}`;
  const existing = readInFlight.get(key);
  if (existing) return existing;
  const pending = (async () => {
    try {
      const response = await fetch(`/api/search-movies?q=${encodeURIComponent(queryText.trim())}&limit=${Math.min(50, Math.max(1, limit))}`);
      if (!response.ok) return [];
      const rows = await response.json() as TMDBMovie[];
      return Array.isArray(rows) ? rows.slice(0, limit) : [];
    } catch { return []; }
  })();
  readInFlight.set(key, pending);
  try { return await pending; } finally { readInFlight.delete(key); }
}

export async function upsertMovieCatalog(movies: TMDBMovie[]): Promise<void> {
  if (!movies.length) return;
  if (writeInFlight) return writeInFlight;
  const pending = (async () => {
    try {
      const { data: { session } } = await createClient().auth.getSession();
      if (!session?.access_token) return;
      await fetch("/api/search-movies", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ movies: movies.slice(0, 100) }),
      });
    } catch (error) { console.warn("Movie catalogue cache write failed:", error); }
  })();
  writeInFlight = pending;
  try { await pending; } finally { writeInFlight = null; }
}

export const TMDB_POSTER_ROOT = IMAGE_ROOT;
