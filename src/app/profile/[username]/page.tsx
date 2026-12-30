// IMPORTANT: Enforce all permission checks and data validation in Supabase RLS or trusted server code.
// Never trust client-side checks alone for security.
// Sanitize and validate all user input server-side as well.
// Consider rate limiting and monitoring for abuse.

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import dynamic from "next/dynamic";
import MountOnFirstOpen from "@/components/MountOnFirstOpen";
import type { CinemaCardSummary } from "@/components/CinemaCardModal";
import { AnimatedBackground } from "@/components/core/animated-background";
import DOMPurify from 'dompurify';
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Ban, Bell, Filter, Loader2, MoreVertical, Plus, Search, Share2, Upload, X } from "lucide-react";
import PageLayout from "@/components/PageLayout";
import { useCurrentUser } from "@/components/CurrentUserProvider";
import StatsInsights from "@/components/StatsInsights";
import { readBrowserCache, writeBrowserCache } from "@/lib/browser-cache";
import { createClient } from "@/lib/supabase/client";
import { scheduleHonoursRecalculation } from "@/lib/honours-client";
import { createMovieLog, getUserMovieLogs, getVisibleLogNotes } from "@/lib/logs";
import { getUserLists } from "@/lib/lists";
import { getAuthorizedListData, type AuthorizedListData } from "@/lib/authorized-list-data";
import { getMovieCardSummary, searchMovies } from "@/lib/tmdb";
import { getShowCardSummary } from "@/lib/tvmaze";
import { getDisplayUserHandle } from "@/lib/users";
import { getEmptyLogEngagement, getLogEngagementBatch, type LogEngagementSnapshot } from "@/lib/log-engagement";
import LogFeedCard from "@/components/LogFeedCard";
import ReportMenu from "@/components/ReportMenu";
import {
  DEFAULT_SETTINGS,
  canShowSharedMovies,
  isUsernameBlocked,
  normalizeUsername,
  mergeSettings,
  type SettingsData,
  shouldDeliverNotificationToUser,
} from "@/lib/settings";
import {
  getUserByUsername,
  getDetailedUserStats,
  getUserFollowRecords,
  getReactionAverageLabel,
  type FollowRecord,
  getUserProfile as getRawUserProfile,
  updateUserProfile,
} from "@/lib/profile";
import {
  createFollowAcceptedNotification,
} from "@/lib/notifications";
import { signOut as authSignOut } from "@/lib/auth";
import type { List, ListItem, ListWithItems, MovieLogWithContent, User } from "@/types";

const CinemaCardModal = dynamic(() => import("@/components/CinemaCardModal"), { ssr: false });
const HonoursPanel = dynamic(() => import("@/components/profile/HonoursPanel"));

type FollowModalType = "followers" | "following";
type DateRangePreset = "all" | "month" | "year" | "custom";

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const listShelfColors = ["#f6a43a", "#47a9ff", "#64d2a3", "#ff7f6e", "#a88bff"];
const featuredListRequests = new Map<string, Promise<ListWithItems | null>>();

async function fetchFeaturedList(listId: string): Promise<ListWithItems | null> {
  const session = (await createClient().auth.getSession()).data.session;
  const token = session?.access_token;
  if (!token) return null;
  const requestKey = `${listId}:${token}`;
  const existingRequest = featuredListRequests.get(requestKey);
  if (existingRequest) return existingRequest;

  const request = (async () => {
    const response = await fetch(`/api/lists/${encodeURIComponent(listId)}`, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return null;
    const payload = await response.json();
    return payload.list as ListWithItems | null;
  })();
  featuredListRequests.set(requestKey, request);
  try {
    return await request;
  } finally {
    if (featuredListRequests.get(requestKey) === request) featuredListRequests.delete(requestKey);
  }
}

function ProfileListShelfCard({ list, owner, covers, itemCount }: { list: List; owner: User; covers: string[]; itemCount: number }) {
  const accentIndex = Array.from(list.id).reduce((sum, character) => sum + character.charCodeAt(0), 0) % listShelfColors.length;
  const accent = listShelfColors[accentIndex];
  const posters = list.cover_type === "custom" && list.cover_image_url
    ? [list.cover_image_url, ...covers].slice(0, 4)
    : covers;

  return <Link href={`/lists/${list.id}`} className="group mx-auto block w-full max-w-[920px] rounded-none py-2 sm:py-3">
    <div className="mb-2 flex items-center gap-2">
      <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border border-white/10 bg-white/5 text-[10px] font-bold text-[#f5f0de]">
        {owner.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img loading="lazy" src={owner.avatar_url} alt="" className="h-full w-full object-cover" />
        ) : owner.name.charAt(0).toUpperCase()}
      </span>
      <span className="text-xs font-medium text-[#f5f0de] sm:text-sm">{owner.name}{list.owner_id === owner.id ? "" : " · collaborator"}</span>
    </div>
    <h3 className="mb-2 line-clamp-2 text-base font-semibold text-[#f5f0de] group-hover:text-[#ffb36b] sm:text-lg">{list.name}</h3>
    <div className="relative isolate h-[190px] overflow-hidden rounded-none px-3 pt-3 sm:h-[280px] lg:h-[290px]">
      {posters.length ? (
        <div className="absolute inset-x-5 bottom-[1.7rem] top-2 z-10 mx-auto flex max-w-[760px] items-end lg:bottom-[2.2rem] lg:top-0">
          <div className="flex w-full items-end gap-3 lg:gap-8">
            {posters.map((url, index) => <div key={`${list.id}-${index}`} className="w-[calc((100%-2.25rem)/4)] shrink-0 lg:w-[calc((100%-6rem)/4)]">
              <div className="overflow-hidden rounded-none border border-white/10 bg-[#050505] shadow-[0_10px_18px_rgba(0,0,0,0.18)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt={`${list.name} poster ${index + 1}`} loading="lazy" className="aspect-[2/3] w-full rounded-none object-contain" />
              </div>
            </div>)}
          </div>
        </div>
      ) : (
        <div className="absolute inset-x-5 bottom-[1.7rem] top-2 z-10 flex items-end justify-center lg:bottom-[2.2rem] lg:top-0">
          <div className="flex w-full max-w-[760px] items-end justify-center gap-3 lg:gap-8">
            {[0, 1, 2, 3].map((index) => <div key={index} className="flex aspect-[2/3] w-[22%] items-center justify-center border border-white/10 bg-[#111111] shadow-[0_10px_18px_rgba(0,0,0,0.16)] lg:w-[18.5%]"><Plus className="h-7 w-7 text-white/25" /></div>)}
          </div>
        </div>
      )}
      <div className="absolute inset-x-4 bottom-3 z-30 h-[2.1rem] border border-white/28 opacity-60 backdrop-blur-[10px] lg:h-[2.7rem]" style={{ background: `linear-gradient(180deg, color-mix(in srgb, ${accent} 52%, white 28%), color-mix(in srgb, ${accent} 62%, transparent 18%))` }} />
      <div className="absolute inset-x-5 bottom-[2.6rem] z-40 h-px bg-white/55 lg:bottom-[3.15rem]" />
      <div className="absolute bottom-2 left-7 z-40 h-4 w-4 -translate-x-1/2 rounded-full border border-white/35 bg-[#bec5cf] shadow-sm" />
      <div className="absolute bottom-2 right-7 z-40 h-4 w-4 translate-x-1/2 rounded-full border border-white/35 bg-[#bec5cf] shadow-sm" />
    </div>
    <p className="mt-1 text-xs text-white/45">{itemCount} {itemCount === 1 ? "title" : "titles"}{list.description ? ` · ${list.description}` : ""}</p>
  </Link>;
}

type ProfileBootstrapCache = {
  profileUser: User;
  profileUserSettings: SettingsData;
  followerCount: number;
  followingCount: number;
  followerIds: string[];
  followingIds: string[];
  allFollows: FollowRecord[];
  displayList: ListWithItems | null;
  selectedDisplayListId: string;
  recentMoodGenres: string[];
};

function formatCompactCount(count: number): string {
  if (count < 1000) return String(count);
  return new Intl.NumberFormat("en", {
    maximumFractionDigits: count < 100000 ? 1 : 0,
    notation: "compact",
  }).format(count).toLowerCase();
}

function getRecentMoodGenres(logs: MovieLogWithContent[], limit = 1): string[] {
  const genreScores = new Map<string, { count: number; firstSeen: number }>();

  logs.forEach((log, index) => {
    const genres = log.content?.genres || [];
    genres.forEach((genre) => {
      const current = genreScores.get(genre);
      if (current) {
        current.count += 1;
      } else {
        genreScores.set(genre, { count: 1, firstSeen: index });
      }
    });
  });

  return Array.from(genreScores.entries())
    .sort((a, b) => {
      if (b[1].count !== a[1].count) return b[1].count - a[1].count;
      return a[1].firstSeen - b[1].firstSeen;
    })
    .slice(0, limit)
    .map(([genre]) => genre);
}

function getCurrentMoodGenres(logs: MovieLogWithContent[]): string[] {
  const recentMovieLogs = logs
    .filter((log) => log.content_type === "movie" && !log.watch_later && Boolean(log.watched_date))
    .sort(
      (a, b) =>
        new Date(b.watched_date).getTime() -
        new Date(a.watched_date).getTime()
    )
    .slice(0, 2);

  if (recentMovieLogs.length === 0) return [];

  return getRecentMoodGenres(recentMovieLogs, 2);
}

function isFallbackProfileName(value?: string | null): boolean {
  const normalized = value?.trim().toLowerCase() || "";
  return /^user\s+[a-z0-9]+$/.test(normalized);
}

function getFollowListDisplayName(user: Pick<User, "id" | "username" | "name">): string {
  const name = user.name?.trim();
  if (name && !isFallbackProfileName(name)) {
    return name;
  }

  const username = user.username?.trim();
  if (username && username !== user.id.trim()) {
    return username.startsWith("@") ? username : `@${username}`;
  }

  return "User";
}

function shouldShowFollowListHandle(user: Pick<User, "id" | "username" | "name">): boolean {
  const name = user.name?.trim();
  return Boolean(name && !isFallbackProfileName(name));
}

function ProfilePageInner() {
    // --- Ratings Import Modal State ---
    const [isRatingsImportOpen, setIsRatingsImportOpen] = useState(false);
    const [ratingsImportLoading, setRatingsImportLoading] = useState(false);
    const [ratingsImportError, setRatingsImportError] = useState("");
    const [ratingsImportSummary, setRatingsImportSummary] = useState<null | { totalRows: number; imported: number; skipped: number }>(null);
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = useParams();
  const username = params.username as string;
  const normalizedUsername = String(username || "").trim().replace(/^@/, "").toLowerCase();
  const profileCacheKey = `profile-page:${normalizedUsername}`;




  // --- State declarations (must be before all hooks/functions) ---
  const { user: sessionUser, settings: sessionSettings, loading: sessionLoading } = useCurrentUser();
  const [currentUser, setCurrentUser] = useState<User | null>(sessionUser);
  const [profileUser, setProfileUser] = useState<User | null>(null);
  const [currentUserSettings, setCurrentUserSettings] = useState(DEFAULT_SETTINGS);
  const [profileUserSettings, setProfileUserSettings] = useState(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<any>(null);
  const [statsResolvedUserId, setStatsResolvedUserId] = useState<string | null>(null);
  const [followerCount, setFollowerCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [recentMoodGenres, setRecentMoodGenres] = useState<string[]>([]);
  const [statsLoading, setStatsLoading] = useState(false);
  const [dateRangePreset, setDateRangePreset] = useState<DateRangePreset>("all");
  const [dateFilterOpen, setDateFilterOpen] = useState(false);
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");
  const [listsLoading, setListsLoading] = useState(false);
  const [profileLogs, setProfileLogs] = useState<MovieLogWithContent[]>([]);
  const [profileLogsLoading, setProfileLogsLoading] = useState(false);
  const [profileLogsLimit, setProfileLogsLimit] = useState(10);
  const [profileLogsHasMore, setProfileLogsHasMore] = useState(true);
  const [profileLogsEngagement, setProfileLogsEngagement] = useState<Record<string, LogEngagementSnapshot>>({});
  const [isCinemaCardOpen, setIsCinemaCardOpen] = useState(false);
  const [cinemaCardSummary, setCinemaCardSummary] = useState<CinemaCardSummary | null>(null);
  const [cinemaCardLoading, setCinemaCardLoading] = useState(false);
  const [cinemaCardError, setCinemaCardError] = useState<string | null>(null);
  const [allFollows, setAllFollows] = useState<FollowRecord[]>([]);
  const [followers, setFollowers] = useState<User[]>([]);
  const [following, setFollowing] = useState<User[]>([]);
  const [followerIds, setFollowerIds] = useState<string[]>([]);
  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [followUsersLoading, setFollowUsersLoading] = useState(false);
  const [followUsersLoaded, setFollowUsersLoaded] = useState(false);
  const [displayList, setDisplayList] = useState<ListWithItems | null>(null);
  const [displayListLoading, setDisplayListLoading] = useState(false);
  const [ownerPublicLists, setOwnerPublicLists] = useState<any[]>([]);
  const [ownerPublicListsLoading, setOwnerPublicListsLoading] = useState(false);
  const [profileLists, setProfileLists] = useState<List[]>([]);
  const [profileListCovers, setProfileListCovers] = useState<Record<string, string[]>>({});
  const [profileListCounts, setProfileListCounts] = useState<Record<string, number>>({});
  const [selectedDisplayListId, setSelectedDisplayListId] = useState("");
  const [updatingDisplayList, setUpdatingDisplayList] = useState(false);
  const [displayListMenuOpen, setDisplayListMenuOpen] = useState(false);
  const [displayListConnectOpen, setDisplayListConnectOpen] = useState(false);
  const [showProfileActionsMenu, setShowProfileActionsMenu] = useState(false);
  const [showNotificationPopover, setShowNotificationPopover] = useState(false);
  const [notificationUpdateLoading, setNotificationUpdateLoading] = useState(false);
  const displayListMenuRef = useRef<HTMLDivElement | null>(null);
  const profileActionsMenuRef = useRef<HTMLDivElement | null>(null);
  const profileListAccessDataRef = useRef<Promise<AuthorizedListData> | null>(null);

  const getProfileListAccessData = () => {
    if (!profileListAccessDataRef.current) {
      profileListAccessDataRef.current = getAuthorizedListData().catch((error) => {
        profileListAccessDataRef.current = null;
        throw error;
      });
    }
    return profileListAccessDataRef.current;
  };

  // --- End state declarations ---
  const emptyLogEngagement = useMemo(() => getEmptyLogEngagement(), []);

  const dateRange = useMemo(() => {
    const today = new Date();
    if (dateRangePreset === "month") {
      return { startDate: localDateKey(new Date(today.getFullYear(), today.getMonth(), 1)), endDate: localDateKey(today) };
    }
    if (dateRangePreset === "year") {
      return { startDate: `${today.getFullYear()}-01-01`, endDate: localDateKey(today) };
    }
    if (dateRangePreset === "custom") {
      return { startDate: customStartDate || undefined, endDate: customEndDate || undefined };
    }
    return { startDate: undefined, endDate: undefined };
  }, [customEndDate, customStartDate, dateRangePreset]);
  const invalidDateRange = Boolean(dateRange.startDate && dateRange.endDate && dateRange.startDate > dateRange.endDate);
  const visibleProfileLogs = useMemo(() => profileLogs.filter((log) =>
    (!dateRange.startDate || log.watched_date >= dateRange.startDate) &&
    (!dateRange.endDate || log.watched_date <= dateRange.endDate)
  ), [dateRange.endDate, dateRange.startDate, profileLogs]);

  const displayListTitleClass = displayList
    ? displayList.name.length > 36
      ? "text-lg sm:text-xl"
      : displayList.name.length > 24
        ? "text-xl sm:text-2xl"
        : "text-2xl sm:text-[2.15rem]"
    : "text-2xl sm:text-[2.15rem]";

  const displayListTitleStyle = displayList
    ? {
        fontSize: (() => {
          const wordCount = displayList.name.trim().split(/\s+/).filter(Boolean).length;
          if (wordCount >= 8 || displayList.name.length > 48) return "1rem";
          if (wordCount >= 7 || displayList.name.length > 40) return "1.08rem";
          if (wordCount >= 6 || displayList.name.length > 34) return "1.2rem";
          if (wordCount >= 5 || displayList.name.length > 28) return "1.35rem";
          return undefined;
        })(),
      }
    : undefined;

  const hardRedirect = (path: string) => {
    if (typeof window !== "undefined") {
      window.location.assign(path);
    }
  };

  const handleSignOut = async () => {
    try {
      await authSignOut();
      router.push("/auth/login");
    } catch (error) {
      console.error("Sign out error:", error);
    }
  };

  const updateNotificationPreference = async (key: "shareNotifications" | "logNotifications") => {
    if (!currentUser || !profileUser || notificationUpdateLoading) return;

    const nextSettings = {
      ...currentUserSettings,
      notifications: { ...currentUserSettings.notifications },
    };

    if (isOwnProfile) {
      nextSettings.notifications[key] = !currentUserSettings.notifications[key];
    } else {
      const subscriptionKey =
        key === "shareNotifications" ? "shareNotificationUserIds" : "logNotificationUserIds";
      const existingIds = currentUserSettings.notifications[subscriptionKey] || [];
      nextSettings.notifications[subscriptionKey] = existingIds.includes(profileUser.id)
        ? existingIds.filter((id) => id !== profileUser.id)
        : [...existingIds, profileUser.id];
    }

    setNotificationUpdateLoading(true);
    setCurrentUserSettings(nextSettings);

    try {
      const { error } = await createClient().from("users").update({ settings: nextSettings }).eq("id", currentUser.id);
      if (error) throw error;
    } catch (error) {
      console.error("Error updating notification preference:", error);
      setCurrentUserSettings(sessionSettings);
    } finally {
      setNotificationUpdateLoading(false);
    }
  };

  const [activeTab, setActiveTab] = useState<string>("stats");
  const activeProfileTab = activeTab === "logs" ? "stats" : activeTab;
  const [followModalType, setFollowModalType] = useState<FollowModalType>("followers");
  const [isFollowModalOpen, setIsFollowModalOpen] = useState(false);
  const [followSearch, setFollowSearch] = useState("");
  const [openFollowMenuUserId, setOpenFollowMenuUserId] = useState<string | null>(null);
  const [followActionLoading, setFollowActionLoading] = useState<string | null>(null);
  const [profileFollowActionLoading, setProfileFollowActionLoading] = useState(false);
  const [profilePageError, setProfilePageError] = useState<string | null>(null);
  const [displayListError, setDisplayListError] = useState<string | null>(null);
  const [followRemovalPrompt, setFollowRemovalPrompt] = useState<{
    kind: "following" | "follower";
    user: User;
  } | null>(null);

  const visibleUsername =
    profileUser?.username?.trim() || normalizedUsername || profileUser?.id || "user";

  useEffect(() => {
    if (!isFollowModalOpen) return;
    const previousOverflow = document.body.style.overflow;
    const previousRootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsFollowModalOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.documentElement.style.overflow = previousRootOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [isFollowModalOpen]);

  useEffect(() => {
    if (!displayListMenuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (displayListMenuRef.current && !displayListMenuRef.current.contains(event.target as Node)) {
        setDisplayListMenuOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [displayListMenuOpen]);

  useEffect(() => {
    if (!showProfileActionsMenu && !showNotificationPopover) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (profileActionsMenuRef.current && !profileActionsMenuRef.current.contains(event.target as Node)) {
        setShowProfileActionsMenu(false);
        setShowNotificationPopover(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [showNotificationPopover, showProfileActionsMenu]);

  useEffect(() => {
    if (!isCinemaCardOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsCinemaCardOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isCinemaCardOpen]);

  useEffect(() => {
    const ownsProfile = !!currentUser && !!profileUser && currentUser.id === profileUser.id;

    if (!displayList && ownsProfile && !displayListLoading) {
      setDisplayListConnectOpen(true);
      return;
    }

    if (displayList) {
      setDisplayListConnectOpen(false);
    }
  }, [currentUser?.id, displayList, displayListLoading, profileUser?.id]);

  useEffect(() => {
    if (sessionLoading) return;

    let cancelled = false;

    const loadProfile = async () => {
      console.log('[PROFILE] useEffect triggered. username param:', username);

      if (!sessionUser) {
        console.log('[PROFILE] No sessionUser, redirecting to login.');
        hardRedirect("/auth/login");
        return;
      }

      try {
        const currentUserObj = sessionUser;
        setCurrentUserSettings(sessionSettings);
        setCurrentUser(currentUserObj);
        console.log('[PROFILE] Current user object:', currentUserObj);

        const normalizedUsername = String(username || "").trim().replace(/^@/, "").toLowerCase();
        let profileUserObj: User | null = null;
        const isOwnProfile = (
          normalizedUsername === currentUserObj.username?.toLowerCase() ||
          normalizedUsername === currentUserObj.id
        );

        if (isOwnProfile) {
          profileUserObj = currentUserObj;
        } else {
          profileUserObj = await getUserByUsername(username);
          console.log('[PROFILE] getUserByUsername result:', profileUserObj);
        }

        if (!profileUserObj) {
          console.log('[PROFILE] User not found after all attempts.');
          setProfilePageError("User not found.");
          setLoading(false);
          return;
        }

        if (cancelled) return;

        const cachedProfile = readBrowserCache<ProfileBootstrapCache>(profileCacheKey);
        if (cachedProfile && cachedProfile.profileUser.id === profileUserObj.id) {
          setProfileUser(cachedProfile.profileUser);
          setProfileUserSettings(cachedProfile.profileUserSettings || DEFAULT_SETTINGS);
          setFollowerCount(cachedProfile.followerCount || 0);
          setFollowingCount(cachedProfile.followingCount || 0);
          setFollowerIds(cachedProfile.followerIds || []);
          setFollowingIds(cachedProfile.followingIds || []);
          setAllFollows(cachedProfile.allFollows || []);
          setFollowers([]);
          setFollowing([]);
          const cachedDisplayList = cachedProfile.displayList || null;
          const viewerCanSeeCachedList = !cachedDisplayList || cachedDisplayList.privacy === "public" ||
            cachedDisplayList.owner_id === currentUserObj.id ||
            cachedDisplayList.collaborators?.some((collaborator) =>
              collaborator.user_id === currentUserObj.id && collaborator.status === "accepted"
            );
          setDisplayList(viewerCanSeeCachedList ? cachedDisplayList : null);
          setSelectedDisplayListId(
            cachedProfile.selectedDisplayListId || cachedProfile.profileUser.display_list_id || ""
          );
          setRecentMoodGenres(cachedProfile.recentMoodGenres || []);
          setFollowUsersLoaded(false);
          setLoading(false);
        } else {
          setProfileUser(profileUserObj);
          setLoading(true);
        }

        console.log('[PROFILE] Profile user set:', profileUserObj);

        const profileSettingsPromise = createClient().from("user_profile_settings").select("settings").eq("id", profileUserObj.id).maybeSingle();
        setDisplayListLoading(Boolean(profileUserObj.display_list_id));
        const connectedDisplayListPromise = profileUserObj.display_list_id
          ? fetchFeaturedList(profileUserObj.display_list_id).catch(() => null)
          : Promise.resolve(null);
        const profileFollowRecordsPromise = getUserFollowRecords(profileUserObj.id);
        const currentUserFollowRecordsPromise =
          currentUserObj.id === profileUserObj.id
            ? Promise.resolve([] as FollowRecord[])
            : getUserFollowRecords(currentUserObj.id);

        const [profileSettingsSnapshot, connectedDisplayList, profileFollowRecords, currentUserFollowRecords] = await Promise.all([
          profileSettingsPromise,
          connectedDisplayListPromise,
          profileFollowRecordsPromise,
          currentUserFollowRecordsPromise,
        ]);
        if (cancelled) return;

        const followerUserIds = profileFollowRecords
          .filter((f) => f.following_id === profileUserObj.id && f.status === 'accepted')
          .map((f) => f.follower_id);
        const followingUserIds = profileFollowRecords
          .filter((f) => f.follower_id === profileUserObj.id && f.status === 'accepted')
          .map((f) => f.following_id);

        setFollowerCount(followerUserIds.length);
        setFollowingCount(followingUserIds.length);
        console.log('[PROFILE] Follower count:', followerUserIds.length, 'Following count:', followingUserIds.length);

        const profileRawSettings = profileSettingsSnapshot.data?.settings ?? null;
        const nextProfileUserSettings = mergeSettings(profileRawSettings);
        setProfileUserSettings(nextProfileUserSettings);
        setFollowers([]);
        setFollowing([]);
        setFollowerIds(followerUserIds);
        setFollowingIds(followingUserIds);
        setAllFollows(currentUserObj.id === profileUserObj.id ? profileFollowRecords : currentUserFollowRecords);
        setFollowUsersLoaded(false);

        if (profileUserObj.display_list_id) {
          setDisplayList(
            connectedDisplayList &&
              (connectedDisplayList.privacy === "private" || isOwnProfile || nextProfileUserSettings.social.shareListsPublicly)
              ? connectedDisplayList
              : null
          );
          setSelectedDisplayListId(profileUserObj.display_list_id);
        } else {
          setDisplayList(null);
          setSelectedDisplayListId("");
        }
        setDisplayListLoading(false);

        setLoading(false);
      } catch (error) {
        setDisplayListLoading(false);
        console.error('[PROFILE] Error in profile loading:', error);
        setProfilePageError("Failed to load profile. Please try again later.");
        setLoading(false);
      }
    };

    loadProfile();

    return () => {
      cancelled = true;
    };
  }, [profileCacheKey, username, router, sessionLoading, sessionSettings, sessionUser]);

  useEffect(() => {
    if (!isFollowModalOpen) return;
    if (followUsersLoaded) return;

    let cancelled = false;

    const loadFollowUsers = async () => {
      try {
        setFollowUsersLoading(true);
        const [followerUsers, followingUsers] = await Promise.all([
          Promise.all(followerIds.map(async (uid) => [uid, await getRawUserProfile(uid)] as const)),
          Promise.all(followingIds.map(async (uid) => [uid, await getRawUserProfile(uid)] as const)),
        ]);
        if (cancelled) return;

        setFollowers(
          followerUsers.map(([, user]) => user).filter((user): user is User => Boolean(user))
        );
        setFollowing(
          followingUsers.map(([, user]) => user).filter((user): user is User => Boolean(user))
        );
        setFollowUsersLoaded(true);
      } catch (error) {
        console.error("[PROFILE] Error loading follow lists:", error);
      } finally {
        if (!cancelled) {
          setFollowUsersLoading(false);
        }
      }
    };

    loadFollowUsers();

    return () => {
      cancelled = true;
    };
  }, [followUsersLoaded, followerIds, followingIds, isFollowModalOpen]);

  const isOwnProfile = !!currentUser && !!profileUser && currentUser.id === profileUser.id;
  useEffect(() => {
    if (!isOwnProfile && activeTab === "honours") setActiveTab("stats");
  }, [activeTab, isOwnProfile]);
  const notificationTargetName = profileUser?.name || "this person";

  const getNotificationToggleState = (key: "shareNotifications" | "logNotifications") => {
    if (!currentUser || !profileUser) return false;
    if (isOwnProfile) {
      return currentUserSettings.notifications[key];
    }

    const subscriptionIds =
      key === "shareNotifications"
        ? currentUserSettings.notifications.shareNotificationUserIds
        : currentUserSettings.notifications.logNotificationUserIds;

    return subscriptionIds.includes(profileUser.id);
  };

  const viewerToProfileFollow = useMemo(() => {
    if (!currentUser || !profileUser) return null;
    const matching = allFollows.filter(
      (follow) => follow.follower_id === currentUser.id && follow.following_id === profileUser.id
    );
    return matching.find((follow) => follow.status === "accepted") || matching[0] || null;
  }, [allFollows, currentUser, profileUser]);

  const isFollowingProfile = viewerToProfileFollow?.status === "accepted";
  const profileFollowsCurrentUser = useMemo(() => {
    if (!currentUser || !profileUser) return null;
    return (
      allFollows.find(
        (follow) =>
          follow.follower_id === profileUser.id &&
          follow.following_id === currentUser.id &&
          follow.status === "accepted"
    ) || null
    );
  }, [allFollows, currentUser, profileUser]);
  const profileFollowState: "follow" | "follow-back" | "following" = isFollowingProfile
    ? "following"
    : profileFollowsCurrentUser
      ? "follow-back"
      : "follow";
  const isBlockedByProfile =
    !!currentUser && !!profileUser && isUsernameBlocked(profileUserSettings, currentUser.username);
  const isBlockingProfile =
    !!currentUser && !!profileUser && isUsernameBlocked(currentUserSettings, profileUser.username);
  const hasBlockRelationship = isBlockedByProfile || isBlockingProfile;
  const canAccessProfile =
    !!profileUser &&
    (isOwnProfile || (!hasBlockRelationship && profileUserSettings.privacy.profileVisibility !== "private"));
  const canAccessLists =
    !!profileUser && (isOwnProfile || (!hasBlockRelationship && profileUserSettings.privacy.listVisibility !== "private" && profileUserSettings.social.shareListsPublicly));
  const canAccessActivity =
    !!profileUser && (isOwnProfile || (!hasBlockRelationship && profileUserSettings.privacy.activityVisibility !== "private"));
  // Aggregate profile stats are visible to people who can view the profile;
  // the activity privacy setting continues to control the individual log feed.
  const canAccessStats =
    !!profileUser && (isOwnProfile || (canAccessProfile && !hasBlockRelationship));
  const hasStatsToShow = Boolean(stats && stats.totalLogged > 0);
  const statsResolvedForProfile = statsResolvedUserId === profileUser?.id;
  // Keep the stats tab available while a date filter is active, even when that
  // range contains no watched titles. The filtered stats view should show zeros
  // instead of removing the tab and making the filter look like it disappeared.
  const canShowStatsTab = canAccessStats && (
    !statsResolvedForProfile || hasStatsToShow || dateRangePreset !== "all"
  );
  const canShowSharedMoviesLink =
    !!profileUser &&
    !isOwnProfile &&
    !hasBlockRelationship &&
    isFollowingProfile &&
    canShowSharedMovies(profileUserSettings, false, true);

  useEffect(() => {
    setStats(null);
    setStatsResolvedUserId(null);
    setActiveTab("stats");
  }, [profileUser?.id]);
  useEffect(() => {
    if (!profileUser || !canAccessActivity) {
      setRecentMoodGenres([]);
      return;
    }

    let cancelled = false;

    const loadMoodGenres = async () => {
      try {
        const recentLogs = await getUserMovieLogs(profileUser.id, 2, profileUser, {
          contentType: "movie",
        });
        if (cancelled) return;
        setRecentMoodGenres(getCurrentMoodGenres(recentLogs));
      } catch (error) {
        console.error("[PROFILE] Error loading mood genres:", error);
        if (!cancelled) {
          setRecentMoodGenres([]);
        }
      }
    };

    loadMoodGenres();

    return () => {
      cancelled = true;
    };
  }, [canAccessActivity, profileUser]);

  useEffect(() => {
    setIsCinemaCardOpen(false);
    setCinemaCardSummary(null);
    setCinemaCardError(null);
    setCinemaCardLoading(false);
  }, [profileUser?.id]);

  useEffect(() => {
    if (!profileUser) return;

    writeBrowserCache<ProfileBootstrapCache>(profileCacheKey, {
      profileUser,
      profileUserSettings,
      followerCount,
      followingCount,
      followerIds,
      followingIds,
      allFollows,
      displayList,
      selectedDisplayListId,
      recentMoodGenres,
    });
  }, [
    allFollows,
    displayList,
    followerCount,
    followerIds,
    followingCount,
    followingIds,
    profileCacheKey,
    profileUser,
    profileUserSettings,
    recentMoodGenres,
    selectedDisplayListId,
  ]);

  useEffect(() => {
    if (!profileUser || activeProfileTab !== "stats" || !canAccessStats || invalidDateRange) return;

    let cancelled = false;

    const loadStats = async () => {
      try {
        setStatsLoading(true);
        const dirtyKey = `profile-stats-dirty:${profileUser.id}`;
        let fresh = false;
        try {
          fresh = window.sessionStorage.getItem(dirtyKey) === "true";
        } catch {
          // Stats still load when browser storage is unavailable.
        }
        const statsObj = await getDetailedUserStats(profileUser.id, { ...dateRange, fresh });
        if (fresh) {
          try {
            window.sessionStorage.removeItem(dirtyKey);
          } catch {
            // The refreshed result is already available.
          }
        }

        if (cancelled) return;
        setStats(statsObj);
        setStatsResolvedUserId(profileUser.id);
      } catch (error) {
        console.error("[PROFILE] Error loading stats:", error);
      } finally {
        if (!cancelled) {
          setStatsLoading(false);
        }
      }
    };

    loadStats();

    return () => {
      cancelled = true;
    };
  }, [activeProfileTab, canAccessStats, dateRange, invalidDateRange, profileUser]);

  useEffect(() => {
    if (!profileUser || activeProfileTab !== "logs" || !canAccessActivity || invalidDateRange) return;

    let cancelled = false;

    (async () => {
      try {
        setProfileLogsLoading(true);
        const rawLogs = await getUserMovieLogs(profileUser.id, profileLogsLimit, profileUser, {
          ...dateRange,
          summaryOnly: true,
        });
        if (cancelled) return;

        const withNotes = rawLogs.filter((log) => getVisibleLogNotes(log).trim().length > 0);
        setProfileLogs(withNotes);
        setProfileLogsHasMore(rawLogs.length >= profileLogsLimit);

        const engagement = await getLogEngagementBatch(
          withNotes.map((log) => log.id),
          currentUser?.id,
          { includeSaves: false }
        );
        if (!cancelled) setProfileLogsEngagement(engagement);
      } catch (error) {
        console.error("[PROFILE] Error loading logs:", error);
      } finally {
        if (!cancelled) setProfileLogsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeProfileTab, canAccessActivity, profileUser, profileLogsLimit, currentUser?.id, dateRange, invalidDateRange]);

  useEffect(() => {
    if (!profileUser || activeProfileTab !== "lists" || !canAccessLists) return;

    let cancelled = false;

    const loadLists = async () => {
      try {
        setListsLoading(true);
        const listAccessData = await getProfileListAccessData();
        const lists = await getUserLists(profileUser.id, listAccessData);
        if (cancelled) return;

        const collaboratorRows = Object.values(listAccessData.collaborators)
          .filter((collaborator) => collaborator.status === "accepted");
        const profileCollaboratedLists = !isOwnProfile
          ? collaboratorRows
              .filter((collaborator) => collaborator.user_id === profileUser.id)
              .map((collaborator) => listAccessData.lists[collaborator.list_id])
              .filter((list): list is List => Boolean(list))
          : [];
        const viewerCollaboratedListIds = new Set(currentUser?.id
          ? collaboratorRows.filter((collaborator) => collaborator.user_id === currentUser.id).map((collaborator) => collaborator.list_id)
          : []);
        const profileListsById = new Map([...lists, ...profileCollaboratedLists].map((list) => [list.id, list]));
        const visibleLists = isOwnProfile
          ? Array.from(profileListsById.values())
          : Array.from(profileListsById.values()).filter((list: List) =>
              (list.privacy === "public" && Boolean(profileUserSettings.social.shareListsPublicly)) ||
              (list.privacy === "private" && viewerCollaboratedListIds.has(list.id))
            );
        setProfileLists(visibleLists);
        setListsLoading(false);
        setProfileListCovers({});
        setProfileListCounts({});
        if (!visibleLists.length) return;

        // One list-item read serves all shelves. Poster lookups are capped and shared by content ID.
        const allItems = Object.values(listAccessData.items) as Array<ListItem & { poster_url_snapshot?: string | null }>;
        const posterRequests = new Map<string, Promise<string | null>>();
        const nextCovers: Record<string, string[]> = {};
        const nextCounts: Record<string, number> = {};
        await Promise.all(visibleLists.map(async (list) => {
          const items = allItems.filter((item) => item.list_id === list.id)
            .sort((a, b) => (a.position || 0) - (b.position || 0));
          nextCounts[list.id] = items.length;
          const posters = await Promise.all(items.slice(0, 4).map(async (item) => {
            if (item.poster_url_snapshot) return item.poster_url_snapshot;
            const key = `${item.content_type}:${item.content_id}`;
            if (!posterRequests.has(key)) {
              posterRequests.set(key, (async () => {
                try {
                  const summary = item.content_type === "tv"
                    ? await getShowCardSummary(item.content_id)
                    : await getMovieCardSummary(item.content_id);
                  return summary?.poster_url || null;
                } catch { return null; }
              })());
            }
            return posterRequests.get(key)!;
          }));
          nextCovers[list.id] = posters.filter((poster): poster is string => Boolean(poster));
        }));
        if (!cancelled) {
          setProfileListCovers(nextCovers);
          setProfileListCounts(nextCounts);
        }
      } catch (error) {
        console.error("[PROFILE] Error loading lists:", error);
      } finally {
        if (!cancelled) {
          setListsLoading(false);
        }
      }
    };

    loadLists();

    return () => {
      cancelled = true;
    };
  }, [activeProfileTab, canAccessLists, currentUser?.id, isOwnProfile, profileUser, profileUserSettings.social.shareListsPublicly]);

  useEffect(() => {
    if (!profileUser || !isOwnProfile) return;

    let cancelled = false;

    const loadOwnerPublicLists = async () => {
      try {
        setOwnerPublicListsLoading(true);
        const listAccessData = await getProfileListAccessData();
        const lists = await getUserLists(profileUser.id, listAccessData);
        if (cancelled) return;
        setOwnerPublicLists(lists.filter((list: List) => list.owner_id === profileUser.id || list.privacy === "public"));
      } catch (error) {
        console.error("[PROFILE] Error loading owner public lists:", error);
      } finally {
        if (!cancelled) {
          setOwnerPublicListsLoading(false);
        }
      }
    };

    loadOwnerPublicLists();

    return () => {
      cancelled = true;
    };
  }, [isOwnProfile, profileUser, displayListConnectOpen]);

  useEffect(() => {
    setOpenFollowMenuUserId(null);
  }, [activeProfileTab, followModalType]);

  useEffect(() => {
    if (!isOwnProfile || searchParams.get("importRatings") !== "1") return;
    setRatingsImportError("");
    setRatingsImportSummary(null);
    setIsRatingsImportOpen(true);
  }, [isOwnProfile, searchParams]);

  // Email removed from profile for privacy

  const currentlyIntoText = useMemo(() => {
    if (!recentMoodGenres || recentMoodGenres.length === 0) {
      return "Not set yet";
    }
    return recentMoodGenres.join(", ") || "Not set yet";
  }, [recentMoodGenres]);

  const shownUsers = useMemo(() => {
    const list = followModalType === "followers" ? followers : following;
    const query = followSearch.trim().toLowerCase();
    const filtered = list.filter((user) => {
      if (!query) return true;
      const name = user.name?.toLowerCase() || "";
      const uname = user.username?.toLowerCase() || "";
      return name.includes(query) || uname.includes(query);
    });
    if (followModalType !== "followers" || !currentUser) return filtered;

    const followingIds = new Set(allFollows
      .filter((follow) => follow.follower_id === currentUser.id && follow.status === "accepted")
      .map((follow) => follow.following_id));
    const followerIds = new Set(allFollows
      .filter((follow) => follow.following_id === currentUser.id)
      .map((follow) => follow.follower_id));
    return filtered.sort((a, b) =>
      Number(followerIds.has(a.id) && !followingIds.has(a.id)) -
      Number(followerIds.has(b.id) && !followingIds.has(b.id))
    );
  }, [followModalType, followers, following, followSearch, allFollows, currentUser]);

  const getMyAcceptedFollowRecordToUser = (targetUserId: string) => {
    if (!currentUser) return null;
    return (
      allFollows.find(
        (follow) =>
          follow.follower_id === currentUser.id &&
          follow.following_id === targetUserId &&
          follow.status === "accepted"
      ) || null
    );
  };

  const getMyFollowRecordToUser = (targetUserId: string) => {
    if (!currentUser) return null;
    return (
      allFollows.find(
        (follow) => follow.follower_id === currentUser.id && follow.following_id === targetUserId
      ) || null
    );
  };

  const getFollowerRecordToMe = (targetUserId: string) => {
    if (!currentUser) return null;
    return (
      allFollows.find(
        (follow) =>
          follow.follower_id === targetUserId &&
          follow.following_id === currentUser.id &&
          follow.status === "accepted"
      ) || null
    );
  };

  const removeFollowRecord = async (followId: string) => {
    const { error } = await createClient().from("follows").delete().eq("id", followId);
    if (error) throw error;
    if (currentUser) scheduleHonoursRecalculation(currentUser.id);
    setAllFollows((prev) => prev.filter((follow) => follow.id !== followId));
  };

  const sendFollowRequestToUser = async (targetUser: Pick<User, "id" | "username" | "name" | "avatar_url">) => {
    if (!currentUser || currentUser.id === targetUser.id) return;
    const existingFollow = allFollows.find(
      (follow) => follow.follower_id === currentUser.id && follow.following_id === targetUser.id
    );
    if (existingFollow) return;

    const createdAt = new Date().toISOString();
    const { data, error } = await createClient().from("follows").upsert({
      follower_id: currentUser.id,
      following_id: targetUser.id,
      status: "accepted",
      created_at: createdAt,
    }, { onConflict: "follower_id,following_id" }).select("id,created_at").single();
    if (error) throw error;
    const followId = data.id;
    const newFollow: FollowRecord = { id: data.id, follower_id: currentUser.id, following_id: targetUser.id, status: "accepted", created_at: data.created_at, createdAt: data.created_at };
    const targetAlreadyFollowsCurrentUser = allFollows.some(
      (follow) => follow.follower_id === targetUser.id && follow.following_id === currentUser.id && follow.status === "accepted"
    );
    await createFollowAcceptedNotification(targetUser.id, followId, currentUser, createdAt, targetAlreadyFollowsCurrentUser);
    setAllFollows((prev) => [...prev, newFollow]);
  };

  const followBackToUser = async (targetUser: Pick<User, "id" | "username" | "name" | "avatar_url">) => {
    if (!currentUser || currentUser.id === targetUser.id) return;

    const existingFollow = allFollows.find(
      (follow) => follow.follower_id === currentUser.id && follow.following_id === targetUser.id
    );
    const createdAt = existingFollow?.createdAt || existingFollow?.created_at || new Date().toISOString();
    const { data, error } = await createClient().from("follows").upsert({
      follower_id: currentUser.id,
      following_id: targetUser.id,
      status: "accepted",
      created_at: createdAt,
    }, { onConflict: "follower_id,following_id" }).select("id,created_at").single();
    if (error) throw error;
    const followId = data.id;
    const acceptedFollow: FollowRecord = { id: data.id, follower_id: currentUser.id, following_id: targetUser.id, status: "accepted", created_at: data.created_at, createdAt: data.created_at };
    const targetAlreadyFollowsCurrentUser = allFollows.some(
      (follow) => follow.follower_id === targetUser.id && follow.following_id === currentUser.id && follow.status === "accepted"
    );
    await createFollowAcceptedNotification(targetUser.id, followId, currentUser, createdAt, targetAlreadyFollowsCurrentUser);
    setAllFollows((prev) => [
      ...prev.filter(
        (follow) => !(follow.follower_id === currentUser.id && follow.following_id === targetUser.id)
      ),
      acceptedFollow,
    ]);

    if (profileUser) {
      if (profileUser.id === targetUser.id && currentUser) {
        setFollowers((prev) => (prev.some((entry) => entry.id === currentUser.id) ? prev : [currentUser, ...prev]));
        setFollowerCount((prev) => prev + 1);
      }

      if (currentUser.id === profileUser.id) {
        const targetAsUser: User = {
          id: targetUser.id,
          username: targetUser.username,
          name: targetUser.name,
          avatar_url: targetUser.avatar_url || null,
          created_at: new Date().toISOString(),
        };

        setFollowing((prev) => (prev.some((entry) => entry.id === targetUser.id) ? prev : [targetAsUser, ...prev]));
        setFollowingCount((prev) => prev + 1);
      }
    }
  };

  const handlePrimaryProfileFollowAction = async () => {
    if (!currentUser || !profileUser || isOwnProfile || profileFollowActionLoading) return;

    if (profileFollowState === "following") {
      openFollowRemovalPrompt("following", profileUser);
      return;
    }

    if (profileFollowState === "follow-back") {
      try {
        setProfileFollowActionLoading(true);
        await followBackToUser(profileUser);
      } catch (error) {
        console.error("Error following back profile:", error);
      } finally {
        setProfileFollowActionLoading(false);
      }
      return;
    }

    try {
      setProfileFollowActionLoading(true);
      await followBackToUser(profileUser);
    } catch (error) {
      console.error("Error following profile:", error);
    } finally {
      setProfileFollowActionLoading(false);
    }
  };

  const handleUnfollowProfile = async () => {
    if (!viewerToProfileFollow || !profileUser || viewerToProfileFollow.status !== "accepted") return;

    try {
      setProfileFollowActionLoading(true);
      await removeFollowRecord(viewerToProfileFollow.id);
      setFollowers((prev) => prev.filter((entry) => entry.id !== currentUser?.id));
      setFollowerCount((prev) => Math.max(0, prev - 1));
    } catch (error) {
      console.error("Failed to unfollow:", error);
    } finally {
      setProfileFollowActionLoading(false);
    }
  };

  const handleRemoveFollower = async (targetUserId: string) => {
    const followerRecord = allFollows.find(
      (follow) =>
        follow.follower_id === targetUserId &&
        follow.following_id === currentUser?.id &&
        follow.status === "accepted"
    );
    if (!followerRecord) return;

    try {
      setFollowActionLoading(targetUserId);
      await removeFollowRecord(followerRecord.id);
      setFollowers((prev) => prev.filter((entry) => entry.id !== targetUserId));
      setFollowerCount((prev) => Math.max(0, prev - 1));
    } catch (error) {
      console.error("Error removing follower:", error);
    } finally {
      setFollowActionLoading(null);
    }
  };

  const openFollowRemovalPrompt = (kind: "following" | "follower", user: User) => {
    setOpenFollowMenuUserId(null);
    setFollowRemovalPrompt({ kind, user });
  };

  const confirmFollowRemoval = async () => {
    if (!followRemovalPrompt) return;

    const { kind, user } = followRemovalPrompt;
    setFollowRemovalPrompt(null);

    if (kind === "following") {
      if (isOwnProfile) {
        await handleRemoveAsFollowing(user.id);
        return;
      }

      await handleUnfollowProfile();
      return;
    }

    await handleRemoveFollower(user.id);
  };

  const handleFollowBack = async (targetUser: User) => {
    try {
      setFollowActionLoading(targetUser.id);
      await followBackToUser(targetUser);
    } catch (error) {
      console.error("Error sending follow back request:", error);
    } finally {
      setFollowActionLoading(null);
    }
  };

  const handleRemoveAsFollowing = async (targetUserId: string) => {
    const followRecord = getMyAcceptedFollowRecordToUser(targetUserId);
    if (!followRecord) return;

    try {
      setFollowActionLoading(targetUserId);
      await removeFollowRecord(followRecord.id);
      setFollowing((prev) => prev.filter((entry) => entry.id !== targetUserId));
      setFollowingCount((prev) => Math.max(0, prev - 1));
      if (profileUser && profileUser.id === targetUserId) {
        setOpenFollowMenuUserId(null);
      }
    } catch (error) {
      console.error("Error removing follow:", error);
    } finally {
      setFollowActionLoading(null);
      setOpenFollowMenuUserId(null);
    }
  };

  const removeMutualFollowLinks = async (targetUserId: string) => {
    if (!currentUser) return;

    const relatedFollows = allFollows.filter(
      (follow) =>
        (follow.follower_id === currentUser.id && follow.following_id === targetUserId) ||
        (follow.follower_id === targetUserId && follow.following_id === currentUser.id)
    );

    await Promise.all(relatedFollows.map((follow) => removeFollowRecord(follow.id)));

    setFollowers((prev) => prev.filter((entry) => entry.id !== currentUser.id && entry.id !== targetUserId));
    setFollowing((prev) => prev.filter((entry) => entry.id !== currentUser.id && entry.id !== targetUserId));
    setFollowerCount((prev) => Math.max(0, prev - (followers.some((entry) => entry.id === currentUser.id) ? 1 : 0)));
    setFollowingCount((prev) => Math.max(0, prev - (following.some((entry) => entry.id === targetUserId) ? 1 : 0)));
    setAllFollows((prev) =>
      prev.filter(
        (follow) =>
          !(
            (follow.follower_id === currentUser.id && follow.following_id === targetUserId) ||
            (follow.follower_id === targetUserId && follow.following_id === currentUser.id)
          )
      )
    );
  };

  const handleShareProfile = async () => {
    if (!profileUser || typeof window === "undefined") return;

    const profileUrl = new URL(`/profile/${profileUser.username}`, window.location.origin).toString();

    try {
      if (navigator.share) {
        await navigator.share({
          title: profileUser.name,
          text: `Take a look at ${profileUser.name}'s profile on Canisterr.`,
          url: profileUrl,
        });
        return;
      }

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(profileUrl);
        return;
      }
    } catch (error) {
      console.error("Share profile failed:", error);
    }

    window.prompt("Copy this link", profileUrl);
  };

  const handleToggleBlockProfile = async () => {
    if (!currentUser || !profileUser || isOwnProfile) return;

    const normalizedTarget = normalizeUsername(profileUser.username);
    const nextBlockedUsers = isBlockingProfile
      ? currentUserSettings.social.blockedUsers.filter(
          (entry) => normalizeUsername(entry) !== normalizedTarget
        )
      : Array.from(new Set([...currentUserSettings.social.blockedUsers, normalizedTarget].filter(Boolean)));

    const nextSettings = {
      ...currentUserSettings,
      social: {
        ...currentUserSettings.social,
        blockedUsers: nextBlockedUsers,
      },
    };

    try {
      setCurrentUserSettings(nextSettings);
      const { error } = await createClient().from("users").update({ settings: nextSettings }).eq("id", currentUser.id);
      if (error) throw error;
      if (!isBlockingProfile) {
        await removeMutualFollowLinks(profileUser.id);
      }
    } catch (error) {
      console.error("Error updating blocked users:", error);
      setCurrentUserSettings(currentUserSettings);
    } finally {
      setShowProfileActionsMenu(false);
    }
  };

  const handleStatDrillDown = (type: "all" | "movie" | "tv" | "masterpiece" | "good" | "average" | "bad") => {
    if (!profileUser) return;

    const params = new URLSearchParams();
    if (dateRange.startDate) params.set("from", dateRange.startDate);
    if (dateRange.endDate) params.set("to", dateRange.endDate);

    if (type === "all" || type === "movie" || type === "tv") {
      params.set("content", type);
      router.push(`/user/${profileUser.username}/logs?${params.toString()}`);
      return;
    }

    const reaction = type === "masterpiece" ? "2" : type === "good" ? "1" : type === "average" ? "1.5" : "0";
    params.set("reaction", reaction);
    router.push(`/user/${profileUser.username}/logs?${params.toString()}`);
  };

  const handleTasteDrillDown = (type: "genre" | "actor" | "director" | "language", value: string) => {
    if (!profileUser || !value.trim()) return;

    const params = new URLSearchParams({
      taste: type,
      value,
    });
    if (dateRange.startDate) params.set("from", dateRange.startDate);
    if (dateRange.endDate) params.set("to", dateRange.endDate);

    router.push(`/user/${profileUser.username}/logs?${params.toString()}`);
  };

  const loadCinemaCard = async (targetUser: User) => {
    try {
      setCinemaCardLoading(true);
      setCinemaCardError(null);
      const stats = await getDetailedUserStats(targetUser.id);
      setCinemaCardSummary({
        topGenres: stats.topRatedGenres.slice(0, 2),
        topDirector: stats.topRatedDirectors[0] || null,
        topActor: stats.topRatedLeadActors[0] || null,
        topLanguage: stats.languageDistribution[0]?.label || null,
        averageRuntimeMinutes: stats.averageMovieRuntimeMinutes,
        runtimeMovieCount: stats.runtimeMovieCount,
        totalLoggedTitles: stats.movieCount + stats.tvCount,
        totalMovieLogs: stats.movieCount,
      });
    } catch (error) {
      console.error("[PROFILE] Error loading cinema card:", error);
      setCinemaCardSummary(null);
      setCinemaCardError("Could not build your Cinema Card right now. Please try again in a bit.");
    } finally {
      setCinemaCardLoading(false);
    }
  };

  const handleOpenCinemaCard = () => {
    if (!profileUser) return;

    setIsCinemaCardOpen(true);
    if ((!cinemaCardSummary || typeof cinemaCardSummary.runtimeMovieCount !== "number") && !cinemaCardLoading) {
      void loadCinemaCard(profileUser);
    }
  };

  const handleConnectDisplayList = async () => {
    if (!profileUser || !isOwnProfile || !selectedDisplayListId) {
      return;
    }
    setDisplayListError(null);
    try {
      setUpdatingDisplayList(true);
      setDisplayListLoading(true);
      await updateUserProfile(profileUser.id, { display_list_id: selectedDisplayListId });
      const connected = await fetchFeaturedList(selectedDisplayListId);
      setDisplayList(connected);
      setProfileUser((prev) => (prev ? { ...prev, display_list_id: selectedDisplayListId } : prev));
    } catch (error) {
      setDisplayListError("Failed to connect display list. Please try again.");
    } finally {
      setUpdatingDisplayList(false);
      setDisplayListLoading(false);
    }
  };

  const handleClearDisplayList = async () => {
    if (!profileUser || !isOwnProfile) {
      return;
    }

    try {
      setUpdatingDisplayList(true);
      await updateUserProfile(profileUser.id, { display_list_id: null });
      setDisplayList(null);
      setSelectedDisplayListId("");
      setProfileUser((prev) => (prev ? { ...prev, display_list_id: undefined } : prev));
    } catch (error) {
      console.error("Error clearing display list:", error);
    } finally {
      setUpdatingDisplayList(false);
    }
  };

  const parseCsvLine = (line: string): string[] => {
    const values: string[] = [];
    let current = "";
    let inQuotes = false;

    for (let i = 0; i < line.length; i += 1) {
      const char = line[i];

      if (char === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === "," && !inQuotes) {
        values.push(current.trim());
        current = "";
      } else {
        current += char;
      }
    }

    values.push(current.trim());
    return values;
  };

  const parseRatingsCsv = (csvText: string) => {
    const lines = csvText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    if (lines.length < 2) return [];

    const headers = parseCsvLine(lines[0]).map((header) => header.replace(/^\ufeff/, "").toLowerCase());
    const dateIdx = headers.findIndex((h) => h === "date");
    const nameIdx = headers.findIndex((h) => h === "name" || h.includes("title"));
    const yearIdx = headers.findIndex((h) => h === "year");
    const ratingIdx = headers.findIndex((h) => h === "rating");

    if (nameIdx === -1 || ratingIdx === -1) {
      throw new Error("CSV must include Name and Rating columns.");
    }

    return lines.slice(1).map((line) => {
      const cols = parseCsvLine(line);
      return {
        date: dateIdx >= 0 ? cols[dateIdx] : "",
        name: cols[nameIdx] || "",
        year: yearIdx >= 0 ? cols[yearIdx] : "",
        rating: cols[ratingIdx] || "",
      };
    });
  };

  const isValidDateString = (dateText: string) => {
    if (!dateText) return false;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return false;
    const parsed = new Date(dateText);
    return !Number.isNaN(parsed.getTime());
  };

  const getReactionFromRating = (rating: number): 0 | 1 | 2 => {
    if (rating <= 2.5) return 0;
    if (rating >= 4.5) return 2;
    return 1;
  };

  const parseRatingValue = (ratingText: string): number | null => {
    if (!ratingText) return null;

    const cleaned = ratingText
      .replace(",", ".")
      .replace(/[^\d.]/g, "")
      .trim();

    if (!cleaned) return null;

    const parsed = Number(cleaned);
    if (Number.isNaN(parsed)) return null;
    if (parsed < 0 || parsed > 5) return null;

    return parsed;
  };

  const normalizeTitle = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, "")
      .replace(/\s+/g, " ")
      .trim();

  const findBestMovieMatch = async (title: string, year?: string) => {
    const targetTitle = normalizeTitle(title);
    const targetYear = year?.trim();
    const titleWithoutYear = title.replace(/\(\d{4}\)\s*$/, "").trim();
    const queryCandidates = Array.from(
      new Set(
        [
          targetYear ? `${title} ${targetYear}` : "",
          targetYear ? `${titleWithoutYear} ${targetYear}` : "",
          title,
          titleWithoutYear,
        ].filter(Boolean)
      )
    );

    const allResults: any[] = [];
    for (const query of queryCandidates) {
      const results = await searchMovies(query, 1);
      if (results.length > 0) {
        allResults.push(...results);
      }
    }

    if (!allResults.length) return null;

    const uniqueResults = Array.from(new Map(allResults.map((movie) => [movie.id, movie])).values());

    const scored = uniqueResults
      .map((movie) => {
        const movieTitle = normalizeTitle(movie.title || "");
        const movieYear = movie.release_date?.split("-")[0] || "";

        let score = 0;
        if (movieTitle === targetTitle) score += 100;
        else if (movieTitle.includes(targetTitle) || targetTitle.includes(movieTitle)) score += 50;

        if (targetYear) {
          if (movieYear === targetYear) {
            score += 1000;
          } else {
            score = -1;
          }
        }

        return { movie, score };
      })
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => b.score - a.score);

    if (targetYear) {
      return scored[0]?.movie || null;
    }

    return scored[0]?.movie || uniqueResults[0] || null;
  };

  const handleRatingsCsvUpload = async (file: File) => {
    if (!currentUser || !profileUser || !isOwnProfile) return;

    try {
      setRatingsImportError("");
      setRatingsImportSummary(null);
      setRatingsImportLoading(true);

      const csvText = await file.text();
      const rows = parseRatingsCsv(csvText);

      let imported = 0;
      let skipped = 0;

      for (const row of rows) {
        const title = row.name?.trim();
        const ratingValue = parseRatingValue(row.rating);

        if (!title || ratingValue === null) {
          skipped += 1;
          continue;
        }

        const match = await findBestMovieMatch(title, row.year);
        if (!match) {
          skipped += 1;
          continue;
        }

        const watchedDate = isValidDateString(row.date)
          ? row.date
          : new Date().toISOString().split("T")[0];

        await createMovieLog(
          currentUser.id,
          match.id,
          "movie",
          watchedDate,
          getReactionFromRating(ratingValue),
          "",
          undefined,
          undefined,
          true
        );

        imported += 1;
      }

      setRatingsImportSummary({
        totalRows: rows.length,
        imported,
        skipped,
      });

      const updatedStats = await getDetailedUserStats(profileUser.id, { ...dateRange, fresh: true });
      setStats(updatedStats);
    } catch (error) {
      console.error("CSV import failed:", error);
      setRatingsImportError(error instanceof Error ? error.message : "Failed to import CSV file.");
    } finally {
      setRatingsImportLoading(false);
    }
  };

  if (loading || !profileUser) {
    return null;
  }

  const dateFilterControl = <div className="relative flex shrink-0 items-center gap-2">
    {dateRangePreset !== "all" && <span className="hidden text-xs font-medium text-[#0e0d0b]/60 sm:inline">{dateRangePreset === "month" ? "This month" : dateRangePreset === "year" ? "This year" : customStartDate || customEndDate ? `${customStartDate || "Start"} – ${customEndDate || "Today"}` : "Custom range"}</span>}
    <button type="button" onClick={() => setDateFilterOpen((open) => !open)} aria-label="Filter watch dates" aria-expanded={dateFilterOpen} className={`inline-flex h-10 w-10 items-center justify-center rounded-full border !text-black transition ${dateRangePreset !== "all" || dateFilterOpen ? "border-[#ff7a1a] bg-[#ff7a1a]" : "border-[#f5f0de]/70 bg-[#f5f0de] hover:bg-white"}`}><Filter className="h-4 w-4 text-black" /></button>
    {dateFilterOpen && <div className="absolute right-0 top-12 z-40 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-white/10 bg-[#0e0d0b] p-3 text-[#f5f0de] shadow-[0_18px_45px_rgba(0,0,0,0.5)]">
      <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-bold text-[#f5f0de]">Watch dates</h3><button type="button" onClick={() => setDateFilterOpen(false)} aria-label="Close date filter" className="rounded-full p-1 text-[#f5f0de]/55 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button></div>
      <div className="space-y-1">
        {([ ["all", "All time"], ["month", "This month"], ["year", "This year"], ["custom", "Custom range"] ] as const).map(([value, label]) => (
          <button key={value} type="button" onClick={() => { setDateRangePreset(value); if (value !== "custom") setDateFilterOpen(false); }} aria-pressed={dateRangePreset === value} className={`block w-full rounded-lg px-3 py-2 text-left text-sm transition ${dateRangePreset === value ? "bg-[#ff7a1a] font-bold text-black" : "text-[#f5f0de]/75 hover:bg-white/5 hover:text-white"}`}>{label}</button>
        ))}
      </div>
      {dateRangePreset === "custom" && <div className="mt-3 grid grid-cols-2 gap-3 border-t border-white/10 pt-3">
        <label className="min-w-0 text-xs font-medium text-[#f5f0de]/65">From<input type="date" value={customStartDate} max={customEndDate || undefined} onChange={(event) => setCustomStartDate(event.target.value)} className="mt-1 block w-full rounded-lg border border-white/15 bg-black px-2 py-2 text-xs text-[#f5f0de] outline-none [color-scheme:dark] focus:border-[#ff7a1a]" /></label>
        <label className="min-w-0 text-xs font-medium text-[#f5f0de]/65">To<input type="date" value={customEndDate} min={customStartDate || undefined} onChange={(event) => setCustomEndDate(event.target.value)} className="mt-1 block w-full rounded-lg border border-white/15 bg-black px-2 py-2 text-xs text-[#f5f0de] outline-none [color-scheme:dark] focus:border-[#ff7a1a]" /></label>
      </div>}
      {invalidDateRange && <p className="mt-2 text-xs text-rose-300">The end date must be on or after the start date.</p>}
    </div>}
  </div>;

  return (
    <PageLayout user={currentUser} onSignOut={handleSignOut} headerAction="settings">
      {canAccessProfile ? (
    <div className="relative min-h-screen bg-transparent pb-16 text-[#f5f0de]">
      {/* Error banners for user-facing errors */}
      {profilePageError && (
        <div className="relative z-10 mx-auto mt-4 w-full max-w-7xl rounded-[1.25rem] border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-100 backdrop-blur">
          {profilePageError}
        </div>
      )}
      {displayListError && (
        <div className="relative z-10 mx-auto mt-4 w-full max-w-7xl rounded-[1.25rem] border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-100 backdrop-blur">
          {displayListError}
        </div>
      )}
      <div className="relative z-10 mx-auto w-full max-w-[768px] px-4 py-6 pb-[calc(8rem+env(safe-area-inset-bottom))] sm:px-6 sm:pb-12 lg:px-8">
        <div className="mb-5 flex items-center justify-between gap-3">
          <button
            onClick={() => router.push("/dashboard")}
            className="hidden items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-[#f5f0de] transition hover:bg-white/10 sm:inline-flex"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Home
          </button>
          <div ref={profileActionsMenuRef} className="relative ml-auto flex items-center gap-2">
            {!isOwnProfile && <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowProfileActionsMenu(false);
                  setShowNotificationPopover((prev) => !prev);
                }}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#f5f0de]/80 transition hover:bg-white/5 hover:text-[#f5f0de]"
                aria-label="Notification preferences"
                aria-expanded={showNotificationPopover}
              >
                <Bell className="h-4 w-4" />
              </button>

              {showNotificationPopover && (
                <div className="absolute right-0 top-12 z-30 w-[280px] border border-white/10 bg-[#111111] p-3 shadow-2xl">
                  <div className="divide-y divide-white/10">
                    <button
                      type="button"
                      onClick={() => void updateNotificationPreference("shareNotifications")}
                      disabled={notificationUpdateLoading}
                      className="flex w-full items-center justify-between gap-4 py-3 text-left disabled:opacity-60"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#f5f0de]">
                          {isOwnProfile ? "Share notifications" : `Share notifications for ${notificationTargetName}`}
                        </p>
                        <p className="text-xs text-white/45">
                          {isOwnProfile
                            ? "When someone shares with you."
                            : `When ${notificationTargetName} shares with you.`}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold uppercase tracking-[0.16em] ${
                          getNotificationToggleState("shareNotifications") ? "text-[#ff7a1a]" : "text-white/35"
                        }`}
                      >
                        {getNotificationToggleState("shareNotifications") ? "On" : "Off"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void updateNotificationPreference("logNotifications")}
                      disabled={notificationUpdateLoading}
                      className="flex w-full items-center justify-between gap-4 py-3 text-left disabled:opacity-60"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#f5f0de]">
                          {isOwnProfile ? "Log notifications" : `Log notifications for ${notificationTargetName}`}
                        </p>
                        <p className="text-xs text-white/45">
                          {isOwnProfile
                            ? "When someone posts a new log."
                            : `When ${notificationTargetName} posts a new log.`}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold uppercase tracking-[0.16em] ${
                          getNotificationToggleState("logNotifications") ? "text-[#ff7a1a]" : "text-white/35"
                        }`}
                      >
                        {getNotificationToggleState("logNotifications") ? "On" : "Off"}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>}

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowNotificationPopover(false);
                  setShowProfileActionsMenu((prev) => !prev);
                }}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#f5f0de]/80 transition hover:bg-white/5 hover:text-[#f5f0de]"
                aria-label="Profile actions"
                aria-expanded={showProfileActionsMenu}
              >
                <MoreVertical className="h-4 w-4" />
              </button>

              {showProfileActionsMenu && (
                <div className="absolute right-0 top-12 z-30 min-w-[200px] overflow-hidden rounded-2xl border border-white/10 bg-[#111111] p-2 shadow-2xl">
                  <button
                    type="button"
                    onClick={async () => {
                      await handleShareProfile();
                      setShowProfileActionsMenu(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-semibold text-[#f5f0de] transition hover:bg-white/5"
                  >
                    <Share2 className="h-4 w-4" />
                    Share profile
                  </button>
                  {!isOwnProfile && currentUser && <ReportMenu targetType="profile" targetId={profileUser.username} targetLabel={`@${profileUser.username} profile`} inlineAction onChooseReport={() => setShowProfileActionsMenu(false)} />}
                  {!isOwnProfile && currentUser && (
                    <button
                      type="button"
                      onClick={handleToggleBlockProfile}
                      className={`mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-semibold transition hover:bg-white/5 ${
                        isBlockingProfile ? "text-[#f5f0de]" : "text-rose-200"
                      }`}
                    >
                      <Ban className="h-4 w-4" />
                      {isBlockingProfile ? "Unblock user" : "Block user"}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

        </div>

        <section className="mx-auto mb-6 max-w-2xl px-2 text-center sm:mb-8 sm:px-4">
          <div className="flex flex-col items-center">
            {profileUser.avatar_url ? (
              <div
                className="h-28 w-28 overflow-hidden rounded-2xl shadow-sm ring-1 ring-white/10 sm:h-32 sm:w-32"
                style={{ backgroundColor: "#0a0a0a" }}
              >
                <div
                  className="h-full w-full"
                  style={{
                    transform: `scale(${profileUser.avatar_scale || 1})`,
                    transformOrigin: "center",
                  }}
                >
                  <img loading="lazy"
                    src={profileUser.avatar_url}
                    alt={profileUser.name}
                    className="h-full w-full object-cover"
                  />
                </div>
              </div>
            ) : (
              <div
                className="flex h-28 w-28 items-center justify-center overflow-hidden rounded-2xl bg-[#111111] text-4xl font-black text-[#f5f0de] ring-1 ring-white/10 sm:h-32 sm:w-32"
                style={{
                  transform: `scale(${profileUser.avatar_scale || 1})`,
                  transformOrigin: "center",
                }}
              >
                {profileUser.name.charAt(0).toUpperCase()}
              </div>
            )}

            <h1
              className="mt-4 text-3xl font-black tracking-tight text-[#f5f0de] sm:text-4xl"
              style={{ fontFamily: '"Bodoni Moda", "Playfair Display", "Times New Roman", serif' }}
            >
              {DOMPurify.sanitize(profileUser.name)}
            </h1>

            <p className="mt-1 text-sm font-semibold tracking-[0.18em] text-[#ffb36b]/90 sm:text-base">
              @{DOMPurify.sanitize(visibleUsername)}
            </p>

            <div className="mx-auto mt-2 flex w-full flex-wrap items-center justify-center gap-x-5 text-center text-sm sm:text-base">
              <button
                onClick={() => {
                  setFollowModalType("followers");
                  setFollowSearch("");
                  setIsFollowModalOpen(true);
                }}
                className="inline-flex items-baseline gap-1.5 px-1 py-1 font-medium text-white/60 transition hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff7a1a]"
              >
                <span className="font-bold tabular-nums text-[#f5f0de]">{formatCompactCount(followerCount)}</span>
                <span>followers</span>
              </button>
              <button
                onClick={() => {
                  setFollowModalType("following");
                  setFollowSearch("");
                  setIsFollowModalOpen(true);
                }}
                className="inline-flex items-baseline gap-1.5 px-1 py-1 font-medium text-white/60 transition hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff7a1a]"
              >
                <span className="font-bold tabular-nums text-[#f5f0de]">{formatCompactCount(followingCount)}</span>
                <span>following</span>
              </button>
            </div>

            <p className="mt-3 max-w-xl text-sm leading-6 text-[#f5f0de]/60 sm:text-base">
              {profileUser.bio ? DOMPurify.sanitize(profileUser.bio) : "Movie fan"}
            </p>

            <p className="mt-3 max-w-xl text-sm leading-6 text-[#f5f0de]/80 sm:text-base">
              <span className="font-semibold text-[#f5f0de]">Current Mood:</span>{" "}
              <span className="font-semibold text-[#ffb36b]">
                {DOMPurify.sanitize(currentlyIntoText)}
              </span>
            </p>

            <div className="mt-4 grid w-full grid-flow-col auto-cols-fr gap-2 sm:flex sm:flex-row sm:flex-wrap sm:items-center sm:justify-center">
              {!isOwnProfile && currentUser && (
                <div className="contents">
                  {hasBlockRelationship ? (
                    <div className="inline-flex w-full min-w-0 items-center justify-center rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-2 text-[11px] font-black text-rose-200 sm:w-auto sm:px-5 sm:py-2.5 sm:text-sm">
                      Blocked
                    </div>
                  ) : (
                    <button
                      onClick={handlePrimaryProfileFollowAction}
                      disabled={profileFollowActionLoading}
                      className={`inline-flex w-full min-w-0 items-center justify-center rounded-full px-2 py-2 text-[11px] font-black transition sm:w-auto sm:px-5 sm:py-2.5 sm:text-sm ${
                        profileFollowState === "following"
                          ? "border border-white/10 bg-white/5 text-[#f5f0de] hover:bg-white/10"
                          : profileFollowState === "follow-back"
                          ? "border border-[#ff7a1a] bg-[#ff7a1a] text-black hover:bg-[#ff8d33]"
                          : "border border-[#ff7a1a] bg-[#ff7a1a] text-black hover:bg-[#ff8d33]"
                      } disabled:cursor-not-allowed disabled:opacity-70`}
                    >
                      {profileFollowState === "following"
                        ? "Following"
                        : profileFollowState === "follow-back"
                          ? "Follow Back"
                          : "Follow"}
                    </button>
                  )}
                </div>
              )}

              {isOwnProfile ? (
                <>
                  <Link
                    href="/profile/edit"
                    className="inline-flex w-full min-w-0 items-center justify-center rounded-full border border-white/10 bg-white/5 px-2 py-2 text-[11px] font-black text-[#f5f0de] transition hover:bg-white/10 sm:w-auto sm:px-5 sm:py-2.5 sm:text-sm"
                  >
                    Edit Profile
                  </Link>
                  {hasStatsToShow && <button
                    type="button"
                    onClick={handleOpenCinemaCard}
                    className="inline-flex w-full min-w-0 items-center justify-center rounded-full border border-[#ff7a1a]/35 bg-[#ff7a1a]/10 px-2 py-2 text-[11px] font-black text-[#ffd7b0] transition hover:bg-[#ff7a1a]/16 sm:w-auto sm:px-5 sm:py-2.5 sm:text-sm"
                  >
                    Cinema Card
                  </button>}
                  <Link
                    href="/passport"
                    className="inline-flex w-full min-w-0 items-center justify-center rounded-full border border-[#ff7a1a]/35 bg-[#ff7a1a]/10 px-2 py-2 text-[11px] font-black text-[#ffd7b0] transition hover:bg-[#ff7a1a]/16 sm:w-auto sm:px-5 sm:py-2.5 sm:text-sm"
                  >
                    Cine Passport
                  </Link>
                </>
              ) : (
                <>
                  {canAccessProfile && !hasBlockRelationship && hasStatsToShow && (
                    <button
                      type="button"
                      onClick={handleOpenCinemaCard}
                      className="inline-flex w-full min-w-0 items-center justify-center rounded-full border border-[#ff7a1a]/35 bg-[#ff7a1a]/10 px-2 py-2 text-[11px] font-black text-[#ffd7b0] transition hover:bg-[#ff7a1a]/16 sm:w-auto sm:px-5 sm:py-2.5 sm:text-sm"
                    >
                      Cinema Card
                    </button>
                  )}
                  {canShowSharedMoviesLink && (
                    <Link
                      href={`/profile/${visibleUsername}/shared-movies`}
                      className="inline-flex w-full min-w-0 items-center justify-center rounded-full border border-white/10 bg-white/5 px-2 py-2 text-[11px] font-black text-[#f5f0de] transition hover:bg-white/10 sm:w-auto sm:px-5 sm:py-2.5 sm:text-sm"
                    >
                      Shared Movies
                    </Link>
                  )}
                </>
              )}
            </div>

          </div>
        </section>

        {(displayList || isOwnProfile) && canAccessLists && (
          <section className="mb-8 border-t border-white/10 pt-6">
            <div className="flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  {displayList && (
                    <>
                      <Link
                        href={`/lists/${displayList.id}`}
                        className={`${displayListTitleClass} block max-w-full whitespace-nowrap leading-tight text-[#f5f0de] transition hover:text-[#ffb36b]`}
                        style={{ ...displayListTitleStyle, fontFamily: '"Bodoni Moda", "Playfair Display", "Times New Roman", serif' }}
                      >
                        {displayList.name}
                      </Link>
                    </>
                  )}
                  {!displayList && isOwnProfile && displayListLoading && (
                    <p className="text-sm font-semibold text-white/50">Loading featured list…</p>
                  )}
                  {!displayList && isOwnProfile && !displayListLoading && (
                    <h2 className="text-2xl font-black text-[#f5f0de] sm:text-3xl">Featured list</h2>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {isOwnProfile && !displayListLoading && (
                    <div ref={displayListMenuRef} className="relative">
                      <button
                        type="button"
                        onClick={() => setDisplayListMenuOpen((prev) => !prev)}
                        className="rounded-lg border border-white/10 bg-white/5 p-2 text-[#f5f0de] transition hover:bg-white/10"
                        aria-label="Display list actions"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>

                      {displayListMenuOpen && (
                        <div className="absolute right-0 top-12 z-20 min-w-[190px] rounded-2xl border border-white/10 bg-[#111111] p-2 shadow-xl">
                          {displayList && (
                            <button
                              type="button"
                              onClick={handleClearDisplayList}
                              disabled={updatingDisplayList}
                              className="w-full rounded-xl px-3 py-2 text-left text-sm font-semibold text-[#f5f0de] transition hover:bg-white/5 disabled:opacity-50"
                            >
                              Remove list
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setDisplayListConnectOpen(true);
                              setDisplayListMenuOpen(false);
                            }}
                            className="w-full rounded-xl px-3 py-2 text-left text-sm font-semibold text-[#ffb36b] transition hover:bg-white/5"
                          >
                            {displayList ? "Connect other list" : "Connect list"}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {isOwnProfile && !displayListLoading && displayListConnectOpen && (
                <div className="space-y-3">
                  <p className="text-sm text-white/60">
                    {displayList
                      ? "Choose a list to feature on your profile."
                      : "Choose a list to feature on your profile."}
                  </p>

                  {ownerPublicListsLoading ? (
                    <p className="text-sm text-white/55">Loading your public lists...</p>
                  ) : ownerPublicLists.length > 0 ? (
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                      <select
                        title="Select an option"
                        value={selectedDisplayListId}
                        onChange={(e) => setSelectedDisplayListId(e.target.value)}
                        className="w-full rounded-full border border-white/10 bg-white/5 px-3 py-2 text-sm text-[#f5f0de] outline-none focus:ring-2 focus:ring-[#ff7a1a] sm:max-w-sm"
                      >
                        <option value="">Select a list</option>
                        {ownerPublicLists.map((list: any) => (
                          <option key={list.id} value={list.id}>
                            {list.name}
                          </option>
                        ))}
                      </select>

                      <button
                        onClick={handleConnectDisplayList}
                        disabled={!selectedDisplayListId || updatingDisplayList}
                        className="rounded-full bg-[#ff7a1a] px-4 py-2 text-sm font-black text-black transition hover:bg-[#ff8d33] disabled:opacity-50"
                      >
                        {updatingDisplayList ? "Connecting..." : displayList ? "Switch list" : "Connect list"}
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-sm text-white/55">You have no lists available to feature.</p>
                      <Link
                        href="/lists"
                        className="text-sm font-semibold text-[#ffb36b] hover:text-[#ff7a1a]"
                      >
                        Go to Lists
                      </Link>
                    </div>
                  )}
                </div>
              )}

        {displayList ? (
                displayList.items.length > 0 ? (
                  <div className="-mx-1 overflow-x-auto px-1 pb-2">
                    <div className="flex gap-3 sm:gap-4">
                      {displayList.items.slice(0, 10).map((item) => {
                        const title = item.content?.title || "Untitled";

                        return (
                          <Link
                            key={item.id}
                            href={item.content_type === "movie" ? `/movie/${item.content_id}` : `/tv/${item.content_id}`}
                            prefetch={false}
                            className="group w-[5.5rem] shrink-0 sm:w-[120px]"
                          >
                            <div className="relative overflow-hidden rounded-none border border-white/10 bg-white/5 shadow-sm transition duration-300 group-hover:-translate-y-1 group-hover:border-[#ff7a1a]/30 group-hover:bg-white/10">
                              {item.content?.poster_url ? (
                                <img loading="lazy"
                                  src={item.content.poster_url}
                                  alt={title}
                                  className="aspect-[2/3] w-full rounded-none object-cover"
                                />
                              ) : (
                                <div className="flex aspect-[2/3] w-full items-center justify-center bg-white/5 text-xs text-white/45">
                                  No poster
                                </div>
                              )}
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-white/55">This list has no movies yet.</p>
                )
              ) : null}
            </div>
          </section>
        )}

        <section className="mb-8 border-t border-white/10 pt-4">
          <div className="rounded-[18px] border border-[#ff7a1a]/25 bg-[#151515] p-[3px]">
            <AnimatedBackground
              key={activeTab === "logs" ? "legacy-logs" : "profile-tabs"}
              defaultValue={activeProfileTab}
              className="rounded-[14px] bg-[#ff7a1a]"
              transition={{
                ease: "easeInOut",
                duration: 0.2,
              }}
            >
              {canShowStatsTab && (
                <button
                  data-id="stats"
                  type="button"
                  onClick={() => setActiveTab("stats")}
                  className={`inline-flex min-h-[48px] flex-1 items-center justify-center rounded-[14px] px-4 py-3 text-sm font-semibold transition active:scale-[0.98] ${
                    activeProfileTab === "stats" ? "text-black" : "text-[#f5f0de]/70 hover:text-[#f5f0de]"
                  }`}
                >
                  Stats
                </button>
              )}
              {canAccessLists && (
                <button
                  data-id="lists"
                  type="button"
                  onClick={() => setActiveTab("lists")}
                  className={`inline-flex min-h-[48px] flex-1 items-center justify-center rounded-[14px] px-4 py-3 text-sm font-semibold transition active:scale-[0.98] ${
                    activeProfileTab === "lists" ? "text-black" : "text-[#f5f0de]/70 hover:text-[#f5f0de]"
                  }`}
                >
                  Lists
                </button>
              )}
              {isOwnProfile && (
                <button
                  data-id="honours"
                  type="button"
                  onClick={() => setActiveTab("honours")}
                  className={`inline-flex min-h-[48px] flex-1 items-center justify-center rounded-[14px] px-4 py-3 text-sm font-semibold transition active:scale-[0.98] ${
                    activeProfileTab === "honours" ? "text-black" : "text-[#f5f0de]/70 hover:text-[#f5f0de]"
                  }`}
                >
                  Honours
                </button>
              )}
            </AnimatedBackground>
          </div>
        </section>

        {isFollowModalOpen && (
          <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/75 px-3 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-20 backdrop-blur-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:pb-6">
            <button
              type="button"
              className="absolute inset-0 cursor-default"
              onClick={() => setIsFollowModalOpen(false)}
              aria-label="Close people list"
            />
            <div className="relative w-full max-w-3xl border-y border-white/10 bg-[#101010] text-white shadow-[0_24px_80px_rgba(0,0,0,0.65)] sm:border-x sm:border-x-white/10">
              <div className="relative p-4 sm:p-6">
                <div className="mb-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setIsFollowModalOpen(false)}
                    aria-label="Close people list"
                    className="inline-flex h-9 w-9 items-center justify-center text-white/60 transition hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mb-5 grid grid-cols-2 border-b border-white/10">
                  <button
                    type="button"
                    onClick={() => setFollowModalType("followers")}
                    className={`flex items-center justify-center border-b-2 px-4 py-3 text-center transition ${
                      followModalType === "followers"
                        ? "border-[#ff7a1a] text-white"
                        : "border-transparent text-white/55 hover:text-white"
                    }`}
                  >
                    <span className="flex flex-col items-center gap-1">
                      <span className="text-sm font-black">Followers</span>
                      <span className="text-xs font-black opacity-75">{followerCount}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFollowModalType("following")}
                    className={`flex items-center justify-center border-b-2 px-4 py-3 text-center transition ${
                      followModalType === "following"
                        ? "border-[#ff7a1a] text-white"
                        : "border-transparent text-white/55 hover:text-white"
                    }`}
                  >
                    <span className="flex flex-col items-center gap-1">
                      <span className="text-sm font-black">Following</span>
                      <span className="text-xs font-black opacity-75">{followingCount}</span>
                    </span>
                  </button>
                </div>

                <div className="mb-5">
                  <div className="flex items-center gap-3 rounded-lg bg-[#262626] px-3.5 text-white/55 transition focus-within:ring-1 focus-within:ring-white/25">
                    <Search aria-hidden="true" className="size-4 shrink-0" />
                    <input
                      value={followSearch}
                      onChange={(e) => setFollowSearch(e.target.value)}
                      placeholder={`Search ${followModalType}`}
                      className="h-10 min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/45"
                    />
                    {followSearch && (
                      <button type="button" onClick={() => setFollowSearch("")} aria-label="Clear search" className="shrink-0 p-1 text-xs font-semibold text-white/65 hover:text-white">
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                <div className="divide-y divide-white/10">
                  {followUsersLoading ? (
                    <div className="py-10 text-center text-sm text-white/55">
                      Loading people...
                    </div>
                  ) : shownUsers.length === 0 ? (
                    <div className="py-10 text-center text-sm text-white/55">
                      No users found.
                    </div>
                  ) : (
                    shownUsers.map((listedUser) => {
                      const isMenuOpen = openFollowMenuUserId === listedUser.id;
                      const myFollowToListedUser = getMyFollowRecordToUser(listedUser.id);
                      const followerToMe = getFollowerRecordToMe(listedUser.id);
                      const isFollowingListedUser = myFollowToListedUser?.status === "accepted";
                      const followsYou = !!followerToMe;
                      const rowFollowState: "follow" | "follow-back" | "following" = isFollowingListedUser
                        ? "following"
                        : followsYou
                          ? "follow-back"
                          : "follow";
                      const canShowActionMenu =
                        isOwnProfile &&
                        followModalType === "following" &&
                        myFollowToListedUser?.status === "accepted";
                      const canShowFollowerMenu =
                        isOwnProfile &&
                        followModalType === "followers" &&
                        followerToMe?.status === "accepted" &&
                        !isFollowingListedUser;

                      return (
                        <div
                          key={listedUser.id}
                          className="group flex items-center justify-between px-1 py-3.5 transition hover:bg-white/[0.04]"
                        >
                          <Link href={`/profile/${listedUser.username !== listedUser.id ? listedUser.username : listedUser.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                            {listedUser.avatar_url ? (
                              <img loading="lazy"
                                src={listedUser.avatar_url}
                                alt={listedUser.name}
                                className="h-10 w-10 rounded-full object-cover"
                              />
                            ) : (
                              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#f5f0de] text-sm font-semibold text-[#11100e]">
                                {getFollowListDisplayName(listedUser).charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="truncate text-sm font-semibold text-white group-hover:text-white">
                                  {getFollowListDisplayName(listedUser)}
                                </p>
                              </div>
                              {getDisplayUserHandle(listedUser, currentUser) ? (
                                <p className="truncate text-xs text-white/50">{getDisplayUserHandle(listedUser, currentUser)}</p>
                              ) : null}
                            </div>
                          </Link>

                          <div className="ml-3 flex items-center gap-2">
                            {rowFollowState === "following" ? (
                              <button
                                type="button"
                                onClick={() => openFollowRemovalPrompt("following", listedUser)}
                                disabled={followActionLoading === listedUser.id}
                                className="border border-white/20 px-3 py-1.5 text-xs font-semibold text-white transition hover:border-white/50 disabled:opacity-60"
                              >
                                {followActionLoading === listedUser.id ? "Updating..." : "Following"}
                              </button>
                            ) : rowFollowState === "follow-back" ? (
                              <button
                                type="button"
                                onClick={() => handleFollowBack(listedUser)}
                                disabled={followActionLoading === listedUser.id}
                                className="bg-[#ff7a1a] px-3 py-1.5 text-xs font-semibold text-black transition hover:bg-[#ff8b38]"
                              >
                                {followActionLoading === listedUser.id ? "Sending..." : "Follow Back"}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleFollowBack(listedUser)}
                                disabled={profileFollowActionLoading}
                                className="bg-[#ff7a1a] px-3 py-1.5 text-xs font-semibold text-black transition hover:bg-[#ff8b38]"
                              >
                                Follow
                              </button>
                            )}

                            {canShowFollowerMenu && (
                              <div className="relative">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenFollowMenuUserId((prev) => (prev === listedUser.id ? null : listedUser.id))
                                  }
                                  className="p-1 text-white/50 hover:text-white"
                                  aria-label="Open follower actions"
                                >
                                  <MoreVertical className="h-4 w-4" />
                                </button>

                                {isMenuOpen && (
                                  <div className="absolute right-0 top-8 z-20 min-w-[190px] border border-white/10 bg-[#181818] p-1 text-white shadow-lg">
                                    <button
                                      type="button"
                                      onClick={() => openFollowRemovalPrompt("follower", listedUser)}
                                      disabled={followActionLoading === listedUser.id}
                                      className="w-full px-3 py-2 text-left text-sm text-white hover:bg-white/5 disabled:opacity-60"
                                    >
                                      {followActionLoading === listedUser.id ? "Updating..." : "Remove as follower"}
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}

                            {canShowActionMenu && (
                              <div className="relative">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenFollowMenuUserId((prev) => (prev === listedUser.id ? null : listedUser.id))
                                  }
                                  className="p-1 text-white/50 hover:text-white"
                                  aria-label="Open follow actions"
                                >
                                  <MoreVertical className="h-4 w-4" />
                                </button>

                                {isMenuOpen && (
                                  <div className="absolute right-0 top-8 z-20 min-w-[170px] border border-white/10 bg-[#181818] p-1 text-white shadow-lg">
                                    <button
                                      type="button"
                                      onClick={() => openFollowRemovalPrompt("following", listedUser)}
                                      disabled={followActionLoading === listedUser.id}
                                      className="w-full px-3 py-2 text-left text-sm text-white hover:bg-white/5 disabled:opacity-60"
                                    >
                                      {followActionLoading === listedUser.id ? "Updating..." : "Remove as following"}
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        <MountOnFirstOpen open={isCinemaCardOpen}>
        <CinemaCardModal
          isOpen={isCinemaCardOpen}
          onClose={() => setIsCinemaCardOpen(false)}
          summary={cinemaCardSummary}
          loading={cinemaCardLoading}
          error={cinemaCardError}
        />
        </MountOnFirstOpen>
        {activeProfileTab === "stats" && canShowStatsTab && (
          <div className="space-y-6" aria-busy={statsLoading}>
            {!stats ? (
              <div><div className="mb-4 flex justify-end">{dateFilterControl}</div><div className="rounded-xl border border-white/10 bg-black p-6 text-sm text-white/55 sm:rounded-2xl">Loading stats...</div></div>
            ) : (
              <StatsInsights
                stats={stats}
                onStatClick={canAccessActivity ? handleStatDrillDown : undefined}
                onTasteClick={canAccessActivity ? handleTasteDrillDown : undefined}
                filterAction={dateFilterControl}
              />
            )}
          </div>
        )}

        {activeProfileTab === "logs" && canAccessActivity && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-black text-[#f5f0de]">Logs</h2>{dateFilterControl}</div>
            {profileLogsLoading && profileLogs.length === 0 ? (
              <div className="border border-white/10 bg-black p-6 text-sm text-white/55">
                Loading logs...
              </div>
            ) : visibleProfileLogs.length === 0 ? (
              <div className="border border-white/10 bg-black p-6 text-center text-sm text-white/55">
                No written logs yet.
              </div>
            ) : (
              <>
                {visibleProfileLogs.map((log) => (
                  <LogFeedCard
                    key={log.id}
                    log={log}
                    currentUser={currentUser}
                    engagement={profileLogsEngagement[log.id] ?? emptyLogEngagement}
                    onEngagementChange={(logId, patch) =>
                      setProfileLogsEngagement((current) => ({
                        ...current,
                        [logId]: { ...current[logId], ...patch } as LogEngagementSnapshot,
                      }))
                    }
                    onDeleted={(logId) => setProfileLogs((current) => current.filter((entry) => entry.id !== logId))}
                    onUpdated={(updated) =>
                      setProfileLogs((current) => current.map((entry) => (entry.id === updated.id ? updated : entry)))
                    }
                  />
                ))}
                {profileLogsHasMore && (
                  <button
                    type="button"
                    onClick={() => setProfileLogsLimit((current) => current + 10)}
                    disabled={profileLogsLoading}
                    className="w-full rounded-full border border-white/10 bg-white/5 py-3 text-sm font-semibold text-[#f5f0de] transition hover:bg-white/10 disabled:opacity-60"
                  >
                    {profileLogsLoading ? "Loading..." : "Load more"}
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {activeProfileTab === "lists" && profileUser && canAccessLists && (
          <section className="space-y-4">
            <div className="mb-4 flex items-end justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-[#f5f0de]">Lists</h2>
                <p className="text-sm text-white/55">
                  {profileUser.name}&apos;s lists
                </p>
              </div>
              <Link
                href="/lists"
                className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-[#f5f0de] transition hover:bg-white/10"
              >
                Open lists page
              </Link>
            </div>

            {listsLoading ? (
              <div className="border-b border-white/10 p-8 text-center text-sm text-white/55">
                Loading lists...
              </div>
            ) : profileLists.length === 0 ? (
              <div className="border-b border-white/10 p-8 text-center text-sm text-white/55">
                No lists yet.
              </div>
            ) : (
              <div className="space-y-4">
                {profileLists.map((list) => (
                  <ProfileListShelfCard
                    key={list.id}
                    list={list}
                    owner={profileUser}
                    covers={profileListCovers[list.id] || []}
                    itemCount={profileListCounts[list.id] || 0}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {activeProfileTab === "honours" && profileUser && isOwnProfile && (
          <HonoursPanel userId={profileUser.id} isOwnProfile={isOwnProfile} />
        )}

      </div>
      {/* Add extra whitespace at the bottom for visual comfort */}
      <div className="h-12 sm:h-20" />


      {isRatingsImportOpen && isOwnProfile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-3xl border border-white/10 bg-[#111111] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-black text-[#f5f0de]">Import Ratings CSV</h3>
              <button
                onClick={() => setIsRatingsImportOpen(false)}
                className="rounded-full border border-white/10 px-3 py-1 text-sm text-[#f5f0de] hover:bg-white/5"
              >
                Close
              </button>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-white/70">
              <p className="font-semibold text-[#f5f0de]">Expected CSV columns:</p>
              <p className="mt-1">Date, Name, Year, Rating (Letterboxd URI is ignored)</p>
              <p className="mt-2">Rating mapping:</p>
              <p>0-2.5 = Bad, 3-4 = Good, 4.5-5 = Masterpiece</p>
            </div>

            <div className="mt-4">
              <label className="flex cursor-pointer items-center justify-center rounded-2xl border border-dashed border-white/10 bg-white/5 px-4 py-10 text-center hover:bg-white/10">
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  disabled={ratingsImportLoading}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      handleRatingsCsvUpload(file);
                    }
                    e.currentTarget.value = "";
                  }}
                />
                <div>
                  {ratingsImportLoading ? (
                    <>
                      <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#ff7a1a]" />
                      <p className="mt-2 text-sm font-medium text-[#f5f0de]">Importing ratings...</p>
                    </>
                  ) : (
                    <>
                      <Upload className="mx-auto h-6 w-6 text-[#ff7a1a]" />
                      <p className="mt-2 text-sm font-medium text-[#f5f0de]">Click to upload ratings CSV file</p>
                    </>
                  )}
                </div>
              </label>
            </div>

            {ratingsImportError && (
              <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-100">
                {ratingsImportError}
              </div>
            )}

            {ratingsImportSummary && (
              <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
                Imported {ratingsImportSummary.imported} of {ratingsImportSummary.totalRows} rows.
                {" "}Skipped {ratingsImportSummary.skipped} rows.
              </div>
            )}
          </div>
        </div>
      )}

      {followRemovalPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]">
          <button
            type="button"
            className="absolute inset-0 cursor-default"
            aria-label="Close follow removal prompt"
            onClick={() => setFollowRemovalPrompt(null)}
          />
          <div role="dialog" aria-modal="true" aria-labelledby="follow-removal-title" className="relative w-full max-w-[400px] rounded-2xl border border-[#2f3336] bg-black p-5 text-white shadow-[0_16px_48px_rgba(0,0,0,0.55)] sm:p-6">
            <div className="mb-5 flex items-center gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#1d1f23] text-sm font-bold text-white/70">
                {followRemovalPrompt.user.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={followRemovalPrompt.user.avatar_url} alt="" className="h-full w-full object-cover" />
                ) : followRemovalPrompt.user.name.charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0">
                <h3 id="follow-removal-title" className="truncate text-base font-bold sm:text-lg">
                  {followRemovalPrompt.kind === "following" ? "Unfollow this account?" : "Remove this follower?"}
                </h3>
                <p className="truncate text-sm text-white/55">{followRemovalPrompt.user.name} · @{followRemovalPrompt.user.username}</p>
              </div>
            </div>
            <p className="mb-5 text-sm leading-5 text-white/65">
              {followRemovalPrompt.kind === "following"
                ? "Their posts will no longer appear in your following feed. They won’t be notified."
                : "They will no longer see your posts in their following feed. They won’t be notified."}
            </p>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFollowRemovalPrompt(null)}
                className="min-h-10 rounded-full border border-[#2f3336] bg-transparent px-4 text-sm font-bold text-white transition hover:bg-white/[0.06]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmFollowRemoval}
                disabled={
                  followActionLoading === followRemovalPrompt.user.id ||
                  profileFollowActionLoading
                }
                className="min-h-10 rounded-full bg-[#f5f0de] px-4 text-sm font-black text-black transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {followActionLoading === followRemovalPrompt.user.id || profileFollowActionLoading
                  ? "Removing..."
                  : "Remove"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
      ) : (
        <div className="relative z-10 mx-auto flex min-h-[60dvh] w-full max-w-3xl flex-col justify-center px-4 py-10 sm:px-6">
          <div className="mb-5 flex items-center justify-between gap-3">
            <button
              onClick={() => router.push("/dashboard")}
              className="hidden items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-[#f5f0de] transition hover:bg-white/10 sm:inline-flex"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Home
            </button>
          </div>
          <section className="rounded-[1.5rem] border border-white/10 bg-[#111111] p-6 text-center shadow-2xl sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#ffb36b]/75">Private profile</p>
            <h1 className="mt-3 text-3xl font-black text-[#f5f0de] sm:text-4xl">
              This profile is not visible right now.
            </h1>
            <p className="mt-3 text-sm leading-6 text-white/55 sm:text-base">
              The owner has limited who can view this profile, or you may be blocked.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/dashboard"
                className="rounded-full bg-[#ff7a1a] px-4 py-2 text-sm font-black text-black transition hover:bg-[#ff8d33]"
              >
                Go to Dashboard
              </Link>
              <button
                onClick={() => router.back()}
                className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-[#f5f0de] transition hover:bg-white/10"
              >
                Go Back
              </button>
            </div>
          </section>
        </div>
      )}
    </PageLayout>
  );
}

export default function ProfilePage() {
  return (
    <ErrorBoundary>
      <ProfilePageInner />
    </ErrorBoundary>
  );
}
