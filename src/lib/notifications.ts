import { createClient } from "@/lib/supabase/client";
import { scheduleAcceptedFollowHonoursRecalculation, scheduleHonoursRecalculation } from "@/lib/honours-client";
import type { MovieLog, User } from "@/types";
import { shouldDeliverNotificationToUser } from "./settings";
import { sendPushNotification } from "./push-notifications";
import { getUserProfile } from "./users";

export type FollowRequestState = "pending" | "accepted";

export type NotificationType =
  | "follow_request"
  | "collaboration_request"
  | "like"
  | "share_reply"
  | "share_received"
  | "log_created"
  | "log_comment"
  | "log_comment_reply"
  | "log_comment_like"
  | "matcher_update"
  | "release_reminder"
  | "honour_unlocked"
  | "moderation_warning";

export type NotificationItem = {
  id: string;
  type: NotificationType;
  fromUser?: {
    id: string;
    username: string;
    name: string;
    avatar_url?: string | null;
  };
  createdAt: string;
  seen?: boolean;
  followRequestState?: FollowRequestState;
  followedBack?: boolean;
  ref_id?: string;
  listId?: string;
  listName?: string;
  logId?: string;
  commentId?: string;
  shareId?: string;
  shareTitle?: string;
  subjectUsername?: string;
  subjectName?: string;
  content?: string;
  contentId?: string | number;
  contentType?: string;
  title?: string;
  url?: string;
};

type NotificationActor = {
  id: string;
  username: string;
  name: string;
  avatar_url?: string | null;
};

function fallbackUser(userId: string): User {
  return {
    id: userId,
    username: userId,
    name: userId,
    avatar_url: null,
    created_at: new Date().toISOString(),
  };
}

function stripUndefinedFields<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedFields(item)) as T;
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, fieldValue]) => fieldValue !== undefined)
        .map(([key, fieldValue]) => [key, stripUndefinedFields(fieldValue)])
    ) as T;
  }

  return value;
}

function sanitizeNotificationKeyPart(value: string): string {
  return value.replace(/[.#$/[\]]/g, "-");
}

export function parseNotificationItems(raw: unknown): NotificationItem[] {
  const entries = Array.isArray(raw) ? raw.map((entry: any) => [entry.id, entry]) : raw && typeof raw === "object" ? Object.entries(raw as Record<string, any>) : [];
  return entries.map(([id, value]: any) => {
    const entry = value.data && typeof value.data === "object" ? value.data : value;
    return {
      ...entry,
      id: String(id),
      type: value.type as NotificationType,
      fromUser: entry.fromUser as NotificationItem["fromUser"],
      createdAt: value.created_at || entry.createdAt || entry.created_at || new Date().toISOString(),
      seen: value.read === undefined ? Boolean(entry.seen) : Boolean(value.read),
    } as NotificationItem;
  }).filter((entry) => entry.type !== "matcher_update");
}

export async function createNotificationForUser(userId: string, type: NotificationType, fields: Record<string, unknown>, _fromUser?: NotificationActor, id?: string) {
  const { error } = await createClient().rpc("create_notification", {
    p_user_id: userId,
    p_type: type,
    p_data: stripUndefinedFields(fields),
    p_id: id || null,
  });
  if (error) throw error;
}

const insertNotification = createNotificationForUser;

export function sortNotificationItems(items: NotificationItem[]): NotificationItem[] {
  return [...items].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function notificationHref(note: NotificationItem): string {
  if (note.type === "honour_unlocked" && note.url) return note.url;
  if (note.type === "release_reminder" && note.contentId) return `/movie/${note.contentId}`;
  if (note.type === "collaboration_request" && note.listId) return `/lists/${note.listId}`;
  if (note.type === "share_reply" && note.shareId) {
    return `/share?share_id=${note.shareId}&panel=history`;
  }
  if (note.type === "share_received" && note.shareId) {
    return `/share?share_id=${note.shareId}&panel=history`;
  }
  if (note.type === "log_created" && note.logId) {
    return `/logs/${note.logId}`;
  }
  if ((note.type === "log_comment" || note.type === "log_comment_reply" || note.type === "log_comment_like") && note.logId) {
    return note.commentId ? `/logs/${note.logId}?comment=${note.commentId}` : `/logs/${note.logId}`;
  }
  if (note.type === "like" && note.logId) return `/logs/${note.logId}`;
  if (note.fromUser?.username) return `/profile/${note.fromUser.username}`;
  return "/dashboard";
}

export function notificationText(note: NotificationItem): string {
  switch (note.type) {
    case "release_reminder":
      return `${note.title || "A tracked movie"} has reached its release date.`;
    case "follow_request":
      return "is now following you.";
    case "collaboration_request":
      return `sent you a collaboration request${note.listName ? ` for ${note.listName}` : ""}.`;
    case "like":
      return "liked your log.";
    case "share_reply":
      return note.shareTitle ? `replied to your share of ${note.shareTitle}.` : "replied to your share.";
    case "share_received":
      return note.shareTitle ? `shared ${note.shareTitle} with you.` : "shared a title with you.";
    case "log_created":
      return note.contentType === "tv" ? "logged a new show." : "logged a new movie.";
    case "honour_unlocked":
      return note.title?.replace(/^Honour unlocked:\s*/i, "")
        ? `unlocked ${note.title.replace(/^Honour unlocked:\s*/i, "")}.`
        : "unlocked a Canisterr Honour.";
    case "moderation_warning":
      return note.content || "A moderator issued an account warning. Please review Canisterr’s community guidelines.";
    case "log_comment":
      return "commented on your log.";
    case "log_comment_reply":
      return "replied to your log comment.";
    case "log_comment_like":
      return "liked your log comment.";
    default:
      return "sent you a notification.";
  }
}

export function formatNotificationDate(dateString: string, includeTime = false): string {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, includeTime ? {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  } : {
    month: "short",
    day: "numeric",
  }).format(date);
}

export async function removeNotification(userId: string, notificationId: string): Promise<void> {
  const { error } = await createClient().from("notifications").delete().eq("user_id", userId).eq("id", notificationId);
  if (error) throw error;
}

export async function clearAllNotifications(userId: string): Promise<void> {
  const { error } = await createClient().from("notifications").delete().eq("user_id", userId);
  if (error) throw error;
}

export async function clearSelectedNotifications(userId: string, notificationIds: string[]): Promise<void> {
  await Promise.all(notificationIds.map((notificationId) => removeNotification(userId, notificationId)));
}

export async function acceptFollowRequest(
  userId: string,
  note: NotificationItem,
  options?: { keepNotification?: boolean; actorUser?: NotificationActor }
): Promise<void> {
  const supabase = createClient();
  if (note.fromUser?.id) {
    const { data: follow, error } = await supabase.from("follows").select("id").eq("follower_id", note.fromUser.id).eq("following_id", userId).maybeSingle();
    if (error) throw error;
    if (follow) {
      const { error: acceptError } = await supabase.from("follows").update({ status: "accepted" }).eq("id", follow.id);
      if (acceptError) throw acceptError;
      scheduleAcceptedFollowHonoursRecalculation(note.fromUser.id);
    }
  }

  if (options?.keepNotification) {
    const { error } = await supabase.from("notifications").update({ read: true, data: { ...note, followRequestState: "accepted", seen: true } }).eq("user_id", userId).eq("id", note.id);
    if (error) throw error;
  } else {
    await removeNotification(userId, note.id);
  }

  if (!options?.actorUser || !note.fromUser || options.actorUser.id === note.fromUser.id) {
    return;
  }

  if (!(await shouldDeliverNotificationToUser(note.fromUser.id, "follow_request"))) {
    return;
  }

  const acceptedAt = new Date().toISOString();
  await insertNotification(note.fromUser.id, "follow_request", { followRequestState: "accepted", followedBack: true }, options.actorUser, note.id);
}

export async function declineFollowRequest(userId: string, note: NotificationItem): Promise<void> {
  const supabase = createClient();
  if (note.fromUser?.id) {
    const { error } = await supabase.from("follows").delete().eq("follower_id", note.fromUser.id).eq("following_id", userId);
    if (error) throw error;
  }
  await removeNotification(userId, note.id);
}

export async function sendFollowRequest(
  fromUser: {
    id: string;
    username: string;
    name: string;
    avatar_url?: string | null;
  },
  targetUser: {
    id: string;
    username: string;
    name: string;
    avatar_url?: string | null;
  }
): Promise<void> {
  if (!fromUser || !targetUser || fromUser.id === targetUser.id) return;

  const supabase = createClient();
  const { data: existing, error: lookupError } = await supabase.from("follows").select("id").eq("follower_id", fromUser.id).eq("following_id", targetUser.id).maybeSingle();
  if (lookupError) throw lookupError;
  if (existing) return;
  const followId = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const newFollow = {
    follower_id: fromUser.id,
    following_id: targetUser.id,
    status: "accepted" as const,
    created_at: createdAt,
    createdAt,
  };

  const { error: insertError } = await supabase.from("follows").insert(newFollow);
  if (insertError) throw insertError;
  scheduleHonoursRecalculation(fromUser.id);

  if (await shouldDeliverNotificationToUser(targetUser.id, "follow_request")) {
    await insertNotification(targetUser.id, "follow_request", { followRequestState: "accepted" }, fromUser, followId);

    await sendPushNotification({
      userId: targetUser.id,
      title: `${fromUser.name} is now following you`,
      body: "Open Canisterr to follow back or view their profile.",
      url: "/notifications",
      type: "follow_request",
      notificationId: followId,
    });
  }
}

export async function followBackUser(
  fromUser: {
    id: string;
    username: string;
    name: string;
    avatar_url?: string | null;
  },
  targetUser: {
    id: string;
    username: string;
    name: string;
    avatar_url?: string | null;
  }
): Promise<void> {
  if (!fromUser || !targetUser || fromUser.id === targetUser.id) return;

  const supabase = createClient();
  const [{ data: existing, error: ownError }, { data: reciprocal, error: reciprocalError }] = await Promise.all([
    supabase.from("follows").select("id,created_at").eq("follower_id", fromUser.id).eq("following_id", targetUser.id).maybeSingle(),
    supabase.from("follows").select("id").eq("follower_id", targetUser.id).eq("following_id", fromUser.id).eq("status", "accepted").maybeSingle(),
  ]);
  if (ownError) throw ownError;
  if (reciprocalError) throw reciprocalError;
  const targetAlreadyFollowsActor = Boolean(reciprocal);
  const followId = existing?.id || crypto.randomUUID();
  const createdAt = existing?.created_at || new Date().toISOString();
  const acceptedFollow = {
    follower_id: fromUser.id,
    following_id: targetUser.id,
    status: "accepted" as const,
    created_at: createdAt,
  };

  const { error: followError } = await supabase.from("follows").upsert(acceptedFollow, { onConflict: "follower_id,following_id" });
  if (followError) throw followError;
  if (reciprocal) await supabase.from("notifications").update({ data: { followedBack: true } }).eq("id", reciprocal.id).eq("user_id", targetUser.id);
  await createFollowAcceptedNotification(targetUser.id, followId, fromUser, createdAt, targetAlreadyFollowsActor);
}

export async function createFollowRequestNotification(
  userId: string,
  followId: string,
  fromUser: {
    id: string;
    username: string;
    name: string;
    avatar_url?: string | null;
  },
  createdAt: string
): Promise<void> {
  scheduleHonoursRecalculation(fromUser.id);
  if (!(await shouldDeliverNotificationToUser(userId, "follow_request"))) return;

  await insertNotification(userId, "follow_request", { followRequestState: "accepted" }, fromUser, followId);

  await sendPushNotification({
    userId,
    title: `${fromUser.name} is now following you`,
    body: "Open Canisterr to follow back or view their profile.",
    url: "/notifications",
    type: "follow_request",
    notificationId: followId,
  });
}

export async function createFollowAcceptedNotification(
  userId: string,
  followId: string,
  fromUser: {
    id: string;
    username: string;
    name: string;
    avatar_url?: string | null;
  },
  createdAt: string,
  followedBack = false
): Promise<void> {
  scheduleHonoursRecalculation(fromUser.id);
  if (!(await shouldDeliverNotificationToUser(userId, "follow_request"))) return;

  await insertNotification(userId, "follow_request", { followRequestState: "accepted", followedBack }, fromUser, followId);

  await sendPushNotification({
    userId,
    title: `${fromUser.name} is now following you`,
    body: "Open Canisterr to see who followed you back.",
    url: "/notifications",
    type: "follow_request",
    notificationId: followId,
  });
}

export async function createLogCreatedNotifications(log: MovieLog): Promise<void> {
  try {
    if (!log.id || !log.user_id || log.watch_later || !log.watched_date) return;

    const { data: follows, error } = await createClient().from("follows").select("follower_id").eq("following_id", log.user_id).eq("status", "accepted");
    if (error) throw error;
    const followerIds = Array.from(new Set((follows || []).map((follow) => follow.follower_id).filter((id) => id !== log.user_id)));

    if (followerIds.length === 0) return;

    const fromUser = await getUserProfile(log.user_id);
    const createdAt = log.created_at || new Date().toISOString();
    const logTitle = log.content_type === "tv" ? "show" : "movie";

    await Promise.all(
      followerIds.map(async (recipientId) => {
        try {
          if (!(await shouldDeliverNotificationToUser(recipientId, "log_created", log.user_id))) return;

          await insertNotification(recipientId, "log_created", { logId: log.id, contentId: log.content_id, contentType: log.content_type }, fromUser);

          await sendPushNotification({
            userId: recipientId,
            title: `${fromUser.name} logged a new ${logTitle}`,
            body: "Open Canisterr to view the log.",
            url: `/logs/${log.id}`,
            type: "log_created",
            notificationId: `${log.id}-${recipientId}`,
          });
        } catch (error) {
          console.warn("Failed to create log_created notification for recipient:", recipientId, error);
        }
      })
    );
  } catch (error) {
    console.warn("Failed to create log created notifications:", error);
  }
}

export async function createCollaborationRequestNotification(
  userId: string,
  listId: string,
  listName: string,
  fromUser: {
    id: string;
    username: string;
    name: string;
    avatar_url?: string | null;
  },
  createdAt: string
): Promise<void> {
  if (!(await shouldDeliverNotificationToUser(userId, "collaboration_request"))) return;

  const notificationId = sanitizeNotificationKeyPart(`${listId}-${fromUser.id}-${createdAt}`);

  await insertNotification(userId, "collaboration_request", { listId, listName }, fromUser, notificationId);

  await sendPushNotification({
    userId,
    title: `${fromUser.name} invited you to collaborate`,
    body: listName ? `Open Canisterr to join ${listName}.` : "Open Canisterr to view the invite.",
    url: `/lists/${listId}`,
    type: "collaboration_request",
    notificationId,
  });
}

export async function createShareReceivedNotification(
  userId: string,
  shareId: string,
  shareTitle: string,
  shareType: "movie" | "tv",
  fromUser: {
    id: string;
    username: string;
    name: string;
    avatar_url?: string | null;
  },
  createdAt: string,
  note?: string | null
): Promise<void> {
  if (!(await shouldDeliverNotificationToUser(userId, "share_received", fromUser.id))) return;

  await insertNotification(userId, "share_received", { shareId, shareTitle, contentType: shareType, content: note || undefined }, fromUser);

  await sendPushNotification({
    userId,
    title: `${fromUser.name} shared a ${shareType === "tv" ? "show" : "movie"} with you`,
    body: shareTitle ? `Open Canisterr to see ${shareTitle}.` : "Open Canisterr to see the recommendation.",
    url: `/share?share_id=${shareId}&panel=history`,
    type: "share_received",
    notificationId: shareId,
  });
}

export async function createMatcherUpdateNotification(
  userId: string,
  fromUser: {
    id: string;
    username: string;
    name: string;
    avatar_url?: string | null;
  },
  subjectUsername: string,
  subjectName: string,
  createdAt: string
): Promise<void> {
  if (!(await shouldDeliverNotificationToUser(userId, "matcher_update"))) return;

  const notificationId = sanitizeNotificationKeyPart(`${fromUser.id}-${subjectUsername}-${createdAt}`);
  await insertNotification(userId, "matcher_update", { subjectUsername, subjectName }, fromUser, notificationId);

  await sendPushNotification({
    userId,
    title: `${fromUser.name} checked your movie matcher`,
    body: "Open Canisterr to see the match report.",
    url: "/movie-matcher",
    type: "matcher_update",
    notificationId,
  });
}

export function createNotificationFallbackUser(userId: string): User {
  return fallbackUser(userId);
}
