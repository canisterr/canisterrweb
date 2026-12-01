import { createClient } from "@/lib/supabase/client";
import { MovieLog, MovieLogWithContent, MovieReactionValue, User, Content, Movie } from "@/types";
import { getMovieDetails } from "./tmdb";
import { getShowCardSummary, getShowDetails } from "./tvmaze";
import { removeWatchedMovieSource, upsertWatchedMovie } from "./watched-movies";
import { createFallbackUser, getUserProfile } from "./users";
import { findOnThisDayMemories, type OnThisDayMemory } from "./on-this-day";
import { lsGet, lsSet } from "./local-cache";
import { createLogCreatedNotifications } from "./notifications";
import { getTmdbPosterUrl } from "./performance";
import { scheduleHonoursRecalculation } from "@/lib/honours-client";

const IMPORTED_RATINGS_CSV_NOTE = "Imported from ratings CSV";
let userLogPermissionWarningShown = false;
const userMovieLogRequests = new Map<string, Promise<MovieLogWithContent[]>>();

function isPermissionDeniedError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /permission/i.test(message) && /denied/i.test(message);
}

export function isImportedRatingsCsvLog(log: Pick<MovieLog, "notes" | "imported_from_csv">): boolean {
  return Boolean(log.imported_from_csv) || (log.notes || "").trim() === IMPORTED_RATINGS_CSV_NOTE;
}

export function getVisibleLogNotes(log: Pick<MovieLog, "notes" | "imported_from_csv">): string {
  return isImportedRatingsCsvLog(log) ? "" : (log.notes || "");
}

// Maps a log's reaction into a 1-5 star display value.
export function getReactionStars(reaction: MovieReactionValue | null | undefined): 1 | 2 | 3 | 4 | 5 {
  if (reaction == null) return 3;
  if (reaction === 2) return 5;
  if (reaction === 1) return 4;
  if (reaction === 1.5) return 3;
  return 2; // reaction === 0 (Bad)
}

export function getTvEpisodeLabel(
  log: Pick<MovieLog, "content_type" | "season" | "episode" | "episode_title">
): string {
  if (log.content_type !== "tv") return "";

  const parts: string[] = [];
  if (typeof log.season === "number") {
    parts.push(`Season ${log.season}`);
  }
  if (typeof log.episode === "number") {
    parts.push(`Episode ${log.episode}`);
  }
  if (log.episode_title) {
    parts.push(log.episode_title);
  }

  return parts.join(" · ");
}

function createFallbackMovieContent(movieId: number): Movie {
  return {
    id: movieId,
    title: "Unknown Movie",
    poster_url: null,
    backdrop_url: null,
    genres: [],
    platforms: [],
    director: null,
    actors: [],
    language: null,
    release_date: null,
    overview: "Movie details are unavailable right now.",
    runtime: null,
    rating: null,
    created_at: new Date().toISOString(),
    type: "movie",
  };
}

function createFallbackContentForLog(log: MovieLog): Content {
  if (log.content_type === "tv") {
    return {
      id: log.content_id,
      title: "Unknown Show",
      name: "Unknown Show",
      poster_url: null,
      genres: [],
      actors: [],
      language: null,
      status: null,
      release_date: null,
      overview: "Show details are unavailable right now.",
      runtime: null,
      rating: null,
      created_at: new Date().toISOString(),
      type: "tv",
    } as Content;
  }

  return createFallbackMovieContent(log.content_id) as Content;
}

async function getContentForLog(log: MovieLog, summaryOnly = false): Promise<Content> {
  if (summaryOnly) {
    if (log.content_summary?.title) {
      return { ...createFallbackContentForLog(log), ...log.content_summary };
    }
    if (log.title_snapshot) {
      return {
        ...createFallbackContentForLog(log),
        title: log.title_snapshot,
        poster_url: log.poster_url_snapshot || null,
      };
    }
    const cacheKey = `friend_log_summary_v1_${log.content_type}_${log.content_id}`;
    const summaryTtl = 30 * 24 * 60 * 60 * 1000;
    const cached = lsGet<{ title: string; poster_url: string | null }>(cacheKey, summaryTtl);
    if (cached?.title) return { ...createFallbackContentForLog(log), ...cached };

    if (log.content_type === "tv") {
      const summary = await getShowCardSummary(log.content_id);
      if (summary) {
        lsSet(cacheKey, summary, summaryTtl);
        return { ...createFallbackContentForLog(log), ...summary };
      }
    } else {
      try {
        const { data: movie } = await createClient().from("movies").select("title,poster_url").eq("id", log.content_id).maybeSingle();
        if (movie?.title) {
            const summary = {
              title: movie.title,
              poster_url: getTmdbPosterUrl(movie.poster_url, "w500"),
            };
            lsSet(cacheKey, summary, summaryTtl);
            return { ...createFallbackContentForLog(log), ...summary };
        }
      } catch {
        // Older logs may have no catalog entry; show the fallback summary.
      }
    }

    // Summary consumers (profile feeds, calendars, and list previews) only need a
    // title and poster. Falling through here used to fetch the full TMDB payload
    // with credits, videos, images, and providers for every uncached log.
    return createFallbackContentForLog(log);
  }

  if (log.content_type === "tv") {
    const show = await getShowDetails(log.content_id);
    if (show) return show as unknown as Content;
    return createFallbackContentForLog(log);
  }

  const movie = await getMovieDetails(log.content_id);
  if (movie) return movie as unknown as Content;
  return createFallbackMovieContent(log.content_id) as Content;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await mapper(items[currentIndex]);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
  );

  return results;
}

async function getContentMapForLogs(logs: MovieLog[], summaryOnly = false): Promise<Map<string, Content>> {
  const uniqueLogs = Array.from(
    new Map(logs.map((log) => [`${log.content_type}-${log.content_id}`, log])).values()
  );
  const contentEntries = await mapWithConcurrency(uniqueLogs, 4, async (log) => {
    const key = `${log.content_type}-${log.content_id}`;
    const content = await getContentForLog(log, summaryOnly);
    return [key, content] as const;
  });

  return new Map(contentEntries);
}

const USER_LOG_CACHE_TTL_MS = 20_000;
const userLogCache = new Map<string, { expiresAt: number; logs: MovieLog[] }>();
const userLogRequests = new Map<string, Promise<MovieLog[]>>();

export function invalidateUserLogsCache(userId: string): void {
  userLogCache.delete(userId);
}

export async function getLogsForUser(userId: string): Promise<MovieLog[]> {
  const cached = userLogCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) return cached.logs;
  const existingRequest = userLogRequests.get(userId);
  if (existingRequest) return existingRequest;

  const request = (async () => {
    const { data, error } = await createClient().from("movie_logs").select("*").eq("user_id", userId).order("watched_date", { ascending: false });
    if (error) throw error;
    // Watchlist-only rows store NULL in Postgres; the app's existing log model
    // uses an empty string to represent an unwatched entry.
    const logs = (data || []).map((log) => ({
      ...log,
      watched_date: log.watched_date ?? "",
    })) as MovieLog[];
    userLogCache.set(userId, { expiresAt: Date.now() + USER_LOG_CACHE_TTL_MS, logs });
    return logs;
  })();
  userLogRequests.set(userId, request);
  try {
    return await request;
  } catch (error) {
    userLogCache.delete(userId);
    throw error;
  } finally {
    if (userLogRequests.get(userId) === request) userLogRequests.delete(userId);
  }
}

/**
 * Create a new movie log
 */
export async function createMovieLog(
  userId: string,
  contentId: number,
  contentType: "movie" | "tv",
  watchedDate: string,
  reaction: MovieLog["reaction"] = null,
  notes: string,
  mood?: string,
  contextLog?: {
    location?: string;
    watched_with?: string;
    mood?: string;
  },
  importedFromCsv?: boolean,
  season?: number,
  episode?: number,
  episodeTitle?: string,
  containsSpoiler?: boolean,
  contentSummary?: { title: string; poster_url: string | null }
): Promise<MovieLog> {
  const logId = crypto.randomUUID();

  // Clean up context_log to remove undefined values
  const cleanedContextLog = contextLog
    ? Object.fromEntries(
        Object.entries(contextLog).filter(([, value]) => value !== undefined)
      )
    : {};

  const newLog: MovieLog = {
    id: logId,
    user_id: userId,
    content_id: contentId,
    content_type: contentType,
    watched_date: watchedDate,
    reaction: reaction ?? null,
    notes,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  // Omit optional fields when they are undefined so the database payload stays clean.
  if (mood !== undefined) {
    newLog.mood = mood;
  }

  // Only add context_log if it has values
  if (Object.keys(cleanedContextLog).length > 0) {
    (newLog as any).context_log = cleanedContextLog;
  }

  if (importedFromCsv) {
    newLog.imported_from_csv = true;
  }

  if (contentSummary?.title) {
    newLog.content_summary = contentSummary;
  }

  if (contentType === "tv" && typeof season === "number" && Number.isFinite(season)) {
    newLog.season = season;
  }

  if (contentType === "tv" && typeof episode === "number" && Number.isFinite(episode)) {
    newLog.episode = episode;
  }

  if (contentType === "tv" && typeof episodeTitle === "string" && episodeTitle.trim()) {
    newLog.episode_title = episodeTitle.trim();
  }

  const { error: insertError } = await createClient().from("movie_logs").insert(newLog);
  if (insertError) throw insertError;
  invalidateUserLogsCache(userId);
  scheduleHonoursRecalculation(userId);
  try {
    await upsertWatchedMovie(userId, contentId, contentType, "log");
  } catch (error) {
    console.warn("Failed to update watched movie state after logging:", error);
  }

  if (!importedFromCsv) {
    try {
      await createLogCreatedNotifications(newLog);
    } catch (error) {
      console.warn("Failed to create log created notifications:", error);
    }
  }

  triggerTasteSignatureRefresh(userId);
  return newLog;
}

/** Batch Letterboxd imports so per-log side effects do not fan out into reads and refreshes. */
export async function createImportedMovieLogs(
  userId: string,
  entries: Array<{
    contentId: number;
    watchedDate: string;
    reaction: MovieLog["reaction"];
    contentSummary?: { title: string; poster_url: string | null };
  }>
): Promise<number> {
  if (!entries.length) return 0;

  const supabase = createClient();
  const [{ data: watchedData, error: watchedError }, { data: logsData, error: logsError }] = await Promise.all([
    supabase.from("watched_movies").select("*").eq("user_id", userId),
    supabase.from("movie_logs").select("*").eq("user_id", userId),
  ]);
  if (watchedError) throw watchedError;
  if (logsError) throw logsError;
  const existingImportedCounts = new Map<string, number>();
  const existingLogs = (logsData || []) as MovieLog[];
  for (const log of existingLogs) {
    if (!isImportedRatingsCsvLog(log)) continue;
    const key = `${log.content_id}-${log.watched_date}`;
    existingImportedCounts.set(key, (existingImportedCounts.get(key) || 0) + 1);
  }
  const entriesToWrite = entries.filter((entry) => {
    const key = `${entry.contentId}-${entry.watchedDate}`;
    const duplicateCount = existingImportedCounts.get(key) || 0;
    if (duplicateCount <= 0) return true;
    existingImportedCounts.set(key, duplicateCount - 1);
    return false;
  });
  if (!entriesToWrite.length) return 0;

  const watchedRows = (watchedData || []) as Array<{ content_id?: number; content_type?: string; logged?: boolean; list_marked?: boolean; created_at?: string }>;
  const watchedByKey = new Map(
    watchedRows.map((row) => [`${row.content_type}-${row.content_id}`, row] as const)
  );
  const now = new Date().toISOString();
  const logsToInsert: MovieLog[] = [];
  const watchedToUpsert: Array<Record<string, unknown>> = [];

  for (const entry of entriesToWrite) {
    const logId = crypto.randomUUID();

    const log: MovieLog = {
      id: logId,
      user_id: userId,
      content_id: entry.contentId,
      content_type: "movie",
      watched_date: entry.watchedDate,
      reaction: entry.reaction ?? null,
      notes: "",
      created_at: now,
      updated_at: now,
      imported_from_csv: true,
      ...(entry.contentSummary ? { content_summary: entry.contentSummary } : {}),
    };
    logsToInsert.push(log);

    const existing = watchedByKey.get(`movie-${entry.contentId}`);
    watchedByKey.set(`movie-${entry.contentId}`, {
      content_id: entry.contentId,
      content_type: "movie",
      logged: true,
      list_marked: Boolean(existing?.list_marked),
      created_at: existing?.created_at || now,
    });
    watchedToUpsert.push({
      user_id: userId,
      content_id: entry.contentId,
      content_type: "movie",
      logged: true,
      list_marked: Boolean(existing?.list_marked),
      created_at: existing?.created_at || now,
      updated_at: now,
    });
  }
  // Diary CSVs can contain many watches of one title. Keep every movie_log,
  // but only send one row per watched_movies conflict key in this upsert.
  const uniqueWatchedToUpsert = Array.from(new Map(
    watchedToUpsert.map((row) => [`${row.user_id}-${row.content_type}-${row.content_id}`, row] as const)
  ).values());
  const { error: insertError } = await supabase.from("movie_logs").insert(logsToInsert);
  if (insertError) throw insertError;
  const { error: watchedUpsertError } = await supabase.from("watched_movies")
    .upsert(uniqueWatchedToUpsert, { onConflict: "user_id,content_type,content_id" });
  if (watchedUpsertError) throw watchedUpsertError;

  invalidateUserLogsCache(userId);
  scheduleHonoursRecalculation(userId);
  triggerTasteSignatureRefresh(userId);
  return entriesToWrite.length;
}

/**
 * Refresh the cached Movie Matcher taste signature after a log changes.
 * Reaction, notes, and watched_date all feed the signature's weighting, so
 * this fires on every create/update/delete rather than only masterpiece
 * transitions. Fire-and-forget (dynamic import breaks the logs.ts <->
 * taste-signature.ts cycle) so it never blocks the caller's UI update.
 */
function triggerTasteSignatureRefresh(userId: string): void {
  import("./taste-signature")
    .then(({ recomputeTasteSignature }) => recomputeTasteSignature(userId))
    .catch((error) => console.error("Failed to refresh taste signature:", userId, error));
}

/**
 * Update a movie log
 */
export async function updateMovieLog(
  logId: string,
  updates: Partial<MovieLog>
): Promise<void> {
  const supabase = createClient();
  const { data: currentLog, error: readError } = await supabase.from("movie_logs").select("*").eq("id", logId).single();
  if (readError || !currentLog) throw new Error("Log not found");
  const mergedLog = {
    ...currentLog,
    ...updates,
    updated_at: new Date().toISOString(),
  } as MovieLog;

  // JSON payloads cannot represent `undefined`. Treat an undefined patch as a
  // request to clear that optional field before sending the row to Supabase.
  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined) delete (mergedLog as unknown as Record<string, unknown>)[key];
  }
  const removeUndefined = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.filter((child) => child !== undefined).map(removeUndefined);
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).filter(([, child]) => child !== undefined).map(([key, child]) => [key, removeUndefined(child)])
      );
    }
    return value;
  };
  const safeLog = removeUndefined(mergedLog);

  const { error } = await supabase.from("movie_logs").update(safeLog as Partial<MovieLog>).eq("id", logId);
  if (error) throw error;
  invalidateUserLogsCache(mergedLog.user_id);
  scheduleHonoursRecalculation(mergedLog.user_id);

  if (mergedLog.watched_date && !mergedLog.watch_later) {
    await upsertWatchedMovie(
      mergedLog.user_id,
      mergedLog.content_id,
      mergedLog.content_type,
      "log"
    );
  }

  triggerTasteSignatureRefresh(mergedLog.user_id);
}

/**
 * Delete a movie log
 */
export async function deleteMovieLog(logId: string): Promise<void> {
  const supabase = createClient();
  const { data: log, error: readError } = await supabase.from("movie_logs").select("*").eq("id", logId).maybeSingle();
  if (readError) throw readError;
  if (log) {
    if (!log.watch_later) {
      await removeWatchedMovieSource(log.user_id, log.content_id, log.content_type, "log");
    }
    const { error } = await supabase.from("movie_logs").delete().eq("id", logId);
    if (error) throw error;
    invalidateUserLogsCache(log.user_id);
    scheduleHonoursRecalculation(log.user_id);
    triggerTasteSignatureRefresh(log.user_id);
    return;
  }
  const { error } = await supabase.from("movie_logs").delete().eq("id", logId);
  if (error) throw error;
}

/**
 * Get user's movie logs
 */
export async function getUserMovieLogs(
  userId: string,
  limit: number = 50,
  currentUser?: User | null,
  options: { fresh?: boolean; summaryOnly?: boolean; contentType?: "movie" | "tv"; startDate?: string; endDate?: string } = {}
): Promise<MovieLogWithContent[]> {
  const cacheKey = `logs_v2_${userId}_${limit}${options.summaryOnly ? "_summary" : ""}${options.contentType ? `_${options.contentType}` : ""}_${options.startDate || ""}_${options.endDate || ""}`;
  const TTL = 5 * 60 * 1000; // 5 minutes

  const loadNetwork = () => {
    const existing = userMovieLogRequests.get(cacheKey);
    if (existing) return existing;

    const request = getUserMovieLogsFromNetwork(
      userId,
      limit,
      currentUser,
      options.summaryOnly,
      options.contentType,
      options.startDate,
      options.endDate
    ).then((fresh) => {
      lsSet(cacheKey, fresh, TTL);
      return fresh;
    }).finally(() => {
      userMovieLogRequests.delete(cacheKey);
    });

    userMovieLogRequests.set(cacheKey, request);
    return request;
  };

  const cached = lsGet<MovieLogWithContent[]>(cacheKey, TTL);
  if (!options.fresh && cached !== null) {
    // A valid five-minute cache hit is returned without a background fetch.
    // Explicit fresh reads and cache misses still load from the source.
    return cached;
  }

  return loadNetwork();
}

/** Load only today's matching logs before looking up content details. */
export async function getOnThisDayMemories(
  userId: string,
  today: Date,
  currentUser: User,
  userLogs?: MovieLog[]
): Promise<OnThisDayMemory[]> {
  const logs = userLogs ?? await getLogsForUser(userId);
  const matches = findOnThisDayMemories(logs, today).slice(0, 1);
  if (matches.length === 0) return [];

  const contentMap = await getContentMapForLogs(matches.map(({ log }) => log));
  return matches.map(({ log, yearsAgo }) => ({
    yearsAgo,
    log: {
      ...log,
      notes: getVisibleLogNotes(log),
      content: contentMap.get(`${log.content_type}-${log.content_id}`) || createFallbackContentForLog(log),
      user: currentUser,
    },
  }));
}

async function getUserMovieLogsFromNetwork(
  userId: string,
  limit: number,
  currentUser?: User | null,
  summaryOnly = false,
  contentType?: "movie" | "tv",
  startDate?: string,
  endDate?: string
): Promise<MovieLogWithContent[]> {
  try {
    const userLogs = await getLogsForUser(userId);
    const recentLogs = userLogs
      .filter((log) =>
        (!contentType || (log.content_type === contentType && !log.watch_later && Boolean(log.watched_date))) &&
        (!startDate || (Boolean(log.watched_date) && log.watched_date >= startDate)) &&
        (!endDate || (Boolean(log.watched_date) && log.watched_date <= endDate))
      )
      .sort((a, b) => new Date(b.watched_date).getTime() - new Date(a.watched_date).getTime())
      .slice(0, limit);

    const [contentMap, user] = await Promise.all([
      getContentMapForLogs(recentLogs, summaryOnly),
      currentUser ? Promise.resolve(currentUser) : getUserProfile(userId),
    ]);

    return recentLogs.map((log) => ({
      ...log,
      notes: getVisibleLogNotes(log),
      content: contentMap.get(`${log.content_type}-${log.content_id}`) || createFallbackContentForLog(log),
      user,
    }));
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      if (!userLogPermissionWarningShown) {
        userLogPermissionWarningShown = true;
        console.warn("User movie log lookups are unavailable with the current database permissions.");
      }
      return [];
    }

    console.error("Error fetching user movie logs:", error);
    return [];
  }
}

/**
 * Get public movie logs (for discovery/feed)
 */
export async function getPublicMovieLogs(limit: number = 50): Promise<MovieLogWithContent[]> {
  try {
    const { data, error } = await createClient().from("movie_logs").select("*")
      .eq("watch_later", false).not("watched_date", "is", null)
      .order("created_at", { ascending: false }).limit(limit);
    if (error) throw error;
    const publicLogs = (data || []) as MovieLog[];

    const uniqueUserIds = Array.from(new Set(publicLogs.map((log) => log.user_id)));
    const [contentMap, userEntries] = await Promise.all([
      getContentMapForLogs(publicLogs),
      mapWithConcurrency(uniqueUserIds, 6, async (userId) => [userId, await getUserProfile(userId)] as const),
    ]);
    const usersById = new Map(userEntries);

    const logsWithContent: MovieLogWithContent[] = publicLogs.map((log) => ({
      ...log,
      notes: getVisibleLogNotes(log),
      content: contentMap.get(`${log.content_type}-${log.content_id}`) || createFallbackContentForLog(log),
      user: usersById.get(log.user_id) || createFallbackUser(log.user_id),
    }));

    return logsWithContent;
  } catch (error) {
    console.error("Error fetching public movie logs:", error);
    return [];
  }
}

/**
 * Get logs for a specific movie/show
 */
export async function getLogsForContent(
  contentId: number,
  contentType: "movie" | "tv",
  limit: number = 20
): Promise<MovieLogWithContent[]> {
  try {
    const { data, error } = await createClient().from("movie_logs").select("*")
      .eq("content_type", contentType).eq("content_id", contentId).eq("watch_later", false)
      .not("watched_date", "is", null).order("watched_date", { ascending: false }).limit(limit);
    if (error) throw error;
    const contentLogs = (data || []) as MovieLog[];

    // Fetch content and user details
    const content =
      contentType === "tv"
        ? ((await getShowDetails(contentId)) as unknown as Content) || {
            id: contentId,
            title: "Unknown Show",
            name: "Unknown Show",
            poster_url: null,
            genres: [],
            actors: [],
            language: null,
            status: null,
            release_date: null,
            overview: "Show details are unavailable right now.",
            runtime: null,
            rating: null,
            created_at: new Date().toISOString(),
            type: "tv",
          }
        : ((await getMovieDetails(contentId)) as unknown as Content) || createFallbackMovieContent(contentId);

    const uniqueUserIds = [...new Set(contentLogs.map((log) => log.user_id))];
    const userEntries = await mapWithConcurrency(uniqueUserIds, 6, async (uid) =>
      [uid, await getUserProfile(uid)] as const
    );
    const usersById = new Map(userEntries);

    const logsWithContent: MovieLogWithContent[] = contentLogs.map((log) => ({
      ...log,
      notes: getVisibleLogNotes(log),
      content,
      user: usersById.get(log.user_id) || createFallbackUser(log.user_id),
    }));

    return logsWithContent;
  } catch (error) {
    console.error("Error fetching content logs:", error);
    return [];
  }
}

/**
 * Check if already logged this movie
 */
export async function hasUserLoggedContent(
  userId: string,
  contentId: number,
  contentType: "movie" | "tv"
): Promise<MovieLog | null> {
  try {
    const userLogs = await getLogsForUser(userId);
    const existingLog = userLogs.find((log) => log.content_id === contentId && log.content_type === contentType);

    return existingLog || null;
  } catch (error) {
    console.error("Error checking log:", error);
    return null;
  }
}

/**
 * Get user's stats for a period
 */
export async function getUserLogStats(userId: string, days: number = 30): Promise<{
  totalLogged: number;
  masterpieceCount: number;
  averageCount: number;
  goodCount: number;
  badCount: number;
  mostCommonMood?: string;
  mostWatchedGenre?: string;
}> {
  try {
    const userLogs = await getLogsForUser(userId);

    if (!userLogs.length) {
      return {
        totalLogged: 0,
        masterpieceCount: 0,
        averageCount: 0,
        goodCount: 0,
        badCount: 0,
      };
    }

    const dateThreshold = new Date();
    dateThreshold.setDate(dateThreshold.getDate() - days);

    const recentLogs = userLogs.filter((log) => new Date(log.watched_date) >= dateThreshold);

  const totalLogged = recentLogs.length;
  let masterpieceCount = 0;
  let goodCount = 0;
  let averageCount = 0;
  let badCount = 0;
    
    recentLogs.forEach((log) => {
      if (log.reaction === 2) masterpieceCount++;
      else if (log.reaction === 1.5) averageCount++;
      else if (log.reaction === 1) goodCount++;
      else if (log.reaction === 0) badCount++;
    });

    // Find most common mood
    const moodCounts: Record<string, number> = {};
    recentLogs.forEach((log) => {
      if (log.mood) {
        moodCounts[log.mood] = (moodCounts[log.mood] || 0) + 1;
      }
    });
    const mostCommonMood = Object.entries(moodCounts).sort((a, b) => b[1] - a[1])[0]?.[0];

    return {
      totalLogged,
      masterpieceCount,
      goodCount,
      averageCount,
      badCount,
      mostCommonMood,
    };
  } catch (error) {
    console.error("Error calculating stats:", error);
    return {
      totalLogged: 0,
      masterpieceCount: 0,
      goodCount: 0,
      averageCount: 0,
      badCount: 0,
    };
  }
}

/**
 * Quick rate a movie (for swipe feature)
 * Saves immediately with minimal data
 */
export async function quickRateMovie(
  userId: string,
  contentId: number,
  contentType: "movie" | "tv",
  reaction: 0 | 1 | 1.5 | 2 // 0=Bad, 1=Good, 1.5=Average, 2=Masterpiece
): Promise<MovieLog> {
  try {
    const today = new Date().toISOString().split("T")[0]; // YYYY-MM-DD
    const newLog = await createMovieLog(
      userId,
      contentId,
      contentType,
      today,
      reaction,
      "" // Empty notes for quick swipe
    );
    console.log("Quick rated movie:", contentId, "reaction:", reaction);
    return newLog;
  } catch (error) {
    console.error("Error quick rating movie:", error);
    throw error;
  }
}

/**
 * Add movie to watchlist
 */
export async function addToWatchlist(
  userId: string,
  contentId: number,
  contentType: "movie" | "tv",
  details?: { title?: string; poster_url?: string | null; release_date?: string | null }
): Promise<MovieLog> {
  try {
    const existing = (await getLogsForUser(userId)).find(
      (log) => log.watch_later && log.content_id === contentId && log.content_type === contentType
    );
    const releaseDate = details?.release_date || null;
    const releaseNotify = contentType === "movie" && Boolean(releaseDate && releaseDate > new Date().toISOString().slice(0, 10));
    const snapshotFields = {
      ...(details?.title ? { title_snapshot: details.title } : {}),
      ...(details?.poster_url ? { poster_url_snapshot: details.poster_url } : {}),
      ...(releaseDate ? { release_date_snapshot: releaseDate } : {}),
      ...(releaseNotify ? { release_notify: true } : {}),
    };
    if (existing) {
      if (Object.keys(snapshotFields).length) {
        const { error } = await createClient().from("movie_logs").update(snapshotFields).eq("id", existing.id);
        if (error) throw error;
        invalidateUserLogsCache(userId);
        scheduleHonoursRecalculation(userId);
      }
      return { ...existing, ...snapshotFields };
    }

    const logId = crypto.randomUUID();

    const newLog: MovieLog = {
      id: logId,
      user_id: userId,
      content_id: contentId,
      content_type: contentType,
      watched_date: "", // Normalized for the in-memory MovieLog shape
      reaction: 0, // No reaction yet
      notes: "",
      watch_later: true, // Mark as watch later
      release_notify: releaseNotify,
      ...snapshotFields,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { error } = await createClient().from("movie_logs").insert({ ...newLog, watched_date: null });
    if (error) throw error;
    invalidateUserLogsCache(userId);
    scheduleHonoursRecalculation(userId);
    console.log("Added to watchlist:", contentId);
    return newLog;
  } catch (error) {
    const message = error instanceof Error ? error.message : (error as { message?: string } | null)?.message;
    console.error("Error adding to watchlist:", message || error);
    throw new Error(message || "Could not add this title to your watchlist.", { cause: error });
  }
}

export async function setWatchlistCountdown(logId: string, countdownDate: string | null): Promise<void> {
  const { data, error } = await createClient().from("movie_logs").select("watch_later").eq("id", logId).maybeSingle();
  if (error) throw error;
  if (!data || data.watch_later !== true) {
    throw new Error("This tracked title is no longer on the Watchlist.");
  }
  if (countdownDate && (!/^\d{4}-\d{2}-\d{2}$/.test(countdownDate) || countdownDate <= new Date().toISOString().slice(0, 10))) {
    throw new Error("Choose a future release date for the countdown.");
  }
  await updateMovieLog(logId, { countdown_date: countdownDate });
}

export async function removeFromWatchlist(log: Pick<MovieLog, "id">): Promise<void> {
  const supabase = createClient();
  const { data, error: readError } = await supabase.from("movie_logs").select("user_id").eq("id", log.id).maybeSingle();
  if (readError) throw readError;
  const userId = data?.user_id || null;
  const { error } = await supabase.from("movie_logs").delete().eq("id", log.id);
  if (error) throw error;
  if (userId) invalidateUserLogsCache(userId);
  if (userId) scheduleHonoursRecalculation(userId);
}

/**
 * Get user's watchlist
 */
export async function getUserWatchlist(userId: string): Promise<MovieLogWithContent[]> {
  try {
    const watchlist = (await getLogsForUser(userId))
      .filter((log) => log.watch_later === true)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const [contentMap, user] = await Promise.all([
      getContentMapForLogs(watchlist),
      getUserProfile(userId),
    ]);

    return watchlist.map((log) => ({
      ...log,
      notes: getVisibleLogNotes(log),
      content: contentMap.get(`${log.content_type}-${log.content_id}`) || createFallbackContentForLog(log),
      user,
    }));
  } catch (error) {
    console.error("Error fetching watchlist:", error);
    return [];
  }
}
