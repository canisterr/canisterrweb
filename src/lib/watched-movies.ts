import { createClient } from "@/lib/supabase/client";
import type { WatchedMovie } from "@/types";

export type { WatchedMovie } from "@/types";

type WatchedSource = "log" | "list";

export async function upsertWatchedMovie(
  userId: string,
  contentId: number,
  contentType: "movie" | "tv",
  source: WatchedSource
): Promise<WatchedMovie> {
  const supabase = createClient();
  const { data: existing, error: readError } = await supabase
    .from("watched_movies")
    .select("*")
    .eq("user_id", userId)
    .eq("content_id", contentId)
    .eq("content_type", contentType)
    .maybeSingle();
  if (readError) throw readError;

  const now = new Date().toISOString();
  const row = {
    user_id: userId,
    content_id: contentId,
    content_type: contentType,
    logged: Boolean(existing?.logged) || source === "log",
    list_marked: Boolean(existing?.list_marked) || source === "list",
    created_at: existing?.created_at || now,
    updated_at: now,
  };
  const { data, error } = await supabase
    .from("watched_movies")
    .upsert(row, { onConflict: "user_id,content_type,content_id" })
    .select("*")
    .single();
  if (error) throw error;
  return data as WatchedMovie;
}

export async function removeWatchedMovieSource(
  userId: string,
  contentId: number,
  contentType: "movie" | "tv",
  source: WatchedSource
): Promise<void> {
  const supabase = createClient();
  const { data: current, error: readError } = await supabase
    .from("watched_movies")
    .select("logged,list_marked")
    .eq("user_id", userId)
    .eq("content_id", contentId)
    .eq("content_type", contentType)
    .maybeSingle();
  if (readError) throw readError;
  if (!current) return;

  const logged = source === "log" ? false : current.logged;
  const listMarked = source === "list" ? false : current.list_marked;
  const query = supabase.from("watched_movies").delete()
    .eq("user_id", userId).eq("content_id", contentId).eq("content_type", contentType);
  if (!logged && !listMarked) {
    const { error } = await query;
    if (error) throw error;
    return;
  }
  const { error } = await supabase.from("watched_movies").update({
    logged,
    list_marked: listMarked,
    updated_at: new Date().toISOString(),
  }).eq("user_id", userId).eq("content_id", contentId).eq("content_type", contentType);
  if (error) throw error;
}

/** Fresh Supabase projects start empty; legacy watch rows are not seeded. */
export async function seedWatchedMoviesFromLogs(_userId: string): Promise<void> {}

export async function getUserWatchedMovies(userId: string): Promise<WatchedMovie[]> {
  const supabase = createClient();
  const { data, error } = await supabase.from("watched_movies").select("*")
    .eq("user_id", userId).order("updated_at", { ascending: false });
  if (error) throw error;
  return (data || []) as WatchedMovie[];
}

export async function hasUserWatchedContent(
  userId: string,
  contentId: number,
  contentType: "movie" | "tv"
): Promise<WatchedMovie | null> {
  const supabase = createClient();
  const { data, error } = await supabase.from("watched_movies").select("*")
    .eq("user_id", userId).eq("content_id", contentId).eq("content_type", contentType).maybeSingle();
  if (error) throw error;
  return data as WatchedMovie | null;
}
