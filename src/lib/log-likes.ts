import type { User } from "@/types";
import { createClient } from "@/lib/supabase/client";
import { getUsersByIds } from "@/lib/users";
import { shouldDeliverNotificationToUser } from "@/lib/settings";
import { createNotificationForUser } from "@/lib/notifications";

export async function likeLog(logId: string, userId: string): Promise<void> {
  const { error } = await createClient().from("log_likes").upsert({ log_id: logId, user_id: userId }, { onConflict: "log_id,user_id" });
  if (error) throw error;
}

export async function likeLogAndNotify(logId: string, logOwnerId: string, fromUser: User): Promise<void> {
  await likeLog(logId, fromUser.id);
  if (fromUser.id === logOwnerId) return;
  try {
    if (!(await shouldDeliverNotificationToUser(logOwnerId, "like"))) return;
    await createNotificationForUser(logOwnerId, "like", { logId }, fromUser);
  } catch (error) { console.warn("Failed to create log like notification:", error); }
}

export async function unlikeLog(logId: string, userId: string): Promise<void> {
  const { error } = await createClient().from("log_likes").delete().eq("log_id", logId).eq("user_id", userId);
  if (error) throw error;
}

export async function getLogLikes(logId: string, userId: string): Promise<{ count: number; liked: boolean }> {
  const supabase = createClient();
  const [{ count, error: countError }, { data, error }] = await Promise.all([
    supabase.from("log_likes").select("user_id", { count: "exact", head: true }).eq("log_id", logId),
    supabase.from("log_likes").select("user_id").eq("log_id", logId).eq("user_id", userId).maybeSingle(),
  ]);
  if (countError) throw countError;
  if (error) throw error;
  return { count: count || 0, liked: Boolean(data) };
}

export async function getLogLikers(logId: string): Promise<User[]> {
  const { data, error } = await createClient().from("log_likes").select("user_id").eq("log_id", logId);
  if (error) throw error;
  const userIds = (data || []).map((row) => row.user_id);
  const usersById = await getUsersByIds(userIds);
  return userIds.map((userId) => usersById[userId]).filter(Boolean);
}
