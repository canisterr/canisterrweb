import "server-only";
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMovieDetails } from "@/lib/tmdb";
import { getShowDetails } from "@/lib/tvmaze";
import type { Content, MovieLog, UserTaste, UserTasteWithContent, MovieLogWithContent, User } from "@/types";

function fallbackContent(contentId: number, type: "movie" | "tv", date: string) {
  const common = { id: contentId, title: "Unknown", poster_url: null, genres: [], actors: [], language: null, release_date: null, overview: null, runtime: null, rating: null, created_at: date };
  return type === "tv" ? { ...common, status: null, type: "tv" } as Content : { ...common, platforms: [], director: null, type: "movie" } as Content;
}

function contentLookup() {
  const inFlight = new Map<string, Promise<Content | null>>();
  return (type: "movie" | "tv", id: number) => {
    const key = `${type}:${id}`;
    let request = inFlight.get(key);
    if (!request) {
      request = (type === "tv" ? getShowDetails(id) : getMovieDetails(id)).then((result) => result as Content | null);
      inFlight.set(key, request);
    }
    return request;
  };
}

async function getProfile(db: ReturnType<typeof createAdminClient>, userId: string): Promise<User> {
  const { data } = await db.from("users").select("id,username,name,avatar_url,created_at").eq("id", userId).maybeSingle();
  return data ? { id: data.id, username: data.username || userId, name: data.name || data.username || "User", avatar_url: data.avatar_url || null, created_at: data.created_at } : { id: userId, username: userId, name: "User", avatar_url: null, created_at: new Date().toISOString() };
}

export async function getServerMovieLogs(userId: string): Promise<MovieLogWithContent[]> {
  const db = createAdminClient();
  const [{ data: rows, error }, user] = await Promise.all([
    db.from("movie_logs").select("*").eq("user_id", userId).eq("watch_later", false).order("watched_date", { ascending: false }).order("created_at", { ascending: false }).limit(300),
    getProfile(db, userId),
  ]);
  if (error) throw error;
  const getContent = contentLookup();
  return Promise.all(((rows || []) as MovieLog[]).map(async (log) => ({
    ...log,
    content: await getContent(log.content_type, log.content_id) || fallbackContent(log.content_id, log.content_type, log.created_at),
    user,
  })));
}

export async function getServerTasteProfile(userId: string): Promise<UserTasteWithContent[]> {
  const db = createAdminClient();
  const { data: rows, error } = await db.from("user_tastes").select("*").eq("user_id", userId).order("added_at", { ascending: false });
  if (error) throw error;
  const getContent = contentLookup();
  return Promise.all(((rows || []) as UserTaste[]).map(async (taste) => ({
    ...taste,
    content: await getContent(taste.content_type, taste.content_id) || fallbackContent(taste.content_id, taste.content_type, taste.added_at),
  })));
}

export const getCachedServerMovieLogs = unstable_cache(getServerMovieLogs, ["movie-dna-logs-v2"], { revalidate: 120 });
export const getCachedServerTasteProfile = unstable_cache(getServerTasteProfile, ["movie-dna-tastes-v2"], { revalidate: 120 });
