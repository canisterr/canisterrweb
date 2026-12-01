import { createClient } from "@/lib/supabase/client";
import type { User } from "@/types";
import { getUsersByIds } from "@/lib/users";

export type LogEngagementSnapshot = {
  likesCount: number;
  liked: boolean;
  likerPreview: User[];
  commentsCount: number;
  savesCount: number;
  saved: boolean;
};

const EMPTY_SNAPSHOT: LogEngagementSnapshot = {
  likesCount: 0,
  liked: false,
  likerPreview: [],
  commentsCount: 0,
  savesCount: 0,
  saved: false,
};

const LIKER_PREVIEW_SIZE = 3;

/**
 * Batches like/comment/save lookups for a set of logs into one round of parallel
 * reads plus a single de-duplicated user-resolution call, instead of each card
 * fetching its own engagement independently.
 */
export async function getLogEngagementBatch(
  logIds: string[],
  currentUserId?: string | null,
  options: { includeSaves?: boolean } = {}
): Promise<Record<string, LogEngagementSnapshot>> {
  const uniqueLogIds = Array.from(new Set(logIds.filter(Boolean)));
  if (uniqueLogIds.length === 0) return {};
  if (!currentUserId || currentUserId === "__guest__") {
    return Object.fromEntries(uniqueLogIds.map((logId) => [logId, getEmptyLogEngagement()]));
  }

  const supabase = createClient();
  const [likesResult, commentsResult, savesResult] = await Promise.all([
    supabase.from("log_likes").select("log_id,user_id").in("log_id", uniqueLogIds),
    supabase.from("log_comments").select("log_id,id").in("log_id", uniqueLogIds),
    options.includeSaves === false ? Promise.resolve({ data: [], error: null }) : supabase.from("log_saves").select("log_id,user_id").in("log_id", uniqueLogIds),
  ]);
  if (likesResult.error) throw likesResult.error;
  if (commentsResult.error) throw commentsResult.error;
  if (savesResult.error) throw savesResult.error;
  const likesByLog = new Map<string, string[]>();
  const commentsByLog = new Map<string, number>();
  const savesByLog = new Map<string, string[]>();
  (likesResult.data || []).forEach((row) => likesByLog.set(row.log_id, [...(likesByLog.get(row.log_id) || []), row.user_id]));
  (commentsResult.data || []).forEach((row) => commentsByLog.set(row.log_id, (commentsByLog.get(row.log_id) || 0) + 1));
  (savesResult.data || []).forEach((row) => savesByLog.set(row.log_id, [...(savesByLog.get(row.log_id) || []), row.user_id]));
  const reads = uniqueLogIds.map((logId) => {
    const likeUserIds = likesByLog.get(logId) || [];
    const saveUserIds = savesByLog.get(logId) || [];
    return { logId, likeUserIds, commentsCount: commentsByLog.get(logId) || 0, savesCount: saveUserIds.length, saved: Boolean(currentUserId && saveUserIds.includes(currentUserId)) };
  });

  const likerIdsToResolve = new Set<string>();
  reads.forEach((entry) => {
    entry.likeUserIds.slice(0, LIKER_PREVIEW_SIZE).forEach((id) => likerIdsToResolve.add(id));
  });

  const usersById = await getUsersByIds(Array.from(likerIdsToResolve));

  const result: Record<string, LogEngagementSnapshot> = {};
  reads.forEach((entry) => {
    result[entry.logId] = {
      likesCount: entry.likeUserIds.length,
      liked: currentUserId ? entry.likeUserIds.includes(currentUserId) : false,
      likerPreview: entry.likeUserIds
        .slice(0, LIKER_PREVIEW_SIZE)
        .map((id) => usersById[id])
        .filter((user): user is User => Boolean(user)),
      commentsCount: entry.commentsCount,
      savesCount: entry.savesCount,
      saved: entry.saved,
    };
  });

  return result;
}

export function getEmptyLogEngagement(): LogEngagementSnapshot {
  return { ...EMPTY_SNAPSHOT, likerPreview: [] };
}
