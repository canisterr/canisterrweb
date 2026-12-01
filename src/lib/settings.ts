import { createClient } from "@/lib/supabase/client";

export type ThemePreference = "system" | "light" | "dark";
export type TextSizePreference = "compact" | "comfortable" | "large";
export type VisibilityPreference = "public" | "followers" | "private";
export type FollowPreference = "everyone" | "followers" | "nobody";

export interface SettingsData {
  region: {
    countryCode: string;
  };
  privacy: {
    profileVisibility: VisibilityPreference;
    followRequests: FollowPreference;
    listVisibility: VisibilityPreference;
    logVisibility: VisibilityPreference;
    activityVisibility: VisibilityPreference;
  };
  notifications: {
    followRequests: boolean;
    likeNotifications: boolean;
    commentNotifications: boolean;
    shareNotifications: boolean;
    logNotifications: boolean;
    shareNotificationUserIds: string[];
    logNotificationUserIds: string[];
    collaborationInvites: boolean;
    matcherUpdates: boolean;
    emailNotifications: boolean;
    pushNotifications: boolean;
  };
  appearance: {
    theme: ThemePreference;
    textSize: TextSizePreference;
    reduceMotion: boolean;
  };
  social: {
    shareListsPublicly: boolean;
    showSharedMovies: boolean;
    allowCollaborations: boolean;
    blockedUsers: string[];
  };
  account: {
    status: "active" | "deactivated";
  };
}

export const DEFAULT_SETTINGS: SettingsData = {
  region: {
    countryCode: "",
  },
  privacy: {
    profileVisibility: "public",
    followRequests: "everyone",
    listVisibility: "public",
    logVisibility: "public",
    activityVisibility: "public",
  },
  notifications: {
    followRequests: true,
    likeNotifications: true,
    commentNotifications: true,
    shareNotifications: true,
    logNotifications: false,
    shareNotificationUserIds: [],
    logNotificationUserIds: [],
    collaborationInvites: true,
    matcherUpdates: true,
    emailNotifications: false,
    pushNotifications: false,
  },
  appearance: {
    theme: "system",
    textSize: "comfortable",
    reduceMotion: false,
  },
  social: {
    shareListsPublicly: true,
    showSharedMovies: true,
    allowCollaborations: true,
    blockedUsers: [],
  },
  account: {
    status: "active",
  },
};

export function mergeSettings(raw: any): SettingsData {
  const legacyLikesAndComments = raw?.notifications?.likesAndComments;
  const shareNotificationUserIds = Array.isArray(raw?.notifications?.shareNotificationUserIds)
    ? raw.notifications.shareNotificationUserIds.filter((value: unknown) => typeof value === "string")
    : DEFAULT_SETTINGS.notifications.shareNotificationUserIds;
  const logNotificationUserIds = Array.isArray(raw?.notifications?.logNotificationUserIds)
    ? raw.notifications.logNotificationUserIds.filter((value: unknown) => typeof value === "string")
    : DEFAULT_SETTINGS.notifications.logNotificationUserIds;
  const publicUnlessPrivate = (value: unknown): VisibilityPreference => value === "private" ? "private" : "public";

  return {
    region: {
      countryCode: typeof raw?.region?.countryCode === "string" && /^[A-Z]{2}$/.test(raw.region.countryCode)
        ? raw.region.countryCode
        : DEFAULT_SETTINGS.region.countryCode,
    },
    privacy: {
      profileVisibility: publicUnlessPrivate(raw?.privacy?.profileVisibility),
      followRequests: raw?.privacy?.followRequests || DEFAULT_SETTINGS.privacy.followRequests,
      listVisibility: publicUnlessPrivate(raw?.privacy?.listVisibility),
      logVisibility: publicUnlessPrivate(raw?.privacy?.logVisibility),
      activityVisibility: publicUnlessPrivate(raw?.privacy?.activityVisibility),
    },
    notifications: {
      followRequests: raw?.notifications?.followRequests ?? DEFAULT_SETTINGS.notifications.followRequests,
      likeNotifications: raw?.notifications?.likeNotifications ?? legacyLikesAndComments ?? DEFAULT_SETTINGS.notifications.likeNotifications,
      commentNotifications:
        raw?.notifications?.commentNotifications ?? legacyLikesAndComments ?? DEFAULT_SETTINGS.notifications.commentNotifications,
      shareNotifications: raw?.notifications?.shareNotifications ?? DEFAULT_SETTINGS.notifications.shareNotifications,
      logNotifications: raw?.notifications?.logNotifications ?? DEFAULT_SETTINGS.notifications.logNotifications,
      shareNotificationUserIds,
      logNotificationUserIds,
      collaborationInvites: raw?.notifications?.collaborationInvites ?? DEFAULT_SETTINGS.notifications.collaborationInvites,
      matcherUpdates: raw?.notifications?.matcherUpdates ?? DEFAULT_SETTINGS.notifications.matcherUpdates,
      emailNotifications: raw?.notifications?.emailNotifications ?? DEFAULT_SETTINGS.notifications.emailNotifications,
      pushNotifications: raw?.notifications?.pushNotifications ?? DEFAULT_SETTINGS.notifications.pushNotifications,
    },
    appearance: {
      theme: raw?.appearance?.theme || DEFAULT_SETTINGS.appearance.theme,
      textSize: raw?.appearance?.textSize || DEFAULT_SETTINGS.appearance.textSize,
      reduceMotion: raw?.appearance?.reduceMotion ?? DEFAULT_SETTINGS.appearance.reduceMotion,
    },
    social: {
      shareListsPublicly: raw?.social?.shareListsPublicly ?? DEFAULT_SETTINGS.social.shareListsPublicly,
      showSharedMovies: raw?.social?.showSharedMovies ?? DEFAULT_SETTINGS.social.showSharedMovies,
      allowCollaborations: raw?.social?.allowCollaborations ?? DEFAULT_SETTINGS.social.allowCollaborations,
      blockedUsers: Array.isArray(raw?.social?.blockedUsers) ? raw.social.blockedUsers : DEFAULT_SETTINGS.social.blockedUsers,
    },
    account: {
      status: raw?.account?.status === "deactivated" ? "deactivated" : "active",
    },
  };
}

export function getSettingsFromUserRecord(rawUser: any): SettingsData {
  return mergeSettings(rawUser?.settings);
}

export async function getUserSettings(userId: string): Promise<SettingsData> {
  if (!userId) return DEFAULT_SETTINGS;
  try {
    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();
    const table = session?.user.id === userId ? "users" : "user_profile_settings";
    const { data, error } = await supabase.from(table).select("settings").eq("id", userId).maybeSingle();
    if (error) throw error;
    return getSettingsFromUserRecord(data);
  } catch (error) {
    console.warn("User settings lookup failed; using defaults:", error);
    return DEFAULT_SETTINGS;
  }
}

export async function getUserSettingsByIds(userIds: string[]): Promise<Record<string, SettingsData>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return {};
  try {
    const { data, error } = await createClient().from("user_profile_settings").select("id,settings").in("id", ids);
    if (error) throw error;
    return Object.fromEntries((data || []).map((row) => [row.id, getSettingsFromUserRecord(row)]));
  } catch (error) {
    console.warn("Could not load user settings:", error);
    return {};
  }
}

export function normalizeUsername(value: string | null | undefined) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/^@/, "").toLowerCase();
}

export function resolveThemePreference(theme: ThemePreference): "light" | "dark" {
  if (theme === "dark") return "dark";
  if (theme === "light") return "light";

  if (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }

  return "light";
}

export function isUsernameBlocked(
  settings: SettingsData | null | undefined,
  username: string | null | undefined
): boolean {
  const normalized = normalizeUsername(username);
  if (!normalized) return false;
  return Boolean(settings?.social.blockedUsers.some((blockedUser) => normalizeUsername(blockedUser) === normalized));
}

export function canReceiveFollowRequest(
  targetSettings: SettingsData | null | undefined,
  viewerIsAlreadyFollowing: boolean
): boolean {
  const policy = targetSettings?.privacy.followRequests || DEFAULT_SETTINGS.privacy.followRequests;

  if (policy === "everyone") return true;
  if (policy === "followers") return viewerIsAlreadyFollowing;
  return false;
}

export function canViewProfileSurface(
  targetSettings: SettingsData | null | undefined,
  viewerIsOwner: boolean,
  viewerIsFollowing: boolean
): boolean {
  if (viewerIsOwner) return true;

  const visibility = targetSettings?.privacy.profileVisibility || DEFAULT_SETTINGS.privacy.profileVisibility;
  if (visibility === "public") return true;
  if (visibility === "followers") return viewerIsFollowing;
  return false;
}

export function canViewListSurface(
  targetSettings: SettingsData | null | undefined,
  viewerIsOwner: boolean,
  viewerIsFollowing: boolean
): boolean {
  if (viewerIsOwner) return true;

  const visibility = targetSettings?.privacy.listVisibility || DEFAULT_SETTINGS.privacy.listVisibility;
  if (visibility === "public") return Boolean(targetSettings?.social.shareListsPublicly ?? DEFAULT_SETTINGS.social.shareListsPublicly);
  if (visibility === "followers") {
    return viewerIsFollowing && Boolean(targetSettings?.social.shareListsPublicly ?? DEFAULT_SETTINGS.social.shareListsPublicly);
  }
  return false;
}

export function canViewLogSurface(
  targetSettings: SettingsData | null | undefined,
  viewerIsOwner: boolean,
  viewerIsFollowing: boolean
): boolean {
  if (viewerIsOwner) return true;

  const visibility = targetSettings?.privacy.logVisibility || DEFAULT_SETTINGS.privacy.logVisibility;
  if (visibility === "public") return true;
  if (visibility === "followers") return viewerIsFollowing;
  return false;
}

export function canViewActivitySurface(
  targetSettings: SettingsData | null | undefined,
  viewerIsOwner: boolean,
  viewerIsFollowing: boolean
): boolean {
  if (viewerIsOwner) return true;

  const visibility = targetSettings?.privacy.activityVisibility || DEFAULT_SETTINGS.privacy.activityVisibility;
  if (visibility === "public") return true;
  if (visibility === "followers") return viewerIsFollowing;
  return false;
}

export function canShowSharedMovies(
  targetSettings: SettingsData | null | undefined,
  viewerIsOwner: boolean,
  viewerIsFollowing: boolean
): boolean {
  if (viewerIsOwner) return true;
  if (!canViewProfileSurface(targetSettings, viewerIsOwner, viewerIsFollowing)) return false;
  return Boolean(targetSettings?.social.showSharedMovies ?? DEFAULT_SETTINGS.social.showSharedMovies);
}

export function canInviteCollaborators(
  targetSettings: SettingsData | null | undefined
): boolean {
  return Boolean(targetSettings?.social.allowCollaborations ?? DEFAULT_SETTINGS.social.allowCollaborations);
}

export type NotificationPreferenceKey =
  | "followRequests"
  | "likeNotifications"
  | "commentNotifications"
  | "shareNotifications"
  | "logNotifications"
  | "collaborationInvites"
  | "matcherUpdates"
  | "emailNotifications"
  | "pushNotifications";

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

export function notificationPreferenceForType(type: NotificationType): NotificationPreferenceKey {
  if (type === "honour_unlocked") return "logNotifications";
  if (type === "release_reminder") return "pushNotifications";
  if (type === "follow_request") return "followRequests";
  if (type === "collaboration_request") return "collaborationInvites";
  if (type === "matcher_update") return "matcherUpdates";
  if (type === "share_reply" || type === "share_received") return "shareNotifications";
  if (type === "log_created") return "logNotifications";
  if (type === "like" || type === "log_comment_like") return "likeNotifications";
  if (type === "log_comment" || type === "log_comment_reply") {
    return "commentNotifications";
  }
  return "commentNotifications";
}

export function shouldShowNotificationForSettings(
  settings: SettingsData | null | undefined,
  type: NotificationType
): boolean {
  if (type === "moderation_warning") return true;
  const key = notificationPreferenceForType(type);
  return Boolean(settings?.notifications[key] ?? DEFAULT_SETTINGS.notifications[key]);
}

export async function shouldDeliverNotificationToUser(
  userId: string,
  type: NotificationType,
  sourceUserId?: string | null
): Promise<boolean> {
  try {
    const { data, error } = await createClient().rpc("should_deliver_notification", {
      p_user_id: userId,
      p_type: type,
      p_source_user_id: sourceUserId || null,
    });
    if (error) throw error;
    return data === true;
  } catch (error) {
    console.warn("Notification settings lookup failed, allowing delivery by default:", error);
    return true;
  }
}

export async function shouldEnablePushNotificationsForUser(userId: string): Promise<boolean> {
  const { data, error } = await createClient().rpc("should_deliver_notification", {
    p_user_id: userId,
    p_type: "push_subscription",
    p_source_user_id: null,
  });
  if (error) throw error;
  return data === true;
}
