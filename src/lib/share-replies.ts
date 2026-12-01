import { createClient } from "@/lib/supabase/client";
import type { ShareReply, ShareReplyWithUser, ShareWithDetails, User } from "@/types";
import { shouldDeliverNotificationToUser } from "./settings";
import { sendPushNotification } from "./push-notifications";
import { createFallbackUser, normalizeUserRecord, getUsersByIds } from "./users";
import { createNotificationForUser } from "./notifications";

function normalizeUser(userId: string, userData: any): User {
  return normalizeUserRecord(userId, userData || {});
}

export async function getShareReplies(shareId: string, currentUserId?: string): Promise<ShareReplyWithUser[]> {
  const supabase = createClient();
  const { data, error } = await supabase.from("share_replies").select("*").eq("share_id", shareId).order("created_at", { ascending: true });
  if (error) throw error;
  const replies = (data || []) as ShareReply[];
  if (!replies.length) return [];
  const users = await getUsersByIds(replies.map((reply) => reply.sender_id));
  return replies.map((reply) => ({ ...reply, updated_at: reply.created_at, user: users[reply.sender_id] ? normalizeUser(reply.sender_id, users[reply.sender_id]) : createFallbackUser(reply.sender_id), is_current_user: Boolean(currentUserId && reply.sender_id === currentUserId) })) as ShareReplyWithUser[];
}

async function createShareReplyNotification(userId: string, fromUser: User, share: ShareWithDetails, replyId: string): Promise<void> {
  if (!(await shouldDeliverNotificationToUser(userId, "share_reply", fromUser.id))) return;
  const shareTitle = share.movie?.title || share.content?.title || (share.content as any)?.name || "shared title";
  await createNotificationForUser(userId, "share_reply", { ref_id: share.id, shareId: share.id, shareTitle, contentId: share.content_id, contentType: share.content_type, commentId: replyId }, fromUser, replyId);
  await sendPushNotification({ userId, title: `${fromUser.name} replied to your shared movie`, body: "Open Canisterr to see the reply.", url: `/share?share_id=${share.id}&panel=history`, type: "share_reply", notificationId: replyId });
}

export async function createShareReply(share: ShareWithDetails, user: User, content: string): Promise<ShareReply> {
  const trimmed = content.trim();
  if (!trimmed) throw new Error("Reply cannot be empty.");
  const now = new Date().toISOString();
  const otherUserId = share.sender_id === user.id ? share.receiver_id : share.sender_id;
  const supabase = createClient();
  const { data, error } = await supabase.from("share_replies").insert({ share_id: share.id, sender_id: user.id, content: trimmed }).select("*").single();
  if (error) throw error;
  const reply = { ...data, updated_at: data.created_at || now } as ShareReply;
  if (otherUserId && otherUserId !== user.id) await createShareReplyNotification(otherUserId, user, share, reply.id);
  return reply;
}
