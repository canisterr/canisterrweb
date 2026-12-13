import { isGridFeature, isGridFeatureDetail, type FeatureDetails } from "@/lib/games/grid-feature";
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getSupabaseGameDatabase, getSupabaseGameUserId } from "@/lib/games/supabase-db";
import { expandGameCategoryCatalogue } from "@/lib/games/category-catalogue";
import { classifyGameTitle, GAME_CATEGORIES, hasDocumentaryGenre, isDocumentaryGameTitle, normalizeGameAnswer, utcGameDate, type GameCategoryId, type GameTitle } from "@/lib/games/types";
import { recordGameStreak } from "@/lib/games/streak";
import { fetchTmdb } from "@/lib/tmdb-transport";
import { activeGameMovieIds, recordGameMovieUse, shuffleGameTitlesByDecade } from "@/lib/games/movie-cooldown";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function getViewerId(request: NextRequest): Promise<string | null> {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  return getSupabaseGameUserId(token || null);
}

type CellAnswer = { key: string; title: string; aliases: string[]; posterPath: string | null; tmdbId: number; mediaType: "movie" | "tv"; genres?: string[] };
type GridSecret = { id: string; category: GameCategoryId; difficulty: string; rows: string[]; rowProfiles?: Array<string | null>; rowActorIds?: Array<number | null>; columns: string[]; cells: CellAnswer[][]; uniqueAnswers: boolean; mode: "matrix" | "clue-cells"; cellClues?: Array<{ actor: string; actorId?: number; actorProfilePath: string | null; genre: string }>; usedMovieIds?: number[]; createdAt: number };
type GridMovie = { key: string; title: string; posterPath: string | null; tmdbId: number; mediaType: "movie"; genres: string[]; actors: Array<{ id: number; name: string }> };

async function loadGridMovie(tmdbId: number): Promise<GridMovie | null> {
  const response = await fetchTmdb(`movie/${tmdbId}`, { append_to_response: "credits,alternative_titles" });
  if (!response.ok) return null;
  const details = await response.json() as FeatureDetails & {
    title?: string;
    original_title?: string;
    poster_path?: string | null;
    genres?: Array<{ name?: string }>;
    credits?: { cast?: Array<{ id?: number; name?: string }> };
  };
  const title = details.title?.trim();
  if (!title || !isGridFeatureDetail(details)) return null;
  return {
    key: `movie_${tmdbId}`,
    title,
    posterPath: typeof details.poster_path === "string" ? details.poster_path : null,
    tmdbId,
    mediaType: "movie",
    genres: (details.genres || []).map((genre) => genre.name || "").filter(Boolean),
    actors: (details.credits?.cast || []).filter((person) => Number.isSafeInteger(person.id) && person.name).map((person) => ({ id: Number(person.id), name: person.name! })),
  };
}

function choose<T>(values: T[], amount: number): T[][] {
  const out: T[][] = [];
  function visit(start: number, picked: T[]) {
    if (picked.length === amount) { out.push(picked); return; }
    for (let index = start; index < values.length; index += 1) visit(index + 1, [...picked, values[index]]);
  }
  visit(0, []);
  return out;
}

function solveDistinct(cells: CellAnswer[][]): CellAnswer[] | null {
  const failed = new Set<string>();
  function search(remaining: Array<{ index: number; options: CellAnswer[] }>, used: Set<string>): CellAnswer[] | null {
    if (!remaining.length) return [];
    const stateKey = `${remaining.map((cell) => cell.index).sort((a, b) => a - b).join(",")}|${[...used].sort().join(",")}`;
    if (failed.has(stateKey)) return null;
    let selectedIndex = -1;
    let selectedOptions: CellAnswer[] = [];
    for (let index = 0; index < remaining.length; index += 1) {
      const options = remaining[index].options.filter((answer) => !used.has(answer.key));
      if (!options.length) { failed.add(stateKey); return null; }
      if (selectedIndex < 0 || options.length < selectedOptions.length) {
        selectedIndex = index;
        selectedOptions = options;
      }
    }
    const [selected] = remaining.splice(selectedIndex, 1);
    for (const answer of selectedOptions) {
      const nextUsed = new Set(used);
      nextUsed.add(answer.key);
      const result = search(remaining, nextUsed);
      if (result) {
        remaining.splice(selectedIndex, 0, selected);
        return [answer, ...result];
      }
    }
    remaining.splice(selectedIndex, 0, selected);
    failed.add(stateKey);
    return null;
  }
  return search(cells.map((options, index) => ({ index, options })), new Set());
}

function toAnswer(title: GameTitle): CellAnswer {
  return { key: title.key, title: title.title, aliases: [title.title, title.originalTitle, ...title.aliases].filter(Boolean), posterPath: title.posterPath, tmdbId: title.tmdbId, mediaType: title.mediaType, genres: title.genres };
}

function createGrid(titles: GameTitle[], category: GameCategoryId, difficulty: "easy" | "medium" | "hard", usedIds: Set<number>, seed: string): Omit<GridSecret, "id" | "createdAt" | "category" | "difficulty"> | null {
  const usable = titles.filter((title) =>
    title?.mediaType === "movie" &&
    !usedIds.has(title.tmdbId) &&
    Array.isArray(title?.cast) && title.cast.length > 0 &&
    Array.isArray(title?.genres) && title.genres.length > 0 &&
    !isDocumentaryGameTitle(title) &&
    isGridFeature(title.runtime, title.genres, title.video) &&
    Array.isArray(title?.productionCountries) &&
    classifyGameTitle(title).includes(category) && Number(title.voteCount) >= 50 && Boolean(title.releaseDate) && title.releaseDate <= utcGameDate()
  );
  const genres = new Map<string, number>();
  const actors = new Map<string, { id: number; count: number; popularity: number; profilePath: string | null }>();
  for (const title of usable) {
    title.genres.forEach((genre) => genres.set(genre, (genres.get(genre) || 0) + 1));
    title.cast.forEach((person) => {
      const previous = actors.get(person.name) || { id: person.id, count: 0, popularity: 0, profilePath: person.profilePath };
      actors.set(person.name, { ...previous, count: previous.count + 1, popularity: previous.popularity + person.popularity, profilePath: previous.profilePath || person.profilePath });
    });
  }
  const popularityDirection = difficulty === "hard" ? 1 : -1;
  const actorNames = [...actors.entries()].filter(([, value]) => value.count >= 2).sort((a, b) => popularityDirection * (a[1].popularity - b[1].popularity)).slice(0, 8).map(([name]) => name);
  const genreNames = [...genres.entries()].filter(([, count]) => count >= 2).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name]) => name);
  // A matrix has up to 56 x 56 actor/genre combinations. Filter and sort each
  // individual clue once instead of repeating nine catalogue scans per pair.
  const optionsByClue = new Map<string, GameTitle[]>();
  for (const actor of actorNames) {
    for (const genre of genreNames) {
      optionsByClue.set(`${actor}\0${genre}`, usable
        .filter((title) => title.genres.includes(genre) && title.cast.some((person) => person.name === actor))
        .sort((a, b) => (b.voteAverage || 0) - (a.voteAverage || 0) || a.voteCount - b.voteCount || a.popularity - b.popularity));
    }
  }
  for (const actorSet of choose(actorNames, 3)) {
    for (const genreSet of choose(genreNames, 3)) {
      if (actorSet.some((actor) => genreSet.some((genre) => !optionsByClue.get(`${actor}\0${genre}`)?.length))) continue;
      const candidates = actorSet.flatMap((actor) => genreSet.map((genre) => shuffleGameTitlesByDecade(
        optionsByClue.get(`${actor}\0${genre}`)!,
        `${seed}:${actor}:${genre}`
      ).slice(0, 20).map(toAnswer)));
      if (candidates.some((items) => items.length === 0)) continue;
      const uniqueAssignment = solveDistinct(candidates);
      if (uniqueAssignment) {
        return { rows: actorSet, rowProfiles: actorSet.map((name) => actors.get(name)?.profilePath || null), rowActorIds: actorSet.map((name) => actors.get(name)?.id || null), columns: genreSet, cells: candidates, uniqueAnswers: true, mode: "matrix", usedMovieIds: uniqueAssignment.map((answer) => answer.tmdbId) };
      }
    }
  }
  if (usable.length >= 9) {
    const ranked = [...usable].sort((a, b) => (b.voteAverage || 0) - (a.voteAverage || 0) || a.voteCount - b.voteCount || a.popularity - b.popularity);
    const shuffled = shuffleGameTitlesByDecade(ranked, `${seed}:clue-cells`).slice(0, 9);
    return {
      rows: [], columns: [], cells: shuffled.map((title) => [toAnswer(title)]), uniqueAnswers: true,
      mode: "clue-cells",
      usedMovieIds: shuffled.map((title) => title.tmdbId),
      cellClues: shuffled.map((title) => ({ actor: title.cast[0].name, actorId: title.cast[0].id, actorProfilePath: title.cast[0].profilePath || null, genre: title.genres[0] })),
    };
  }
  return null;
}

export async function GET(request: NextRequest) {
  const category = request.nextUrl.searchParams.get("category") || "english";
  const difficulty = request.nextUrl.searchParams.get("difficulty") || "medium";
  if (!GAME_CATEGORIES.some((item) => item.id === category) || !["easy", "medium", "hard"].includes(difficulty)) {
    return NextResponse.json({ error: "Invalid grid settings." }, { status: 400 });
  }
  try {
    const db = getSupabaseGameDatabase();
    const [snapshot, dailySnapshot, cooldownSnapshot] = await Promise.all([
      db.ref("games/catalogue").get(),
      db.ref(`games/daily/${utcGameDate()}`).get(),
      db.ref("games/movieCooldown").get(),
    ]);
    let titles = Object.values((snapshot.val() || {}) as Record<string, GameTitle>);
    const usedIds = activeGameMovieIds(cooldownSnapshot.val());
    const daily = (dailySnapshot.val() || {}) as Record<string, Record<string, unknown>>;
    for (const row of Object.values(daily)) {
      const reveal = row?.reveal && typeof row.reveal === "object" ? row.reveal as Record<string, unknown> : null;
      if (reveal?.answerMediaType === "movie" && typeof reveal.answerTmdbId === "number") usedIds.add(reveal.answerTmdbId);
      const connection = row?.connection && typeof row.connection === "object" ? row.connection as Record<string, unknown> : null;
      if (Array.isArray(connection?.pair)) for (const item of connection.pair) {
        if (item && typeof item === "object") {
          const pair = item as Record<string, unknown>;
          if (pair.mediaType === "movie" && typeof pair.tmdbId === "number") usedIds.add(pair.tmdbId);
          else if (pair.mediaType === "movie" && typeof pair.title === "string") {
            const matchingTitle = titles.find((title) => normalizeGameAnswer(title.title) === normalizeGameAnswer(pair.title as string));
            if (matchingTitle) usedIds.add(matchingTitle.tmdbId);
          }
        }
      }
    }
    const seed = `${utcGameDate()}:${category}:${difficulty}:${Date.now()}`;
    let grid = createGrid(titles, category as GameCategoryId, difficulty as "easy" | "medium" | "hard", usedIds, seed);
    if (!grid) {
      titles = await expandGameCategoryCatalogue(category as GameCategoryId, titles, true);
      grid = createGrid(titles, category as GameCategoryId, difficulty as "easy" | "medium" | "hard", usedIds, seed);
    }
    if (!grid) return NextResponse.json({ error: "A grid for this language is still being prepared. Please try again after the next catalogue refresh." }, { status: 503 });
    const id = randomUUID().replace(/-/g, "");
    const secret: GridSecret = { ...grid, id, category: category as GameCategoryId, difficulty, createdAt: Date.now() };
    await Promise.all([
      db.ref(`games/grids/${id}`).set(secret),
      db.ref("games/movieCooldown").transaction((current: Record<string, number> | null) => recordGameMovieUse(current, grid!.usedMovieIds || [])),
    ]);
    return NextResponse.json({ id, category, difficulty, rows: grid.rows, rowProfiles: grid.rowProfiles, rowActorIds: grid.rowActorIds, columns: grid.columns, uniqueAnswers: grid.uniqueAnswers, mode: grid.mode, cellClues: grid.cellClues, maxGuesses: 9 }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not create games grid:", error);
    return NextResponse.json({ error: process.env.NODE_ENV === "development" && error instanceof Error ? error.message : "Could not start a grid. Try again in a moment." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  let body: { gridId?: unknown; movieIds?: unknown; sessionId?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  if (typeof body.gridId !== "string" || !/^[a-f0-9]{32}$/.test(body.gridId) || !Array.isArray(body.movieIds) || body.movieIds.length !== 9 || body.movieIds.some((id) => typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) || typeof body.sessionId !== "string" || !/^[a-zA-Z0-9_-]{12,64}$/.test(body.sessionId)) {
    return NextResponse.json({ error: "Fill all nine squares before checking." }, { status: 400 });
  }
  try {
    const db = getSupabaseGameDatabase();
    const viewerId = await getViewerId(request);
    const ownerKey = viewerId ? `users/${viewerId}` : `guests/${body.sessionId}`;
    const snapshot = await db.ref(`games/grids/${body.gridId}`).get();
    if (!snapshot.exists()) return NextResponse.json({ error: "This grid expired. Start a new one." }, { status: 404 });
    const puzzle = snapshot.val() as GridSecret;
    if (Date.now() - puzzle.createdAt > 2 * 60 * 60 * 1000) return NextResponse.json({ error: "This grid expired. Start a new one." }, { status: 410 });
    const catalogue = Object.values(((await db.ref("games/catalogue").get()).val() || {}) as Record<string, GameTitle>);
    const eligibleIds = new Set(catalogue.filter((title) => title.mediaType === "movie" && isGridFeature(title.runtime, title.genres || [], title.video)).map((title) => title.tmdbId));
    if (puzzle.cells.flat().some((answer) => !Array.isArray(answer.genres) || hasDocumentaryGenre(answer.genres) || !eligibleIds.has(answer.tmdbId))) {
      return NextResponse.json({ error: "This grid included an unavailable title. Start a new one." }, { status: 410 });
    }
    const chosenMovies = await Promise.all([...new Set(body.movieIds as number[])].map(async (tmdbId) => [tmdbId, await loadGridMovie(tmdbId).catch(() => null)] as const));
    const moviesById = new Map(chosenMovies);
    const used = new Set<string>();
    const results = (body.movieIds as number[]).map((tmdbId, index) => {
      const movie = moviesById.get(tmdbId) || null;
      const clue = puzzle.mode === "clue-cells" ? puzzle.cellClues?.[index] : null;
      const actorId = clue?.actorId ?? puzzle.rowActorIds?.[Math.floor(index / 3)];
      const actor = clue?.actor || puzzle.rows[Math.floor(index / 3)];
      const genre = clue?.genre || puzzle.columns[index % 3];
      const matchesClues = Boolean(movie && actor && genre &&
        !movie.genres.some((name) => normalizeGameAnswer(name) === "documentary") &&
        movie.actors.some((person) => (actorId ? person.id === actorId : normalizeGameAnswer(person.name) === normalizeGameAnswer(actor))) &&
        movie.genres.some((name) => normalizeGameAnswer(name) === normalizeGameAnswer(genre)));
      const correct = Boolean(matchesClues && (!puzzle.uniqueAnswers || !used.has(movie!.key)));
      if (correct && movie) used.add(movie.key);
      const answer = correct && movie ? movie : puzzle.cells[index][0];
      return { correct, answer: { title: answer.title, posterPath: answer.posterPath, tmdbId: answer.tmdbId, mediaType: answer.mediaType } };
    });
    const streak = await recordGameStreak(ownerKey, "grid", utcGameDate()).catch((error) => {
      console.error("Could not update game streak:", error);
      return undefined;
    });
    return NextResponse.json({ results, score: results.filter((result) => result.correct).length, completed: true, streak }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not check games grid:", error);
    return NextResponse.json({ error: process.env.NODE_ENV === "development" && error instanceof Error ? error.message : "Could not check this grid." }, { status: 503 });
  }
}
