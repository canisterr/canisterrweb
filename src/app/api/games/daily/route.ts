import { NextResponse } from "next/server";
import { NextRequest } from "next/server";
import { getSupabaseGameDatabase, getSupabaseGameUserId } from "@/lib/games/supabase-db";
import { expandGameCategoryCatalogue } from "@/lib/games/category-catalogue";
import { revealProductionHouse, buildRevealClues, classifyGameTitle, GAME_CATEGORIES, hasDocumentaryGenre, isDocumentaryGameTitle, normalizeGameAnswer, utcGameDate, type GameCategoryId, type GameTitle, type PublicDailyGame } from "@/lib/games/types";
import { ensureProductionCompanies } from "@/lib/games/production-companies";
import { activeGameStreak, type GameStreak, type GameStreakKind } from "@/lib/games/streak";
import { activeGameMovieIds, movieIdsUsedByDailyGames, recordGameMovieUse, shuffleGameTitlesByDecade } from "@/lib/games/movie-cooldown";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const bootstrapJobs = new Map<string, Promise<void>>();

function storedMovieIds(daily: Record<string, unknown> | null, titles: GameTitle[], skipCategory?: string, skipKind?: string): Set<number> {
  const ids = new Set<number>();
  for (const [category, rowValue] of Object.entries(daily || {})) {
    const row = rowValue && typeof rowValue === "object" ? rowValue as Record<string, unknown> : {};
    for (const [kind, value] of Object.entries(row)) {
      if (category === skipCategory && (skipKind === undefined || kind === skipKind)) continue;
      if (!value || typeof value !== "object") continue;
      const game = value as Record<string, unknown>;
      if (kind === "reveal" && game.answerMediaType === "movie" && typeof game.answerTmdbId === "number") ids.add(game.answerTmdbId);
      if (kind === "connection" && Array.isArray(game.pair)) {
        for (const item of game.pair) {
          if (!item || typeof item !== "object") continue;
          const title = item as Record<string, unknown>;
          if (title.mediaType !== "movie") continue;
          if (typeof title.tmdbId === "number") ids.add(title.tmdbId);
          else if (typeof title.title === "string") {
            const match = titles.find((entry) => normalizeGameAnswer(entry.title) === normalizeGameAnswer(title.title as string));
            if (match) ids.add(match.tmdbId);
          }
        }
      }
    }
  }
  return ids;
}

function puzzleContainsDocumentary(puzzle: Record<string, unknown> | null, documentaryIds: Set<number>, documentaryNames: Set<string>): boolean {
  if (!puzzle) return false;
  if (hasDocumentaryGenre(puzzle.genres)) return true;
  if (typeof puzzle.answerTmdbId === "number" && documentaryIds.has(puzzle.answerTmdbId)) return true;
  return Array.isArray(puzzle.pair) && puzzle.pair.some((item) => {
    if (!item || typeof item !== "object") return false;
    const movie = item as Record<string, unknown>;
    return (typeof movie.tmdbId === "number" && documentaryIds.has(movie.tmdbId))
      || (typeof movie.title === "string" && documentaryNames.has(normalizeGameAnswer(movie.title)));
  });
}

function hasPlayableAnswer(puzzle: Record<string, unknown> | null): boolean {
  return Boolean(
    puzzle && typeof puzzle.answer === "string" && puzzle.answer.trim()
    && Array.isArray(puzzle.acceptedAnswers)
    && puzzle.acceptedAnswers.some((answer) => typeof answer === "string" && answer.trim()),
  );
}

function hasPlayableConnection(puzzle: Record<string, unknown> | null): boolean {
  return Boolean(
    hasPlayableAnswer(puzzle)
    && Array.isArray(puzzle?.pair)
    && puzzle.pair.length === 2
    && puzzle.pair.every((item) => item && typeof item === "object" && typeof (item as Record<string, unknown>).title === "string"),
  );
}

function createMissingDailyGames(titles: GameTitle[], category: GameCategoryId, date: string, usedIds: Set<number>, needReveal: boolean, needConnection: boolean) {
  const pool = titles.filter((title) => title?.mediaType === "movie" && title.title && !isDocumentaryGameTitle(title) && classifyGameTitle(title).includes(category) && Number(title.voteCount) >= 50 && title.releaseDate && title.releaseDate <= date);
  const available = pool.filter((title) => !usedIds.has(title.tmdbId) && revealProductionHouse(title));
  let reveal: Record<string, unknown> | null = null;
  const chosenIds = new Set(usedIds);
  if (needReveal && available.length) {
    const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
    const gems = available.filter((title) => (title.voteAverage || 0) >= 6.8 && title.voteCount <= 30_000);
    const ranked = (gems.length >= 3 ? gems : available).slice().sort((a, b) =>
      (b.voteAverage || 0) - (a.voteAverage || 0) || a.voteCount - b.voteCount || a.popularity - b.popularity
    );
    const sorted = shuffleGameTitlesByDecade(ranked, `${date}:${category}:reveal`);
    const categoryOffset = [...category].reduce((sum, character) => sum + character.charCodeAt(0), 0);
    const title = sorted[((day + categoryOffset) % sorted.length + sorted.length) % sorted.length];
    chosenIds.add(title.tmdbId);
    const lead = title.cast?.[0]?.name || null;
    reveal = {
      category, kind: "reveal", answer: title.title,
      acceptedAnswers: [...new Set([title.title, title.originalTitle, ...title.aliases].filter(Boolean))],
      answerTmdbId: title.tmdbId, answerMediaType: "movie", answerPosterPath: title.posterPath,
      posterPath: title.posterPath, backdropPath: title.backdropPath, releaseDate: title.releaseDate,
      genres: title.genres, runtime: title.runtime, seasons: null, directorOrCreator: title.directorOrCreator,
      leadCast: lead,
      clues: buildRevealClues(title), clueVersion: 2,
      pointsPerSolve: 25, date,
    };
  }
  let connection: Record<string, unknown> | null = null;
  if (needConnection) {
    const ranked = pool.filter((title) => !chosenIds.has(title.tmdbId)).sort((a, b) =>
      (a.voteAverage || 0) - (b.voteAverage || 0) || b.voteCount - a.voteCount || b.popularity - a.popularity
    );
    const sorted = shuffleGameTitlesByDecade(ranked, `${date}:${category}:connection`);
    for (let left = 0; left < sorted.length && !connection; left += 1) {
      for (let right = left + 1; right < sorted.length && !connection; right += 1) {
        const leftCast = Array.isArray(sorted[left].cast) ? sorted[left].cast : [];
        const secondCast = new Set((Array.isArray(sorted[right].cast) ? sorted[right].cast : []).map((person) => person.id));
        const shared = leftCast.filter((person) => secondCast.has(person.id)).sort((a, b) => b.popularity - a.popularity);
        if (!shared.length) continue;
        connection = {
          category, kind: "connection", answer: shared[0].name,
          acceptedAnswers: [...new Set(shared.map((person) => person.name))],
          answerProfilePath: shared[0].profilePath,
          pair: [sorted[left], sorted[right]].map((item) => ({ tmdbId: item.tmdbId, title: item.title, posterPath: item.posterPath, mediaType: "movie" })),
          clues: ["The actor appeared in both movies.", `Their name starts with ${shared[0].name[0]}.`],
          pointsPerSolve: 50, date,
        };
      }
    }
  }
  return { reveal, connection };
}

async function ensureCategoryPuzzles(db: ReturnType<typeof getSupabaseGameDatabase>, date: string, category: GameCategoryId, catalogueTitles: GameTitle[], allDaily: Record<string, unknown> | null, current: Record<string, unknown> | null, recentlyUsedIds: Set<number>) {
  const currentReveal = current?.reveal && typeof current.reveal === "object" ? current.reveal as Record<string, unknown> : null;
  const currentConnection = current?.connection && typeof current.connection === "object" ? current.connection as Record<string, unknown> : null;
  let titles = catalogueTitles;
  if (currentReveal && (currentReveal.clueVersion !== 2 || !String(currentReveal.firstClue || "").startsWith("Production house: ")) && currentReveal.answerMediaType === "movie") {
    const answerId = typeof currentReveal.answerTmdbId === "number" ? currentReveal.answerTmdbId : null;
    const selectedTitle = titles.find((title) => title.tmdbId === answerId);
    const enrichedTitle = selectedTitle && await ensureProductionCompanies(selectedTitle);
    if (enrichedTitle && revealProductionHouse(enrichedTitle)) {
      const clues = buildRevealClues(enrichedTitle);
      currentReveal.clues = clues;
      currentReveal.firstClue = clues[0];
      currentReveal.clueVersion = 2;
      await db.ref(`games/daily/${date}/${category}/reveal`).update({ clues, firstClue: clues[0], clueVersion: 2 });
    }
  }
  const documentaryIds = new Set(titles.filter(isDocumentaryGameTitle).map((title) => title.tmdbId));
  const documentaryNames = new Set(titles.filter(isDocumentaryGameTitle).map((title) => normalizeGameAnswer(title.title)));
  const externalIds = storedMovieIds(allDaily, [], category);
  const currentRevealId = currentReveal?.answerMediaType === "movie" && typeof currentReveal.answerTmdbId === "number" ? currentReveal.answerTmdbId : null;
  const adminReveal = currentReveal?.adminSet === true;
  const adminConnection = currentConnection?.adminSet === true;
  const currentConnectionIds = (Array.isArray(currentConnection?.pair) ? currentConnection.pair : []).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const pair = item as Record<string, unknown>;
    return pair.mediaType === "movie" && typeof pair.tmdbId === "number" ? [pair.tmdbId] : [];
  });
  const revealAlreadyUsed = Boolean(currentRevealId && (externalIds.has(currentRevealId) || currentConnectionIds.includes(currentRevealId)));
  const connectionHasTv = Array.isArray(currentConnection?.pair)
    && currentConnection.pair.some((item) => item && typeof item === "object" && (item as Record<string, unknown>).mediaType === "tv");
  const connectionAlreadyUsed = currentConnectionIds.some((id) => externalIds.has(id) || id === currentRevealId);
  const replaceReveal = !hasPlayableAnswer(currentReveal)
    || puzzleContainsDocumentary(currentReveal, documentaryIds, documentaryNames)
    || (!adminReveal && (currentReveal?.answerMediaType === "tv" || revealAlreadyUsed));
  const replaceConnection = !hasPlayableConnection(currentConnection)
    || puzzleContainsDocumentary(currentConnection, documentaryIds, documentaryNames)
    || (!adminConnection && (connectionHasTv || connectionAlreadyUsed));
  if (current?.reveal && current?.connection && !replaceReveal && !replaceConnection) return current;
  const needReveal = !current?.reveal || replaceReveal;
  const needConnection = !current?.connection || replaceConnection;
  const usedIds = storedMovieIds(allDaily, titles, category);
  recentlyUsedIds.forEach((id) => usedIds.add(id));
  if (currentRevealId && !replaceReveal) usedIds.add(currentRevealId);
  if (!replaceConnection) for (const id of currentConnectionIds) usedIds.add(id);
  const create = () => createMissingDailyGames(titles, category, date, usedIds, needReveal, needConnection);
  let created = create();
  if ((needReveal && !created.reveal) || (needConnection && !created.connection)) {
    try {
      titles = await expandGameCategoryCatalogue(category, titles);
      created = create();
    } catch (error) {
      if (!created.reveal && !created.connection) throw error;
    }
  }
  if (!created.reveal && !created.connection) return current;
  if (created.reveal && Array.isArray(created.reveal.clues)) created.reveal.firstClue = created.reveal.clues[0];
  const result = await db.ref(`games/daily/${date}/${category}`).transaction((stored: Record<string, unknown> | null) => {
    const next = { ...(stored || {}) };
    for (const kind of ["reveal", "connection"] as const) {
      // Preserve any puzzle another request published while this one fetched credits.
      if (created[kind] && JSON.stringify(next[kind]) === JSON.stringify(current?.[kind])) {
        next[kind] = created[kind];
      }
    }
    return next;
  });
  return result.snapshot.val();
}

async function bootstrapLocalGames(date: string, requestUrl: string) {
  if (process.env.NODE_ENV !== "development") return;
  let job = bootstrapJobs.get(date);
  if (!job) {
    job = (async () => {
      const { GET: seedGames } = await import("@/app/api/cron/games/route");
      const seedUrl = new URL("/api/cron/games", requestUrl);
      seedUrl.searchParams.set("date", date);
      const response = await seedGames(new Request(seedUrl));
      if (!response.ok) throw new Error("Could not prepare today’s games.");
    })();
    bootstrapJobs.set(date, job);
  }
  try { await job; } finally { bootstrapJobs.delete(date); }
}

function toPublicPuzzle(id: string, raw: Record<string, unknown>, documentaryIds: Set<number>, documentaryNames: Set<string>): PublicDailyGame | null {
  const kind = raw.kind === "connection" ? "connection" : raw.kind === "reveal" ? "reveal" : null;
  if (!kind || typeof raw.category !== "string") return null;
  if (raw.answerMediaType === "tv") return null;
  if (puzzleContainsDocumentary(raw, documentaryIds, documentaryNames)) return null;
  if (kind === "connection" && Array.isArray(raw.pair) && raw.pair.some((item) => item && typeof item === "object" && (item as Record<string, unknown>).mediaType === "tv")) return null;
  const clues = Array.isArray(raw.clues) ? raw.clues : [];
  return {
    id,
    category: raw.category as GameCategoryId,
    kind,
    title: kind === "reveal" ? "The Reveal" : "The Connection",
    // Keep answer clues server-side until the player earns them.
    posterPath: kind === "connection" && typeof raw.posterPath === "string" ? raw.posterPath : null,
    backdropPath: null,
    releaseDate: "",
    genres: [],
    runtime: null,
    seasons: null,
    directorOrCreator: null,
    leadCast: null,
    pair: Array.isArray(raw.pair) ? raw.pair as PublicDailyGame["pair"] : undefined,
    firstClue: typeof clues[0] === "string" ? clues[0] : null,
  };
}

export async function GET(request: NextRequest) {
  try {
    const requestedCategory = request.nextUrl.searchParams.get("category");
    if (requestedCategory && !GAME_CATEGORIES.some((item) => item.id === requestedCategory)) {
      return NextResponse.json({ error: "Unknown cinema language." }, { status: 400 });
    }
    const date = utcGameDate();
    const db = getSupabaseGameDatabase();
    const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    const uid = await getSupabaseGameUserId(token || null);
    const guestId = request.nextUrl.searchParams.get("sessionId");
    const owner = uid ? `users/${uid}` : guestId && /^[a-zA-Z0-9_-]{12,64}$/.test(guestId) ? `guests/${guestId}` : null;
    let [snapshot, sessionsSnapshot, streaksSnapshot, cooldownSnapshot, catalogueSnapshot] = await Promise.all([
      db.ref(`games/daily/${date}`).get(),
      owner ? db.ref(`games/sessions/${owner}/${date}`).get() : Promise.resolve(null),
      owner ? db.ref(`games/streaks/${owner}`).get() : Promise.resolve(null),
      db.ref("games/movieCooldown").get(),
      db.ref("games/catalogue").get(),
    ]);
    let needsLocalBootstrap = !snapshot.exists();
    if (process.env.NODE_ENV === "development" && !needsLocalBootstrap) {
      needsLocalBootstrap = Object.keys(catalogueSnapshot.val() || {}).length < 30;
    }
    if (needsLocalBootstrap && process.env.NODE_ENV === "development") {
      try {
        await bootstrapLocalGames(date, request.url);
        [snapshot, sessionsSnapshot, streaksSnapshot, cooldownSnapshot, catalogueSnapshot] = await Promise.all([
          db.ref(`games/daily/${date}`).get(),
          owner ? db.ref(`games/sessions/${owner}/${date}`).get() : Promise.resolve(null),
          owner ? db.ref(`games/streaks/${owner}`).get() : Promise.resolve(null),
          db.ref("games/movieCooldown").get(),
          db.ref("games/catalogue").get(),
        ]);
      } catch {
        return NextResponse.json({ error: "Today’s games could not be prepared. Check the TMDB and Supabase server settings." }, { status: 503 });
      }
    }
    let stored = snapshot.val() as Record<string, Record<string, unknown>> | null;
    if (requestedCategory) {
      const current = (stored?.[requestedCategory] || null) as Record<string, unknown> | null;
      try {
        const ensured = await ensureCategoryPuzzles(db, date, requestedCategory as GameCategoryId, Object.values((catalogueSnapshot.val() || {}) as Record<string, GameTitle>), stored, current, activeGameMovieIds(cooldownSnapshot.val()));
        if (ensured) stored = { ...(stored || {}), [requestedCategory]: ensured };
      } catch (error) {
        console.warn("Could not prepare daily games", date, requestedCategory, error instanceof Error ? error.message : (error as { code?: string })?.code);
      }
    }
    const currentDayMovieIds = movieIdsUsedByDailyGames(stored);
    const activeCooldownIds = activeGameMovieIds(cooldownSnapshot.val());
    const unrecordedMovieIds = [...currentDayMovieIds].filter((id) => !activeCooldownIds.has(id));
    if (unrecordedMovieIds.length) {
      await db.ref("games/movieCooldown").transaction((current: Record<string, number> | null) => recordGameMovieUse(current, unrecordedMovieIds));
    }
    const catalogueTitles = Object.values((catalogueSnapshot.val() || {}) as Record<string, GameTitle>);
    const documentaryIds = new Set(catalogueTitles.filter(isDocumentaryGameTitle).map((title) => title.tmdbId));
    const documentaryNames = new Set(catalogueTitles.filter(isDocumentaryGameTitle).map((title) => normalizeGameAnswer(title.title)));
    const games: Partial<Record<GameCategoryId, { reveal: PublicDailyGame | null; connection: PublicDailyGame | null }>> = {};
    for (const category of GAME_CATEGORIES) {
      const row = stored?.[category.id] as Record<string, Record<string, unknown>> | undefined;
      games[category.id] = {
        reveal: row?.reveal ? toPublicPuzzle(`${date}:${category.id}:reveal`, row.reveal, documentaryIds, documentaryNames) : null,
        connection: row?.connection ? toPublicPuzzle(`${date}:${category.id}:connection`, row.connection, documentaryIds, documentaryNames) : null,
      };
    }
    const sessions = (sessionsSnapshot?.val() || {}) as Record<string, Record<string, Record<string, unknown>>>;
    const savedStreaks = (streaksSnapshot?.val() || {}) as Partial<Record<GameStreakKind, GameStreak>>;
    const streaks = {
      reveal: activeGameStreak(savedStreaks.reveal, date),
      connection: activeGameStreak(savedStreaks.connection, date),
      grid: activeGameStreak(savedStreaks.grid, date),
    };
    const played = {
      grid: savedStreaks.grid?.lastPlayedDate === date,
    };
    for (const category of GAME_CATEGORIES) {
      for (const kind of ["reveal", "connection"] as const) {
        const session = sessions[category.id]?.[kind];
        const puzzle = (stored?.[category.id] as Record<string, Record<string, unknown>> | undefined)?.[kind];
        if (session && puzzle && puzzleContainsDocumentary(puzzle, documentaryIds, documentaryNames)) {
          delete session.answer;
          delete session.answerTmdbId;
          delete session.answerMediaType;
          delete session.answerPosterPath;
          delete session.answerProfilePath;
        }
        if (session?.complete && Number(session.attempts) > 0 && puzzle && !puzzleContainsDocumentary(puzzle, documentaryIds, documentaryNames)) {
          session.answer = puzzle.answer || null;
          session.answerTmdbId = puzzle.answerTmdbId || null;
          session.answerMediaType = puzzle.answerMediaType || null;
          session.answerPosterPath = puzzle.answerPosterPath || null;
          session.answerProfilePath = puzzle.answerProfilePath || null;
        }
      }
    }
    return NextResponse.json({ date, resetTimeZone: "UTC", games, sessions, streaks, played }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return NextResponse.json({ error: "Games are temporarily unavailable." }, { status: 503 });
  }
}
