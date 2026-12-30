import {
  getUsernameValidationError,
  isUsernameAvailable,
  normalizeUsernameKey,
  syncUsernameIndex,
} from "@/lib/username-index";
import { User, MovieLog, Content, Follow } from "@/types";
import { getMovieDetails } from "./tmdb";
import { getShowDetails } from "./tvmaze";
import { getLogsForUser } from "./logs";
import { readBrowserCacheEntry } from "./browser-cache";
import { getAuthorizedListData } from "./authorized-list-data";
import { scheduleHonoursRecalculation } from "@/lib/honours-client";
import { createClient } from "@/lib/supabase/client";
import { getCountryCode } from "./passport";

export interface StatDistributionItem {
  label: string;
  count: number;
  percentage: number;
  imageUrl?: string | null;
}

export interface RatedStatItem {
  label: string;
  totalScore: number;
  titleCount: number;
  films: Array<{ title: string; rating: number; score: number }>;
}

export interface StatHighlightItem {
  title: string;
  contentId?: number;
  contentType?: "movie" | "tv";
  subtitle: string;
  value: string;
  posterUrl: string | null;
}

export interface DetailedUserStats {
  totalLogged: number;
  watchedCount: number;
  monthlyAverage: string;
  movieCount: number;
  tvCount: number;
  moviesWatchedThisMonth: number;
  movieCountThisMonth: number;
  tvCountThisMonth: number;
  estimatedWatchTimeMinutes: number;
  runtimeCoverage?: number;
  rewatchCount: number;
  theatreWatchCount: number;
  movieWatchCount: number;
  masterpieceCount: number;
  averageCount: number;
  goodCount: number;
  badCount: number;
  masterpiecePercentage: number;
  averagePercentage: number;
  goodPercentage: number;
  badPercentage: number;
  averageRating: number;
  mostCommonMood?: string;
  genreDistribution: StatDistributionItem[];
  topRatedGenres: RatedStatItem[];
  topRatedDirectors: RatedStatItem[];
  topRatedLeadActors: RatedStatItem[];
  averageMovieRuntimeMinutes: number | null;
  runtimeMovieCount: number;
  cinemaCardRatingScaleVersion: 3;
  topActors: StatDistributionItem[];
  topDirectors: StatDistributionItem[];
  topTvDirectors: StatDistributionItem[];
  topTvCreators: StatDistributionItem[];
  languageDistribution: StatDistributionItem[];
  passportCountryDistribution: StatDistributionItem[];
  passportLanguageDistribution: StatDistributionItem[];
  passportDecadeDistribution: StatDistributionItem[];
  passportReleaseYearDistribution: StatDistributionItem[];
  countriesExplored: number;
  languagesExplored: number;
  decadesExplored: number;
  releaseYearsExplored: number;
  worldMapCoveragePercentage: number;
  hiddenGemsCount: number;
  oldestMovieWatched: StatHighlightItem | null;
  recentlyWatched: (StatHighlightItem & { reaction: MovieLog["reaction"] }) | null;
  mostWatchedFilm: (StatHighlightItem & { watchCount: number }) | null;
  mostWatchedTvShow: (StatHighlightItem & { watchCount: number; director: string | null; directorLabel: string }) | null;
  mostWatchedTitle: (StatHighlightItem & { watchCount: number; contentType: "movie" | "tv"; contentId: number }) | null;
  newestReleaseWatched: StatHighlightItem | null;
  mostPopularMovieWatched: StatHighlightItem | null;
  leastPopularMovieWatched: StatHighlightItem | null;
  highestRatedMovieWatched: StatHighlightItem | null;
  lowestRatedMovieWatched: StatHighlightItem | null;
  ratingInsight: string;
}

export type FollowRecord = Follow & {
  createdAt?: string;
};

function normalizeFollowRecord(id: string, raw: Record<string, any>): FollowRecord {
  return {
    id,
    follower_id: raw.follower_id || "",
    following_id: raw.following_id || "",
    status: raw.status === "accepted" ? "accepted" : "pending",
    created_at: raw.created_at || raw.createdAt || new Date().toISOString(),
    createdAt: raw.createdAt || raw.created_at,
  };
}

async function getFollowRecordsByRelation(
  relationKey: "follower_id" | "following_id",
  userId: string
): Promise<FollowRecord[]> {
  try {
    const { data, error } = await createClient().from("follows").select("*").eq(relationKey, userId);
    if (error) throw error;
    return (data || []).map((follow) => normalizeFollowRecord(follow.id, follow));
  } catch (error) {
    console.warn("Could not load follow records:", error);
    return [];
  }
}

export async function getUserFollowRecords(userId: string): Promise<FollowRecord[]> {
  const [following, followers] = await Promise.all([
    getFollowRecordsByRelation("follower_id", userId),
    getFollowRecordsByRelation("following_id", userId),
  ]);

  const records = new Map<string, FollowRecord>();
  for (const follow of [...following, ...followers]) {
    records.set(follow.id, follow);
  }

  return Array.from(records.values());
}

async function getAcceptedFollowCountByRelation(
  relationKey: "follower_id" | "following_id",
  userId: string
): Promise<number> {
  const records = await getFollowRecordsByRelation(relationKey, userId);
  return records.filter((follow) => follow.status === "accepted").length;
}

function createDistribution(
  counts: Record<string, number>,
  limit = 5,
  imageUrls?: Record<string, string | null>
): StatDistributionItem[] {
  const entries = Object.entries(counts).sort(([, a], [, b]) => b - a);
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  if (total <= 0) return [];

  return entries
    .slice(0, limit)
    .map(([label, count]) => ({
      label,
      count,
      percentage: Math.round((count / total) * 100),
      imageUrl: imageUrls?.[label] || null,
    }));
}

function createRatedDistribution(
  counts: Map<string, { total: number; titleCount: number; films: Array<{ title: string; rating: number; score: number }> }>
): RatedStatItem[] {
  return [...counts.entries()]
    .map(([label, value]) => ({
      label,
      totalScore: value.total,
      titleCount: value.titleCount,
      films: value.films.slice().sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)),
    }))
    .sort((a, b) => b.totalScore - a.totalScore || a.label.localeCompare(b.label));
}

function formatLanguageName(value: string | null | undefined): string {
  const trimmed = (value || "").trim();
  if (!trimmed || /^\d+$/.test(trimmed)) return "Unknown";

  if (trimmed.length <= 3 && /^[a-z]{2,3}$/i.test(trimmed) && typeof Intl !== "undefined" && "DisplayNames" in Intl) {
    try {
      const displayNames = new Intl.DisplayNames(["en"], { type: "language" });
      return displayNames.of(trimmed.toLowerCase()) || trimmed.toUpperCase();
    } catch {
      return trimmed.toUpperCase();
    }
  }

  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function formatCountryName(value: string | null | undefined): string {
  const trimmed = (value || "").trim();
  if (!trimmed) return "Unknown";

  const countryCode = trimmed.length === 2 && /^[a-z]{2}$/i.test(trimmed)
    ? trimmed.toUpperCase()
    : getCountryCode(trimmed);
  if (countryCode && typeof Intl !== "undefined" && "DisplayNames" in Intl) {
    try {
      const displayNames = new Intl.DisplayNames(["en"], { type: "region" });
      return displayNames.of(countryCode) || countryCode;
    } catch {
      return countryCode;
    }
  }

  return trimmed;
}

function getReleaseYear(value: string | null | undefined): number | null {
  const year = Number(String(value || "").slice(0, 4));
  return Number.isFinite(year) && year > 1800 ? year : null;
}

function getDecadeLabel(year: number | null): string | null {
  if (!year) return null;
  return `${Math.floor(year / 10) * 10}s`;
}

function createHighlightItem(
  content: Content,
  subtitle: string,
  value: string
): StatHighlightItem {
  return {
    title: content.title || (content as any).name || "Unknown title",
    subtitle,
    value,
    posterUrl: content.poster_url || null,
  };
}

function getRatingInsight(
  masterpiecePercentage: number,
  averagePercentage: number,
  goodPercentage: number,
  badPercentage: number,
  watchedCount: number
): string {
  if (watchedCount === 0) {
    return "Log a few films to reveal your rating personality.";
  }

  if (masterpiecePercentage >= 35 && badPercentage <= 15) {
    return "You are very selective with your masterpiece ratings.";
  }

  if (badPercentage >= 35) {
    return "You are a tough critic and do not hand out easy approval.";
  }

  if (averagePercentage >= 35) {
    return "You often land in the middle, which gives your ratings a balanced feel.";
  }

  if (goodPercentage >= 60) {
    return "You rate most movies as good, so you enjoy content pretty easily.";
  }

  if (masterpiecePercentage <= 10 && goodPercentage >= 45) {
    return "You reserve masterpiece ratings for rare standouts.";
  }

  const spread = Math.max(masterpiecePercentage, goodPercentage, badPercentage) - Math.min(masterpiecePercentage, goodPercentage, badPercentage);
  if (spread <= 20) {
    return "You rate across a wide range and keep a balanced scale.";
  }

  return "Your ratings lean strongly in one direction, which makes your taste feel decisive.";
}

export function getReactionAverageLabel({
  watchedCount,
  masterpieceCount,
  averageCount,
  goodCount,
  badCount,
}: Pick<
  DetailedUserStats,
  "watchedCount" | "masterpieceCount" | "averageCount" | "goodCount" | "badCount"
>): string {
  if (watchedCount <= 0) {
    return "No ratings yet";
  }

  const weightedAverage =
    (badCount * 0 + goodCount * 1 + averageCount * 1.5 + masterpieceCount * 2) / watchedCount;

  if (weightedAverage < 0.5) return "Bad";
  if (weightedAverage < 1.25) return "Good";
  if (weightedAverage < 1.75) return "Average";
  return "Masterpiece";
}

async function getMovieLogsForUser(userId: string): Promise<MovieLog[]> {
  const { data, error } = await createClient().from("movie_logs").select("*").eq("user_id", userId);
  if (error) throw error;
  return (data || []) as MovieLog[];
}

/**
 * Get user profile by ID
 */
export async function getUserProfile(userId: string): Promise<User | null> {
  try {
    const { data: userData, error } = await createClient().from("user_profiles").select("*").eq("id", userId).maybeSingle();
    if (error) throw error;
    if (!userData) return null;
    return {
      id: userData.id,
      username: userData.username || "",
      name: userData.name || "",
      avatar_url: userData.avatar_url || null,
      avatar_scale: typeof userData.avatar_scale === "number" ? userData.avatar_scale : 1,
      created_at: userData.created_at || new Date().toISOString(),
      bio: userData.bio || "",
      display_list_id: userData.display_list_id || undefined,
    };
  } catch (error) {
    console.error("Error fetching user profile:", error);
    return null;
  }
}

/**
 * Get user by username
 */
export async function getUserByUsername(username: string): Promise<User | null> {
  try {
    const normalizedUsername = username.trim().replace(/^@/, "").toLowerCase();
    if (!normalizedUsername) return null;

    const supabase = createClient();
    const { data: byName, error: nameError } = await supabase.from("user_profiles").select("*").ilike("username", normalizedUsername).maybeSingle();
    if (nameError) throw nameError;
    let userData = byName;
    if (!userData && /^[0-9a-f-]{36}$/i.test(normalizedUsername)) {
      const { data: byId, error: idError } = await supabase.from("user_profiles").select("*").eq("id", normalizedUsername).maybeSingle();
      if (idError) throw idError;
      userData = byId;
    }
    if (!userData) return null;

    return {
      id: userData.id,
      username: userData.username,
      name: userData.name,
      avatar_url: userData.avatar_url || null,
      avatar_scale: typeof userData.avatar_scale === "number" ? userData.avatar_scale : 1,
      created_at: userData.created_at || new Date().toISOString(),
      bio: userData.bio || "",
      display_list_id: userData.display_list_id || undefined,
      mood_tags: userData.mood_tags || [],
      mood_tags_updated_at: userData.mood_tags_updated_at,
    };
  } catch (error) {
    console.error("Error fetching user by username:", error);
    return null;
  }
}

/**
 * Get user stats
 */
export async function getUserStats(userId: string): Promise<{
  totalLogged: number;
  movieCount: number;
  tvCount: number;
  masterpieceCount: number;
  averageCount: number;
  goodCount: number;
  badCount: number;
  averageRating: number;
  mostCommonMood?: string;
  totalFriends: number;
}> {
  try {
    const userLogs = await getMovieLogsForUser(userId);

    let totalLogged = 0;
    let movieCount = 0;
    let tvCount = 0;
    let masterpieceCount = 0;
    let averageCount = 0;
    let goodCount = 0;
    let badCount = 0;
    const moodCounts: Record<string, number> = {};
    let ratingTotal = 0;

    totalLogged = userLogs.length;

    userLogs.forEach((log: any) => {
      if (log.content_type === "tv") tvCount++;
      else movieCount++;

      if (log.reaction === 2) masterpieceCount++;
      else if (log.reaction === 1.5) averageCount++;
      else if (log.reaction === 1) goodCount++;
      else if (log.reaction === 0) badCount++;

      const ratingValue = Number(log.rating);
      if (Number.isFinite(ratingValue) && ratingValue > 0) {
        ratingTotal += ratingValue;
      }

      if (log.mood) {
        moodCounts[log.mood] = (moodCounts[log.mood] || 0) + 1;
      }
    });

    // Get most common mood
    const mostCommonMood = Object.entries(moodCounts).sort(([, a], [, b]) => b - a)[0]?.[0];

    const [followersCount, followingCount] = await Promise.all([
      getAcceptedFollowCountByRelation("following_id", userId),
      getAcceptedFollowCountByRelation("follower_id", userId),
    ]);

    return {
      totalLogged,
      movieCount,
      tvCount,
      masterpieceCount,
      averageCount,
      goodCount,
      badCount,
      averageRating: totalLogged > 0 ? ratingTotal / totalLogged : 0,
      mostCommonMood,
      totalFriends: followersCount + followingCount,
    };
  } catch (error) {
    console.error("Error calculating user stats:", error);
    return {
      totalLogged: 0,
      movieCount: 0,
      tvCount: 0,
      masterpieceCount: 0,
      averageCount: 0,
      goodCount: 0,
      badCount: 0,
      averageRating: 0,
      totalFriends: 0,
    };
  }
}

type DetailedStatsSource = { logs: MovieLog[]; sharedDetails: Record<string, Content> | null };
const detailedStatsSourceCache = new Map<string, { expiresAt: number; promise: Promise<DetailedStatsSource> }>();

function getDetailedStatsSource(userId: string, fresh = false): Promise<DetailedStatsSource> {
  const cached = detailedStatsSourceCache.get(userId);
  if (!fresh && cached && cached.expiresAt > Date.now()) return cached.promise;

  const promise = Promise.all([
    fresh
      ? createClient().from("movie_logs").select("*").eq("user_id", userId).order("watched_date", { ascending: false })
        .then(({ data, error }) => {
          if (error) throw error;
          return (data || []).map((log) => ({ ...log, watched_date: log.watched_date ?? "" })) as MovieLog[];
        })
      : getLogsForUser(userId),
    createClient().from("watched_movies_meta").select("story_details").eq("user_id", userId).maybeSingle()
      .then(({ data, error }) => error ? null : (data?.story_details || {}) as Record<string, Content>),
  ]).then(([logs, sharedDetails]) => ({ logs, sharedDetails }));
  detailedStatsSourceCache.set(userId, { expiresAt: Date.now() + 5 * 60 * 1000, promise });
  promise.catch(() => detailedStatsSourceCache.delete(userId));
  return promise;
}

async function mapWithConcurrency<T>(items: T[], concurrency: number, mapper: (item: T) => Promise<void>) {
  let nextIndex = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const item = items[nextIndex++];
      await mapper(item);
    }
  }));
}

function needsStatsMetadata(content: Content | null): boolean {
  if (!content) return true;
  const details = content as Content & {
    cast_details?: Array<{ name?: string | null }>;
    crew_details?: Array<{ name?: string | null; job?: string | null }>;
  };
  const hasActors = Boolean(content.actors?.length || details.cast_details?.some((person) => person.name?.trim()));
  const hasDirector = Boolean(content.director?.trim() || details.crew_details?.some((person) => person.job === "Director" && person.name?.trim()));
  return !content.genres?.length || !hasActors || !hasDirector || !content.language || !(Number(content.runtime) > 0);
}

export async function getDetailedUserStats(
  userId: string,
  options: { startDate?: string; endDate?: string; fresh?: boolean } = {}
): Promise<DetailedUserStats> {
  try {
    let snapshotRevision: number | null = null;
    const localDay = new Date().toLocaleDateString("en-CA");
    const isAllTime = !options.startDate && !options.endDate;
    const { data: { session } } = await createClient().auth.getSession();
    if (isAllTime && session?.user.id === userId) {
      const { data, error } = await createClient().rpc("read_own_profile_stats");
      if (!error && data) {
        snapshotRevision = data.revision;
        const cachedStats = data.payload?.stats as Partial<DetailedUserStats> | undefined;
        const hasCinemaCardStats = Array.isArray(cachedStats?.topRatedGenres) &&
          Array.isArray(cachedStats?.topRatedDirectors) &&
          Array.isArray(cachedStats?.topRatedLeadActors) &&
          [cachedStats.topRatedGenres, cachedStats.topRatedDirectors, cachedStats.topRatedLeadActors]
            .every((items) => items.every((item) => Array.isArray(item.films))) &&
          Object.prototype.hasOwnProperty.call(cachedStats, "averageMovieRuntimeMinutes") &&
          typeof cachedStats.runtimeMovieCount === "number" &&
          cachedStats.cinemaCardRatingScaleVersion === 3;
        if (!options.fresh && data.payload?.day === localDay && cachedStats && hasCinemaCardStats) return cachedStats as DetailedUserStats;
      }
    }
    const { logs: userLogs, sharedDetails } = await getDetailedStatsSource(userId, options.fresh || snapshotRevision !== null);

    let totalLogged = 0;
    let watchedCount = 0;
    let movieCount = 0;
    let tvCount = 0;
    let movieCountThisMonth = 0;
    let tvCountThisMonth = 0;
    let moviesWatchedThisMonth = 0;
    let estimatedWatchTimeMinutes = 0;
    let runtimeCoverage = 0;
    let rewatchCount = 0;
    let theatreWatchCount = 0;
    let movieWatchCount = 0;
    let masterpieceCount = 0;
    let averageCount = 0;
    let goodCount = 0;
    let badCount = 0;
    const moodCounts: Record<string, number> = {};
    let ratingTotal = 0;
    let ratingCount = 0;
    const genreCounts: Record<string, number> = {};
    const actorCounts: Record<string, number> = {};
    const actorImageUrls: Record<string, string | null> = {};
    const directorCounts: Record<string, number> = {};
    const directorImageUrls: Record<string, string | null> = {};
    const tvDirectorCounts: Record<string, number> = {};
    const tvDirectorImageUrls: Record<string, string | null> = {};
    const tvCreatorCounts: Record<string, number> = {};
    const tvCreatorImageUrls: Record<string, string | null> = {};
    const languageCounts: Record<string, number> = {};
    const countryCounts: Record<string, number> = {};
    const movieLanguageCounts: Record<string, number> = {};
    const decadeCounts: Record<string, number> = {};
    const releaseYearCounts: Record<string, number> = {};

    const watchedLogs = userLogs.filter((log) =>
      !log.watch_later && Boolean(log.watched_date) &&
      (!options.startDate || log.watched_date >= options.startDate) &&
      (!options.endDate || log.watched_date <= options.endDate)
    );
    watchedCount = watchedLogs.length;
    totalLogged = watchedCount;
    const uniqueMovieIds = new Set<number>();
    const uniqueShowIds = new Set<number>();

    const titlesByMonth = new Map<string, Set<string>>();
    let firstWatchedMonth: Date | null = null;
    for (const log of watchedLogs) {
      const monthKey = log.watched_date.slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(monthKey)) continue;
      const titles = titlesByMonth.get(monthKey) || new Set<string>();
      titles.add(`${log.content_type}-${log.content_id}`);
      titlesByMonth.set(monthKey, titles);
      const watchedDate = new Date(`${log.watched_date}T00:00:00`);
      if (Number.isFinite(watchedDate.getTime()) && watchedDate.getTime() <= Date.now() && (!firstWatchedMonth || watchedDate < firstWatchedMonth)) firstWatchedMonth = watchedDate;
    }
    const now = new Date();
    const trackingMonths = firstWatchedMonth
      ? Math.max(1, (now.getFullYear() - firstWatchedMonth.getFullYear()) * 12 + now.getMonth() - firstWatchedMonth.getMonth() + 1)
      : 0;
    const monthlyTitleTotal = [...titlesByMonth.values()].reduce((total, titles) => total + titles.size, 0);
    const monthlyAverage = trackingMonths > 0 ? (monthlyTitleTotal / trackingMonths).toFixed(1) : "0.0";

    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

    const duplicateCounts = new Map<string, number>();
    const countryCountedTitleIds = new Set<string>();
    const hiddenGemMovieIds = new Set<number>();
    let oldestMovieWatched: StatHighlightItem | null = null;
    let newestReleaseWatched: StatHighlightItem | null = null;
    let mostPopularMovieWatched: StatHighlightItem | null = null;
    let leastPopularMovieWatched: StatHighlightItem | null = null;
    let highestRatedMovieWatched: StatHighlightItem | null = null;
    let lowestRatedMovieWatched: StatHighlightItem | null = null;
    let oldestMovieYear: number | null = null;
    let newestMovieYear: number | null = null;
    let mostPopularScore: number | null = null;
    let leastPopularScore: number | null = null;
    let highestRatedScore: number | null = null;
    let lowestRatedScore: number | null = null;

    const contentByKey = new Map<string, Content | null>();
    const logsByKey = new Map<string, MovieLog>();
    watchedLogs.forEach((log) => {
      const key = `${log.content_type}-${log.content_id}`;
      if (!logsByKey.has(key)) logsByKey.set(key, log);
      if (!contentByKey.has(key)) {
        const cachedDetailsKey = log.content_type === "tv"
          ? `tv:show-details:v2:${log.content_id}`
          : `tmdb:movie-details:v2:${log.content_id}`;
        const stored = sharedDetails?.[`${log.content_type}_${log.content_id}`] || null;
        const cached = readBrowserCacheEntry<Content>(cachedDetailsKey)?.value ?? null;
        contentByKey.set(key, stored || cached);
      }
    });

    // Other people’s watched_movies_meta is private, so their public profile
    // stats must enrich missing title data from the existing public TMDB/TV cache.
    // Details helpers persist results in the browser and deduplicate in-flight calls.
    const keysNeedingMetadata = Array.from(contentByKey.entries())
      .filter(([, content]) => needsStatsMetadata(content))
      .map(([key]) => key);
    await mapWithConcurrency(keysNeedingMetadata, 4, async (key) => {
      const log = logsByKey.get(key);
      if (!log) return;
      try {
        const details = log.content_type === "tv"
          ? await getShowDetails(log.content_id)
          : await getMovieDetails(log.content_id);
        if (details) contentByKey.set(key, details as unknown as Content);
      } catch {
        // Counts and ratings still render when public catalog metadata is unavailable.
      }
    });

    const contentEntries = watchedLogs.map((log) => ({
      log,
      content: contentByKey.get(`${log.content_type}-${log.content_id}`) ?? null,
    }));

    const uniqueMovieEntries = new Map<string, (typeof contentEntries)[number]>();
    const latestRatedMovieEntries = new Map<string, (typeof contentEntries)[number]>();
    for (const entry of contentEntries) {
      if (entry.log.content_type !== "movie") continue;
      const titleKey = `${entry.log.content_type}-${entry.log.content_id}`;
      if (!uniqueMovieEntries.has(titleKey)) uniqueMovieEntries.set(titleKey, entry);
      if (entry.log.reaction === null) continue;
      const current = latestRatedMovieEntries.get(titleKey);
      if (!current || entry.log.watched_date > current.log.watched_date ||
        (entry.log.watched_date === current.log.watched_date && entry.log.created_at > current.log.created_at)) {
        latestRatedMovieEntries.set(titleKey, entry);
      }
    }

    const ratedGenreCounts = new Map<string, { total: number; titleCount: number; films: Array<{ title: string; rating: number; score: number }> }>();
    const ratedDirectorCounts = new Map<string, { total: number; titleCount: number; films: Array<{ title: string; rating: number; score: number }> }>();
    const ratedLeadActorCounts = new Map<string, { total: number; titleCount: number; films: Array<{ title: string; rating: number; score: number }> }>();
    const addRatedTitle = (
      counts: Map<string, { total: number; titleCount: number; films: Array<{ title: string; rating: number; score: number }> }>,
      label: string,
      title: string,
      score: number,
      reaction: number
    ) => {
      const current = counts.get(label) || { total: 0, titleCount: 0, films: [] };
      current.total += score;
      current.titleCount += 1;
      current.films.push({ title, rating: reaction, score });
      counts.set(label, current);
    };
    for (const entry of latestRatedMovieEntries.values()) {
      if (!entry.content || entry.log.reaction === null) continue;
      const reaction = entry.log.reaction;
      const score = reaction === 1.5 ? 1 : reaction === 1 ? 1.5 : reaction;
      const title = entry.log.content_summary?.title || entry.log.title_snapshot || entry.content.title || "Unknown film";
      for (const genre of new Set((entry.content.genres || []).map((value) => value.trim()).filter(Boolean))) {
        addRatedTitle(ratedGenreCounts, genre, title, score, reaction);
      }

      const crew = ((entry.content as Content & { crew_details?: Array<{ name?: string | null; job?: string | null }> }).crew_details || []);
      const directors = new Set([
        entry.content.director?.trim(),
        ...crew.filter((person) => person.job?.toLowerCase() === "director").map((person) => person.name?.trim()),
      ].filter((name): name is string => Boolean(name)));
      directors.forEach((director) => addRatedTitle(ratedDirectorCounts, director, title, score, reaction));

      const cast = ((entry.content as Content & { cast_details?: Array<{ name?: string | null }> }).cast_details || []);
      const leadActor = cast[0]?.name?.trim() || entry.content.actors?.[0]?.trim();
      if (leadActor) addRatedTitle(ratedLeadActorCounts, leadActor, title, score, reaction);
    }
    const movieRuntimes = [...uniqueMovieEntries.values()]
      .map(({ content }) => Number(content?.runtime))
      .filter((runtime) => Number.isFinite(runtime) && runtime > 0);
    const runtimeMovieCount = movieRuntimes.length;
    const averageMovieRuntimeMinutes = runtimeMovieCount
      ? Math.round(movieRuntimes.reduce((total, runtime) => total + runtime, 0) / runtimeMovieCount)
      : null;
    const topRatedGenres = createRatedDistribution(ratedGenreCounts);
    const topRatedDirectors = createRatedDistribution(ratedDirectorCounts);
    const topRatedLeadActors = createRatedDistribution(ratedLeadActorCounts);

    const recentEntry = contentEntries.slice().sort((a, b) =>
      b.log.watched_date.localeCompare(a.log.watched_date) || b.log.created_at.localeCompare(a.log.created_at)
    )[0];
    const recentlyWatched: DetailedUserStats["recentlyWatched"] = recentEntry ? {
      contentId: recentEntry.log.content_id,
      contentType: recentEntry.log.content_type,
      title: recentEntry.log.content_summary?.title || recentEntry.log.title_snapshot || recentEntry.content?.title || (recentEntry.content as any)?.name || "Your latest watch",
      subtitle: recentEntry.log.content_type === "tv" ? "TV" : "Movie",
      value: recentEntry.log.watched_date,
      posterUrl: recentEntry.log.content_summary?.poster_url || recentEntry.log.poster_url_snapshot || recentEntry.content?.poster_url || null,
      reaction: recentEntry.log.reaction,
    } : null;

    const filmWatchCounts = new Map<number, number>();
    watchedLogs.forEach((log) => {
      if (log.content_type === "movie") filmWatchCounts.set(log.content_id, (filmWatchCounts.get(log.content_id) || 0) + 1);
    });
    const mostWatchedFilmEntry = contentEntries
      .filter(({ log }) => log.content_type === "movie")
      .sort((a, b) => (filmWatchCounts.get(b.log.content_id) || 0) - (filmWatchCounts.get(a.log.content_id) || 0) || b.log.watched_date.localeCompare(a.log.watched_date))[0];
    const mostWatchedFilm = mostWatchedFilmEntry ? {
      title: mostWatchedFilmEntry.log.content_summary?.title || mostWatchedFilmEntry.log.title_snapshot || mostWatchedFilmEntry.content?.title || (mostWatchedFilmEntry.content as any)?.name || "Most watched film",
      subtitle: "Most watched film",
      value: `${filmWatchCounts.get(mostWatchedFilmEntry.log.content_id)} ${filmWatchCounts.get(mostWatchedFilmEntry.log.content_id) === 1 ? "watch" : "watches"}`,
      posterUrl: mostWatchedFilmEntry.log.content_summary?.poster_url || mostWatchedFilmEntry.log.poster_url_snapshot || mostWatchedFilmEntry.content?.poster_url || null,
      watchCount: filmWatchCounts.get(mostWatchedFilmEntry.log.content_id) || 0,
    } : null;

    const tvWatchCounts = new Map<number, number>();
    watchedLogs.forEach((log) => {
      if (log.content_type === "tv") tvWatchCounts.set(log.content_id, (tvWatchCounts.get(log.content_id) || 0) + 1);
    });
    const mostWatchedTvEntry = contentEntries
      .filter(({ log }) => log.content_type === "tv")
      .sort((a, b) => (tvWatchCounts.get(b.log.content_id) || 0) - (tvWatchCounts.get(a.log.content_id) || 0) || b.log.watched_date.localeCompare(a.log.watched_date))[0];
    const mostWatchedTvShow = mostWatchedTvEntry ? (() => {
      const crew = ((mostWatchedTvEntry.content as any)?.crew_details || []) as Array<{ name?: string; job?: string }>;
      const director = crew.find((person) => person.job?.toLowerCase() === "director")?.name || mostWatchedTvEntry.content?.director || null;
      const creator = crew.find((person) => person.job?.toLowerCase() === "creator")?.name || null;
      return {
      title: mostWatchedTvEntry.log.content_summary?.title || mostWatchedTvEntry.log.title_snapshot || mostWatchedTvEntry.content?.title || (mostWatchedTvEntry.content as any)?.name || "Most watched TV show",
      subtitle: "Most watched TV show",
      value: `${tvWatchCounts.get(mostWatchedTvEntry.log.content_id)} ${tvWatchCounts.get(mostWatchedTvEntry.log.content_id) === 1 ? "watch" : "watches"}`,
      posterUrl: mostWatchedTvEntry.log.content_summary?.poster_url || mostWatchedTvEntry.log.poster_url_snapshot || mostWatchedTvEntry.content?.poster_url || null,
      watchCount: tvWatchCounts.get(mostWatchedTvEntry.log.content_id) || 0,
      director: director || creator,
      directorLabel: director ? "Director" : "Creator",
      };
    })() : null;

    const titleWatchCounts = new Map<string, number>();
    watchedLogs.forEach((log) => {
      const key = `${log.content_type}-${log.content_id}`;
      titleWatchCounts.set(key, (titleWatchCounts.get(key) || 0) + 1);
    });
    const mostWatchedTitleEntry = contentEntries.slice().sort((a, b) => {
      const aKey = `${a.log.content_type}-${a.log.content_id}`;
      const bKey = `${b.log.content_type}-${b.log.content_id}`;
      return (titleWatchCounts.get(bKey) || 0) - (titleWatchCounts.get(aKey) || 0) || b.log.watched_date.localeCompare(a.log.watched_date);
    })[0];
    const mostWatchedTitle = mostWatchedTitleEntry ? {
      title: mostWatchedTitleEntry.log.content_summary?.title || mostWatchedTitleEntry.log.title_snapshot || mostWatchedTitleEntry.content?.title || (mostWatchedTitleEntry.content as any)?.name || "Most watched title",
      subtitle: mostWatchedTitleEntry.log.content_type === "tv" ? "TV" : "Movie",
      value: "",
      posterUrl: mostWatchedTitleEntry.log.content_summary?.poster_url || mostWatchedTitleEntry.log.poster_url_snapshot || mostWatchedTitleEntry.content?.poster_url || null,
      watchCount: titleWatchCounts.get(`${mostWatchedTitleEntry.log.content_type}-${mostWatchedTitleEntry.log.content_id}`) || 0,
      contentType: mostWatchedTitleEntry.log.content_type,
      contentId: mostWatchedTitleEntry.log.content_id,
    } as const : null;

    for (const { log, content } of contentEntries) {
      const key = `${log.content_type}-${log.content_id}`;
      duplicateCounts.set(key, (duplicateCounts.get(key) || 0) + 1);

      const countriesContent = content as Content & {
        country?: string | null;
        countries?: Array<string | { name?: string | null; iso_3166_1?: string | null }> | null;
        production_countries?: Array<string | { name?: string | null; iso_3166_1?: string | null }> | null;
        origin_countries?: string[] | null;
      };
      const rawCountry = content ? countriesContent.country || countriesContent.countries?.[0] || countriesContent.production_countries?.[0] || countriesContent.origin_countries?.[0] || null : null;
      const rawCountryName = typeof rawCountry === "string" ? rawCountry : rawCountry?.name || rawCountry?.iso_3166_1 || null;
      const countryLabel = formatCountryName(rawCountryName);
      const titleKey = `${log.content_type}-${log.content_id}`;
      if (countryLabel !== "Unknown" && !countryCountedTitleIds.has(titleKey)) {
        countryCounts[countryLabel] = (countryCounts[countryLabel] || 0) + 1;
        countryCountedTitleIds.add(titleKey);
      }

      if (log.content_type === "movie") {
        movieWatchCount += 1;
        if (/^(theatre|theater|cinema)$/i.test(log.context_log?.location?.trim() || "")) {
          theatreWatchCount += 1;
        }
        uniqueMovieIds.add(log.content_id);
        if (String(log.watched_date || "").slice(0, 7) === currentMonthKey) {
          movieCountThisMonth += 1;
        }
      } else {
        uniqueShowIds.add(log.content_id);
        if (String(log.watched_date || "").slice(0, 7) === currentMonthKey) {
          tvCountThisMonth += 1;
        }
      }

      if (log.content_type === "movie" && String(log.watched_date || "").slice(0, 7) === currentMonthKey) {
        moviesWatchedThisMonth += 1;
      }

      if (log.reaction === 2) masterpieceCount += 1;
      else if (log.reaction === 1.5) averageCount += 1;
      else if (log.reaction === 1) goodCount += 1;
      else if (log.reaction === 0) badCount += 1;

      if (log.mood) {
        moodCounts[log.mood] = (moodCounts[log.mood] || 0) + 1;
      }

      if (content) {
        const ratingValue = Number(content.rating);
        if (Number.isFinite(ratingValue) && ratingValue > 0) {
          ratingTotal += ratingValue;
          ratingCount += 1;
        }

        const runtime = Number(content.runtime);
        if (Number.isFinite(runtime) && runtime > 0) {
          estimatedWatchTimeMinutes += runtime;
          runtimeCoverage += 1;
        }

        (content.genres || []).forEach((genre) => {
          genreCounts[genre] = (genreCounts[genre] || 0) + 1;
        });

        const castDetails = ((content as any).cast_details || []) as Array<{ name?: string | null; profile_url?: string | null }>;
        const actorsForTitle = new Set([
          ...(content.actors || []).map((actor) => actor.trim()).filter(Boolean),
          ...castDetails.map((person) => person.name?.trim()).filter((name): name is string => Boolean(name)),
        ]);
        actorsForTitle.forEach((actor) => {
          actorCounts[actor] = (actorCounts[actor] || 0) + 1;
        });
        castDetails.forEach((person) => {
          const actorName = person.name?.trim();
          if (!actorName || actorImageUrls[actorName]) return;
          if (person.profile_url) {
            actorImageUrls[actorName] = person.profile_url;
          }
        });

        const crewDetails = ((content as any).crew_details || []) as Array<{
          name?: string | null;
          job?: string | null;
          department?: string | null;
          profile_url?: string | null;
        }>;
        crewDetails.forEach((person) => {
          const crewName = person.name?.trim();
          if (!crewName || directorImageUrls[crewName]) return;
          if (person.job === "Director" && person.profile_url) {
            directorImageUrls[crewName] = person.profile_url;
          }
        });
        const directors = new Set([
          content.director?.trim(),
          ...crewDetails.filter((person) => person.job === "Director").map((person) => person.name?.trim()),
        ].filter((name): name is string => Boolean(name)));
        directors.forEach((director) => {
          directorCounts[director] = (directorCounts[director] || 0) + 1;
        });

        if (log.content_type === "tv") {
          const tvDirectors = new Set(crewDetails.filter((person) => person.job?.toLowerCase() === "director").map((person) => person.name?.trim()).filter((name): name is string => Boolean(name)));
          tvDirectors.forEach((name) => {
            tvDirectorCounts[name] = (tvDirectorCounts[name] || 0) + 1;
            const imageUrl = crewDetails.find((person) => person.name?.trim() === name && person.job?.toLowerCase() === "director")?.profile_url;
            if (imageUrl) tvDirectorImageUrls[name] = imageUrl;
          });
          const creators = new Set([
            ...(((content as any).created_by || []) as Array<{ name?: string }>).map((person) => person.name?.trim()),
            ...crewDetails.filter((person) => /creator|executive producer/i.test(person.job || "")).map((person) => person.name?.trim()),
          ].filter((name): name is string => Boolean(name)));
          creators.forEach((name) => {
            tvCreatorCounts[name] = (tvCreatorCounts[name] || 0) + 1;
            const imageUrl = crewDetails.find((person) => person.name?.trim() === name)?.profile_url;
            if (imageUrl) tvCreatorImageUrls[name] = imageUrl;
          });
        }

        const languageLabel = formatLanguageName(content.language || null);
        if (languageLabel !== "Unknown") {
          languageCounts[languageLabel] = (languageCounts[languageLabel] || 0) + 1;
        }

        if (log.content_type === "movie") {
          const releaseYear = getReleaseYear(content.release_date);
          const decadeLabel = getDecadeLabel(releaseYear);
          const movieLanguageLabel = formatLanguageName(content.language || null);
          const popularityValue = Number((content as Content & { popularity?: number | null }).popularity);

          if (movieLanguageLabel !== "Unknown") {
            movieLanguageCounts[movieLanguageLabel] = (movieLanguageCounts[movieLanguageLabel] || 0) + 1;
          }

          if (decadeLabel) {
            decadeCounts[decadeLabel] = (decadeCounts[decadeLabel] || 0) + 1;
          }

          if (releaseYear) {
            const releaseYearLabel = String(releaseYear);
            releaseYearCounts[releaseYearLabel] = (releaseYearCounts[releaseYearLabel] || 0) + 1;
          }

          if (releaseYear && (oldestMovieYear == null || releaseYear < oldestMovieYear)) {
            oldestMovieYear = releaseYear;
            oldestMovieWatched = createHighlightItem(content, "Oldest release in your watched movies", String(releaseYear));
          }

          if (releaseYear && (newestMovieYear == null || releaseYear > newestMovieYear)) {
            newestMovieYear = releaseYear;
            newestReleaseWatched = createHighlightItem(content, "Newest release in your watched movies", String(releaseYear));
          }

          if (Number.isFinite(popularityValue) && popularityValue > 0) {
            const popularityLabel = `${Math.round(popularityValue)}`;

            if (mostPopularScore == null || popularityValue > mostPopularScore) {
              mostPopularScore = popularityValue;
              mostPopularMovieWatched = createHighlightItem(content, "Most popular title you've logged", popularityLabel);
            }

            if (leastPopularScore == null || popularityValue < leastPopularScore) {
              leastPopularScore = popularityValue;
              leastPopularMovieWatched = createHighlightItem(content, "Lowest popularity among your watched movies", popularityLabel);
            }
          }

          if (Number.isFinite(ratingValue) && ratingValue > 0) {
            const ratingLabel = ratingValue.toFixed(1);

            if (highestRatedScore == null || ratingValue > highestRatedScore) {
              highestRatedScore = ratingValue;
              highestRatedMovieWatched = createHighlightItem(content, "Highest TMDB rating in your watched movies", ratingLabel);
            }

            if (lowestRatedScore == null || ratingValue < lowestRatedScore) {
              lowestRatedScore = ratingValue;
              lowestRatedMovieWatched = createHighlightItem(content, "Lowest TMDB rating in your watched movies", ratingLabel);
            }

            if (Number.isFinite(popularityValue) && popularityValue > 0 && popularityValue <= 20 && ratingValue >= 7) {
              hiddenGemMovieIds.add(log.content_id);
            }
          }
        }
      }
    }

    rewatchCount = Array.from(duplicateCounts.values()).reduce((sum, count) => sum + Math.max(0, count - 1), 0);
    movieCount = uniqueMovieIds.size;
    tvCount = uniqueShowIds.size;

    const mostCommonMood = Object.entries(moodCounts).sort(([, a], [, b]) => b - a)[0]?.[0];
    const masterpiecePercentage = watchedCount > 0 ? (masterpieceCount / watchedCount) * 100 : 0;
    const averagePercentage = watchedCount > 0 ? (averageCount / watchedCount) * 100 : 0;
    const goodPercentage = watchedCount > 0 ? (goodCount / watchedCount) * 100 : 0;
    const badPercentage = watchedCount > 0 ? (badCount / watchedCount) * 100 : 0;

    const result: DetailedUserStats = {
      totalLogged,
      watchedCount,
      monthlyAverage,
      movieCount,
      tvCount,
      moviesWatchedThisMonth,
      movieCountThisMonth,
      tvCountThisMonth,
      estimatedWatchTimeMinutes,
      runtimeCoverage,
      rewatchCount,
      theatreWatchCount,
      movieWatchCount,
      masterpieceCount,
      averageCount,
      goodCount,
      badCount,
      masterpiecePercentage,
      averagePercentage,
      goodPercentage,
      badPercentage,
      averageRating: ratingCount > 0 ? ratingTotal / ratingCount : 0,
      mostCommonMood,
      genreDistribution: createDistribution(genreCounts),
      topRatedGenres,
      topRatedDirectors,
      topRatedLeadActors,
      averageMovieRuntimeMinutes,
      runtimeMovieCount,
      cinemaCardRatingScaleVersion: 3,
      topActors: createDistribution(actorCounts, Number.MAX_SAFE_INTEGER, actorImageUrls),
      topDirectors: createDistribution(directorCounts, Number.MAX_SAFE_INTEGER, directorImageUrls),
      topTvDirectors: createDistribution(tvDirectorCounts, Number.MAX_SAFE_INTEGER, tvDirectorImageUrls),
      topTvCreators: createDistribution(tvCreatorCounts, Number.MAX_SAFE_INTEGER, tvCreatorImageUrls),
      languageDistribution: createDistribution(languageCounts),
      passportCountryDistribution: createDistribution(countryCounts, 999),
      passportLanguageDistribution: createDistribution(movieLanguageCounts, 999),
      passportDecadeDistribution: createDistribution(decadeCounts, 999),
      passportReleaseYearDistribution: createDistribution(releaseYearCounts, 999),
      countriesExplored: Object.keys(countryCounts).length,
      languagesExplored: Object.keys(movieLanguageCounts).length,
      decadesExplored: Object.keys(decadeCounts).length,
      releaseYearsExplored: Object.keys(releaseYearCounts).length,
      worldMapCoveragePercentage: Math.round((Object.keys(countryCounts).length / 195) * 100),
      hiddenGemsCount: hiddenGemMovieIds.size,
      oldestMovieWatched,
      recentlyWatched,
      mostWatchedFilm,
      mostWatchedTvShow,
      mostWatchedTitle,
      newestReleaseWatched,
      mostPopularMovieWatched,
      leastPopularMovieWatched,
      highestRatedMovieWatched,
      lowestRatedMovieWatched,
      ratingInsight: getRatingInsight(masterpiecePercentage, averagePercentage, goodPercentage, badPercentage, watchedCount),
    };
    if (snapshotRevision !== null && ![...contentByKey.values()].some(needsStatsMetadata)) {
      await createClient().rpc("save_own_profile_stats", { p_revision: snapshotRevision, p_payload: { day: localDay, stats: result } });
    }
    return result;
  } catch (error) {
    console.error("Error calculating detailed user stats:", error);
    return {
      totalLogged: 0,
      watchedCount: 0,
      monthlyAverage: "0.0",
      movieCount: 0,
      tvCount: 0,
      moviesWatchedThisMonth: 0,
      movieCountThisMonth: 0,
      tvCountThisMonth: 0,
      estimatedWatchTimeMinutes: 0,
      runtimeCoverage: 0,
      rewatchCount: 0,
      theatreWatchCount: 0,
      movieWatchCount: 0,
      masterpieceCount: 0,
      averageCount: 0,
      goodCount: 0,
      badCount: 0,
      masterpiecePercentage: 0,
      averagePercentage: 0,
      goodPercentage: 0,
      badPercentage: 0,
      averageRating: 0,
      genreDistribution: [],
      topRatedGenres: [],
      topRatedDirectors: [],
      topRatedLeadActors: [],
      averageMovieRuntimeMinutes: null,
      runtimeMovieCount: 0,
      cinemaCardRatingScaleVersion: 3,
      topActors: [],
      topDirectors: [],
      topTvDirectors: [],
      topTvCreators: [],
      languageDistribution: [],
      passportCountryDistribution: [],
      passportLanguageDistribution: [],
      passportDecadeDistribution: [],
      passportReleaseYearDistribution: [],
      countriesExplored: 0,
      languagesExplored: 0,
      decadesExplored: 0,
      releaseYearsExplored: 0,
      worldMapCoveragePercentage: 0,
      hiddenGemsCount: 0,
      oldestMovieWatched: null,
      recentlyWatched: null,
      mostWatchedFilm: null,
      mostWatchedTvShow: null,
      mostWatchedTitle: null,
      newestReleaseWatched: null,
      mostPopularMovieWatched: null,
      leastPopularMovieWatched: null,
      highestRatedMovieWatched: null,
      lowestRatedMovieWatched: null,
      ratingInsight: "Log a few films to reveal your rating personality.",
    };
  }
}

/**
 * Get follower count
 */
export async function getFollowerCount(userId: string): Promise<number> {
  try {
    return await getAcceptedFollowCountByRelation("following_id", userId);
  } catch (error) {
    console.error("Error fetching follower count:", error);
    return 0;
  }
}

/**
 * Get following count
 */
export async function getFollowingCount(userId: string): Promise<number> {
  try {
    return await getAcceptedFollowCountByRelation("follower_id", userId);
  } catch (error) {
    console.error("Error fetching following count:", error);
    return 0;
  }
}

/**
 * Update user profile
 */
export async function updateUserProfile(
  userId: string,
  updates: {
    name?: string;
    bio?: string;
    avatar_url?: string;
    avatar_scale?: number;
    username?: string;
    email?: string;
    mood_tags?: string[];
    display_list_id?: string | null;
  }
): Promise<void> {
  try {
    if (typeof updates.username === "string" && updates.username.trim()) {
      const usernameError = getUsernameValidationError(updates.username);
      if (usernameError) {
        throw new Error(usernameError);
      }

      const requestedUsername = normalizeUsernameKey(updates.username);
      if (!(await isUsernameAvailable(requestedUsername))) {
        throw new Error("Username already taken");
      }

      updates.username = requestedUsername;
    }

    const updateObj: Record<string, unknown> = { ...updates };
    delete updateObj.email;
    if (updates.mood_tags) updateObj.mood_tags_updated_at = new Date().toISOString();
    updateObj.updated_at = new Date().toISOString();
    const { data: updated, error } = await createClient()
      .from("users")
      .update(updateObj)
      .eq("id", userId)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!updated) throw new Error("User not found or you do not have permission to update this profile.");
    scheduleHonoursRecalculation(userId);

    if (typeof updates.username === "string" && updates.username.trim()) {
      await syncUsernameIndex(userId, updates.username);
    }
  } catch (error) {
    console.error("Error updating profile:", error);
    throw error;
  }
}

/**
 * Get recently watched movies (last N movies)
 */
export async function getRecentlyWatchedMovies(userId: string, limit: number = 5): Promise<any[]> {
  try {
    const userLogs = (await getLogsForUser(userId))
      .filter((log) => !log.watch_later && Boolean(log.watched_date))
      .sort((a, b) => new Date(b.watched_date).getTime() - new Date(a.watched_date).getTime())
      .slice(0, limit);

    // Fetch content details
    const recentMovies = await Promise.all(
      userLogs.map(async (log: any) => {
        try {
          let content: Content;
          if (log.content_type === "tv") {
            const show = await getShowDetails(log.content_id);
            content = show as unknown as Content;
          } else {
            const movie = await getMovieDetails(log.content_id);
            content = movie as unknown as Content;
          }
          return { ...log, content };
        } catch {
          return { ...log, content: null };
        }
      })
    );

    return recentMovies.filter((m) => m.content);
  } catch (error) {
    console.error("Error fetching recently watched movies:", error);
    return [];
  }
}

/**
 * Get most watched genres with reaction weighting
 * Reaction: 2=+2, 1=+1, 0=-1
 */
export async function getMostWatchedGenres(
  userId: string,
  limit: number = 5
): Promise<Array<{ genre: string; count: number; percentage: number }>> {
  try {
    const userLogs = (await getLogsForUser(userId)).filter((log) => !log.watch_later && Boolean(log.watched_date));

    const genreCounts: Record<string, number> = {};
    const genreWeights: Record<string, number> = {};

    // Fetch movie details to get genres
    await Promise.all(
      userLogs.map(async (log: any) => {
        try {
          let content: Content;
          if (log.content_type === "tv") {
            const show = await getShowDetails(log.content_id);
            content = show as unknown as Content;
          } else {
            const movie = await getMovieDetails(log.content_id);
            content = movie as unknown as Content;
          }

          if (content && content.genres) {
            // Weight by reaction: 2=masterpiece (+2), 1=good (+1), 0=bad (-1)
            if (log.reaction == null) return;
            const weight = log.reaction === 2 ? 2 : log.reaction === 1 ? 1 : -1;

            content.genres.forEach((genre: string) => {
              genreCounts[genre] = (genreCounts[genre] || 0) + 1;
              genreWeights[genre] = (genreWeights[genre] || 0) + weight;
            });
          }
        } catch {
          // Silently skip if error fetching movie details
        }
      })
    );

    // Sort by weight then by count
    const sorted = Object.entries(genreCounts)
      .map(([genre, count]) => ({ genre, count, weight: genreWeights[genre] || 0 }))
      .sort((a, b) => (b.weight !== a.weight ? b.weight - a.weight : b.count - a.count))
      .slice(0, limit)
      .map(({ genre, count, weight }) => ({
        genre,
        count,
        percentage: Math.round((count / userLogs.length) * 100),
      }));

    return sorted;
  } catch (error) {
    console.error("Error calculating genres:", error);
    return [];
  }
}

/**
 * Generate mood tags from top genres of last 5 watched movies
 */
export async function generateMoodTags(userId: string): Promise<string[]> {
  try {
    const recentMovies = await getRecentlyWatchedMovies(userId, 5);

    if (recentMovies.length === 0) return [];

    const genreCounts: Record<string, number> = {};

    recentMovies.forEach((movie: any) => {
      if (movie.content?.genres) {
        movie.content.genres.forEach((genre: string) => {
          genreCounts[genre] = (genreCounts[genre] || 0) + 1;
        });
      }
    });

    // Get top 3 genres
    const topGenres = Object.entries(genreCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([genre]) => genre);

    return topGenres;
  } catch (error) {
    console.error("Error generating mood tags:", error);
    return [];
  }
}

/**
 * Update mood tags for user
 */
export async function updateMoodTags(userId: string): Promise<string[]> {
  try {
    const moodTags = await generateMoodTags(userId);
    await updateUserProfile(userId, { mood_tags: moodTags });
    return moodTags;
  } catch (error) {
    console.error("Error updating mood tags:", error);
    return [];
  }
}

/**
 * Calculate movie personality card
 */
export async function getPersonalityCard(userId: string): Promise<{
  title: string;
  loves: string[];
  avoids: string[];
  vibeHollywood: number;
  vibeBollywood: number;
}> {
  try {
    // Get recently watched movies
    const userLogs = (await getLogsForUser(userId)).filter((log) => !log.watch_later && Boolean(log.watched_date)).slice(0, 30);
    if (!userLogs.length) {
      return { title: "Movie Explorer", loves: [], avoids: [], vibeHollywood: 50, vibeBollywood: 50 };
    }

    const genreWeights: Record<string, number> = {};
    const languages: Record<string, number> = {};

    // Analyze movies
    await Promise.all(
      userLogs.map(async (log: any) => {
        try {
          let content: Content;
          if (log.content_type === "tv") {
            const show = await getShowDetails(log.content_id);
            content = show as unknown as Content;
          } else {
            const movie = await getMovieDetails(log.content_id);
            content = movie as unknown as Content;
          }

          if (content) {
            // Weight genres by reaction: 2=masterpiece (+2), 1=good (+1), 0=bad (-1)
            if (log.reaction == null) return;
            const weight = log.reaction === 2 ? 2 : log.reaction === 1 ? 1 : -1;
            if (content.genres) {
              content.genres.forEach((g: string) => {
                genreWeights[g] = (genreWeights[g] || 0) + weight;
              });
            }

            // Track language (basic heuristic)
            // This is simplified - in real case you'd have language field
            if (content.title && log.content_type === "movie") {
              languages["Hollywood"] = (languages["Hollywood"] || 0) + 1;
            } else if (log.content_type === "tv") {
              languages["Hollywood"] = (languages["Hollywood"] || 0) + 1;
            }
          }
        } catch {
          // Skip errors
        }
      })
    );

    // Determine personality based on top genres
    const topGenres = Object.entries(genreWeights)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([g]) => g);

    const bottmedGenres = Object.entries(genreWeights)
      .sort((a, b) => a[1] - b[1])
      .slice(0, 2)
      .map(([g]) => g);

    // Generate title based on top genres
    const titleMap: Record<string, string> = {
      "Thriller": "Thriller Strategist",
      "Drama": "Character-Driven Analyst",
      "Action": "Adventure Seeker",
      "Comedy": "Comedy Connoisseur",
      "Sci-Fi": "Sci-Fi Explorer",
      "Horror": "Thrill Junkie",
      "Romance": "Romantic Idealist",
    };

    const title = topGenres.length > 0 
      ? titleMap[topGenres[0]] || `${topGenres[0]} Enthusiast`
      : "Movie Explorer";

    return {
      title,
      loves: topGenres,
      avoids: bottmedGenres,
      vibeHollywood: 60,
      vibeBollywood: 40,
    };
  } catch (error) {
    console.error("Error calculating personality:", error);
    return {
      title: "Movie Explorer",
      loves: [],
      avoids: [],
      vibeHollywood: 50,
      vibeBollywood: 50,
    };
  }
}

/**
 * Calculate achievements/badges
 */
export async function calculateAchievements(userId: string): Promise<string[]> {
  try {
    const achievements: string[] = [];
    const userLogs = (await getLogsForUser(userId)).filter((log) => !log.watch_later && Boolean(log.watched_date));
    const totalWatched = userLogs.length;

    // Badge 1: 100 Movies Club
    if (totalWatched >= 100) {
      achievements.push("100 Movies Club");
    }

    // Badge 2: 50 Films Watched
    if (totalWatched >= 50) {
      achievements.push("50 Films Watched");
    }

    // Badge 3: Genre specialist (80% same genre)
    const genreCounts: Record<string, number> = {};
    await Promise.all(
      userLogs.slice(0, 30).map(async (log: any) => {
        try {
          let content: Content;
          if (log.content_type === "tv") {
            const show = await getShowDetails(log.content_id);
            content = show as unknown as Content;
          } else {
            const movie = await getMovieDetails(log.content_id);
            content = movie as unknown as Content;
          }

          if (content?.genres) {
            content.genres.forEach((g: string) => {
              genreCounts[g] = (genreCounts[g] || 0) + 1;
            });
          }
        } catch {
          // Skip
        }
      })
    );

    const maxGenreCount = Math.max(...Object.values(genreCounts), 0);
    if (maxGenreCount > 0 && maxGenreCount / userLogs.slice(0, 30).length >= 0.8) {
      achievements.push("Genre Specialist");
    }

    // Badge 4: Weekend Binger (10 movies in a week)
    const oneWeekAgo = new Date();
    oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
    const weekLogs = userLogs.filter((log: any) => new Date(log.watched_at) > oneWeekAgo);
    if (weekLogs.length >= 10) {
      achievements.push("Weekend Binger");
    }

    // Badge 5: Masterpiece Collector (has marked 10+ as masterpiece)
    const masterpieceLogs = userLogs.filter((log: any) => log.reaction === 2).length;
    if (masterpieceLogs >= 10) {
      achievements.push("Masterpiece Collector");
    }

    return achievements;
  } catch (error) {
    console.error("Error calculating achievements:", error);
    return [];
  }
}

/**
 * Get public lists for a user
 */
export async function getPublicListsForUser(userId: string): Promise<any[]> {
  try {
    const { lists: allLists } = await getAuthorizedListData();
    const publicLists = Object.values(allLists)
      .filter((list: any) => list.owner_id === userId && list.privacy === "public")
      .sort((a: any, b: any) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());

    return publicLists as any[];
  } catch (error) {
    console.error("Error fetching public lists:", error);
    return [];
  }
}
