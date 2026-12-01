import { createClient } from "@/lib/supabase/client";
import type { LogComment, LogCommentWithUser, User } from "@/types";
import { shouldDeliverNotificationToUser } from "./settings";
import { sendPushNotification } from "./push-notifications";
import { createFallbackUser, normalizeUserRecord, getUsersByIds } from "./users";
import { createNotificationForUser } from "./notifications";

function fallbackUser(userId: string): User {
  return createFallbackUser(userId);
}

function normalizeUser(userId: string, userData: any): User {
  return normalizeUserRecord(userId, userData || {});
}

async function getUsersById(userIds: string[]): Promise<Record<string, User>> {
  const users = await getUsersByIds(userIds);
  return Object.fromEntries(
    Object.entries(users).map(([id, value]) => [id, normalizeUser(id, value)])
  ) as Record<string, User>;
}

function scoreComment(comment: LogComment, replyCount: number): number {
  return replyCount * 4 + Math.min(comment.content.trim().length, 240) / 24;
}

function nestComments(
  comments: LogComment[],
  usersById: Record<string, User>,
  likesByComment: Record<string, Record<string, boolean>>,
  currentUserId?: string
): LogCommentWithUser[] {
  const nodes = new Map<string, LogCommentWithUser>();

  comments.forEach((comment) => {
    const commentLikes = likesByComment[comment.id] || {};
    nodes.set(comment.id, {
      ...comment,
      user: usersById[comment.user_id] || fallbackUser(comment.user_id),
      replies: [],
      insightScore: 0,
      likes_count: Object.keys(commentLikes).length,
      liked_by_current_user: Boolean(currentUserId && commentLikes[currentUserId]),
    });
  });

  const roots: LogCommentWithUser[] = [];

  nodes.forEach((node) => {
    if (node.parent_id && nodes.has(node.parent_id)) {
      nodes.get(node.parent_id)?.replies.push(node);
    } else {
      roots.push(node);
    }
  });

  const sortTree = (items: LogCommentWithUser[]) => {
    items.forEach((item) => {
      sortTree(item.replies);
      item.insightScore = scoreComment(item, item.replies.length);
    });

    items.sort((a, b) => {
      if (b.insightScore !== a.insightScore) return b.insightScore - a.insightScore;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  };

  sortTree(roots);
  return roots;
}

async function createLogCommentNotification(
  userId: string,
  type: "log_comment" | "log_comment_reply" | "log_comment_like",
  logId: string,
  fromUser: User,
  commentId: string
): Promise<void> {
  try {
    if (!(await shouldDeliverNotificationToUser(userId, type))) return;

    await createNotificationForUser(userId, type, { ref_id: logId, logId, commentId }, fromUser, `${logId}-${commentId}-${type}`);

    const titleByType: Record<typeof type, string> = {
      log_comment: `${fromUser.name} commented on your log`,
      log_comment_reply: `${fromUser.name} replied to your log comment`,
      log_comment_like: `${fromUser.name} liked your log comment`,
    };

    await sendPushNotification({
      userId,
      title: titleByType[type],
      body: "Open Canisterr to view it.",
      url: `/logs/${logId}${commentId ? `?comment=${commentId}` : ""}`,
      type,
      notificationId: `${logId}-${commentId}-${type}`,
    });
  } catch (error) {
    console.warn("Failed to create log comment notification:", error);
  }
}

export async function getLogComments(
  logId: string,
  currentUserId?: string
): Promise<LogCommentWithUser[]> {
  const supabase = createClient();
  const { data, error } = await supabase.from("log_comments").select("*").eq("log_id", logId).order("created_at", { ascending: true });
  if (error) throw error;
  const comments = (data || []) as LogComment[];
  if (!comments.length) return [];
  const commentIds = comments.map((comment) => comment.id);
  const [likesResult, usersById] = await Promise.all([
    supabase.from("log_comment_likes").select("comment_id,user_id").in("comment_id", commentIds),
    getUsersById(comments.map((comment) => comment.user_id)),
  ]);
  if (likesResult.error) throw likesResult.error;
  const likesRaw: Record<string, Record<string, boolean>> = {};
  for (const like of likesResult.data || []) (likesRaw[like.comment_id] ||= {})[like.user_id] = true;

  return nestComments(comments, usersById, likesRaw, currentUserId);
}

// Cheap count-only read, used when only the number is needed (e.g. feed cards).
export async function getLogCommentCount(logId: string): Promise<number> {
  const { count, error } = await createClient().from("log_comments").select("id", { count: "exact", head: true }).eq("log_id", logId);
  if (error) throw error;
  return count || 0;
}

export async function createLogComment(
  logId: string,
  logOwnerId: string,
  user: User,
  content: string,
  parentId: string | null = null,
  replyOwnerId?: string
): Promise<LogComment> {
  const commentId = crypto.randomUUID();

  const now = new Date().toISOString();
  const comment: LogComment = {
    id: commentId,
    log_id: logId,
    user_id: user.id,
    parent_id: parentId,
    content: content.trim(),
    created_at: now,
    updated_at: now,
  };

  const { error } = await createClient().from("log_comments").insert(comment);
  if (error) throw error;

  if (logOwnerId !== user.id) {
    await createLogCommentNotification(logOwnerId, "log_comment", logId, user, commentId);
  }

  if (replyOwnerId && replyOwnerId !== user.id && replyOwnerId !== logOwnerId) {
    await createLogCommentNotification(replyOwnerId, "log_comment_reply", logId, user, commentId);
  }

  return comment;
}

export async function deleteLogComment(logId: string, commentId: string): Promise<void> {
  const { error } = await createClient().rpc("delete_log_comment", {
    p_log_id: logId,
    p_comment_id: commentId,
  });
  if (error) throw error;
}

export async function likeLogComment(logId: string, commentId: string, userId: string): Promise<void> {
  const supabase = createClient();
  const { error: likeError } = await supabase.from("log_comment_likes").upsert({ comment_id: commentId, user_id: userId }, { onConflict: "comment_id,user_id" });
  if (likeError) throw likeError;

  try {
    const { data: comment, error } = await supabase.from("log_comments").select("*").eq("id", commentId).eq("log_id", logId).maybeSingle();
    if (error) throw error;
    if (!comment) return;
    if (comment.user_id === userId) return;
    const fromUser = await getUsersById([userId]).then((users) => users[userId] || fallbackUser(userId));
    await createLogCommentNotification(comment.user_id, "log_comment_like", logId, fromUser, commentId);
  } catch (error) {
    console.warn("Failed to create log comment like notification:", error);
  }
}

export async function unlikeLogComment(logId: string, commentId: string, userId: string): Promise<void> {
  const { error } = await createClient().from("log_comment_likes").delete().eq("comment_id", commentId).eq("user_id", userId);
  if (error) throw error;
}

export async function getLogCommentLikes(
  logId: string,
  commentId: string,
  userId: string
): Promise<{ count: number; liked: boolean; userIds: string[] }> {
  const { data, error } = await createClient().from("log_comment_likes").select("user_id").eq("comment_id", commentId);
  if (error) throw error;
  const userIds = (data || []).map((like) => like.user_id);
  return {
    count: userIds.length,
    liked: userIds.includes(userId),
    userIds,
  };
}

export async function getLogCommentLikers(logId: string, commentId: string): Promise<User[]> {
  const { data, error } = await createClient().from("log_comment_likes").select("user_id").eq("comment_id", commentId);
  if (error) throw error;
  const userIds = (data || []).map((like) => like.user_id);
  const usersById = await getUsersById(userIds);
  return userIds.map((userId) => usersById[userId] || fallbackUser(userId));
}
