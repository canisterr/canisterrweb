import { createClient } from "@/lib/supabase/client";
import { getUsersByIds } from "@/lib/users";
import type { Content, ShareWithDetails } from "@/types";

export async function getShareActivity(userId: string) {
  const supabase = createClient();
  const { data: rows, error } = await supabase.from("shares").select("*")
    .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`).order("created_at", { ascending: false });
  if (error) throw error;
  const shares = rows || [];
  if (!shares.length) return { sent: [] as ShareWithDetails[], received: [] as ShareWithDetails[] };
  const movieIds = shares.filter((share) => share.content_type === "movie").map((share) => share.content_id);
  const showIds = shares.filter((share) => share.content_type === "tv").map((share) => share.content_id);
  const [moviesResult, showsResult] = await Promise.all([
    movieIds.length ? supabase.from("movies").select("*").in("id", movieIds) : null,
    showIds.length ? supabase.from("tv_shows").select("*").in("id", showIds) : null,
  ]);
  if (moviesResult?.error) throw moviesResult.error;
  if (showsResult?.error) throw showsResult.error;
  const contentByKey = new Map<string, Content>();
  for (const row of moviesResult?.data || []) contentByKey.set(`movie:${row.id}`, { ...row, type: "movie", created_at: row.updated_at } as Content);
  for (const row of showsResult?.data || []) contentByKey.set(`tv:${row.id}`, { ...row, type: "tv", created_at: row.updated_at } as Content);
  const users = await getUsersByIds(Array.from(new Set(shares.flatMap((share) => [share.sender_id, share.receiver_id]))));
  const enriched = shares.map((share) => {
    const content = contentByKey.get(`${share.content_type}:${share.content_id}`) || null;
    return { ...share, movie: share.content_type === "movie" ? content : null, content, sender: users[share.sender_id], receiver: users[share.receiver_id] } as ShareWithDetails;
  });
  return { sent: enriched.filter((share) => share.sender_id === userId), received: enriched.filter((share) => share.receiver_id === userId) };
}

export async function getShareById(shareId: string): Promise<ShareWithDetails | null> {
  const supabase = createClient();
  const { data: share, error } = await supabase.from("shares").select("*").eq("id", shareId).maybeSingle();
  if (error) throw error;
  if (!share) return null;
  const table = share.content_type === "tv" ? "tv_shows" : "movies";
  const { data: contentRow } = await supabase.from(table).select("*").eq("id", share.content_id).maybeSingle();
  const users = await getUsersByIds([share.sender_id, share.receiver_id]);
  const content = contentRow ? { ...contentRow, type: share.content_type, created_at: contentRow.updated_at } as Content : null;
  return { ...share, movie: share.content_type === "movie" ? content : null, content, sender: users[share.sender_id], receiver: users[share.receiver_id] } as ShareWithDetails;
}
