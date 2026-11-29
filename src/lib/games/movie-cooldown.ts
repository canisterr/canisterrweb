import type { GameTitle } from "@/lib/games/types";

export const GAME_MOVIE_COOLDOWN_MS = 90 * 24 * 60 * 60 * 1000;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function activeGameMovieIds(value: unknown, now = Date.now()): Set<number> {
  return new Set(Object.entries(asRecord(value))
    .filter(([id, expiresAt]) => /^\d+$/.test(id) && typeof expiresAt === "number" && expiresAt > now)
    .map(([id]) => Number(id)));
}

export function recordGameMovieUse(value: unknown, ids: Iterable<number>, usedAt = Date.now(), now = Date.now()): Record<string, number> {
  const next: Record<string, number> = {};
  for (const [id, expiresAt] of Object.entries(asRecord(value))) {
    if (/^\d+$/.test(id) && typeof expiresAt === "number" && expiresAt > now) next[id] = expiresAt;
  }
  for (const id of ids) {
    if (!Number.isSafeInteger(id) || id < 1) continue;
    const key = String(id);
    if (!next[key]) next[key] = usedAt + GAME_MOVIE_COOLDOWN_MS;
  }
  return next;
}

export function dailyGameMovieCooldown(value: unknown, now = Date.now()): Record<string, number> {
  const expiryById: Record<string, number> = {};
  for (const [date, rawDay] of Object.entries(asRecord(value))) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const usedAt = Date.parse(`${date}T00:00:00.000Z`);
    const expiresAt = usedAt + GAME_MOVIE_COOLDOWN_MS;
    if (!Number.isFinite(usedAt) || expiresAt <= now) continue;
    const day = asRecord(rawDay);
    for (const rawCategory of Object.values(day)) {
      const category = asRecord(rawCategory);
      const reveal = asRecord(category.reveal);
      if (reveal.answerMediaType === "movie" && Number.isSafeInteger(reveal.answerTmdbId)) {
        const id = String(reveal.answerTmdbId);
        expiryById[id] = Math.max(expiryById[id] || 0, expiresAt);
      }
      const connection = asRecord(category.connection);
      if (!Array.isArray(connection.pair)) continue;
      for (const rawMovie of connection.pair) {
        const movie = asRecord(rawMovie);
        if (movie.mediaType !== "movie" || !Number.isSafeInteger(movie.tmdbId)) continue;
        const id = String(movie.tmdbId);
        expiryById[id] = Math.max(expiryById[id] || 0, expiresAt);
      }
    }
  }
  return expiryById;
}

export function mergeGameMovieCooldowns(current: unknown, additions: unknown, now = Date.now()): Record<string, number> {
  const merged = recordGameMovieUse(current, [], now, now);
  for (const [id, expiresAt] of Object.entries(asRecord(additions))) {
    if (!/^\d+$/.test(id) || typeof expiresAt !== "number" || expiresAt <= now) continue;
    merged[id] = Math.max(merged[id] || 0, expiresAt);
  }
  return merged;
}

export function movieIdsUsedByDailyGames(value: unknown): Set<number> {
  const ids = new Set<number>();
  for (const rawCategory of Object.values(asRecord(value))) {
    const category = asRecord(rawCategory);
    const reveal = asRecord(category.reveal);
    if (reveal.answerMediaType === "movie" && Number.isSafeInteger(reveal.answerTmdbId)) ids.add(Number(reveal.answerTmdbId));
    const connection = asRecord(category.connection);
    if (!Array.isArray(connection.pair)) continue;
    for (const rawMovie of connection.pair) {
      const movie = asRecord(rawMovie);
      if (movie.mediaType === "movie" && Number.isSafeInteger(movie.tmdbId)) ids.add(Number(movie.tmdbId));
    }
  }
  return ids;
}

export function shuffleGameTitlesByDecade<T extends Pick<GameTitle, "releaseDate" | "tmdbId">>(titles: T[], seed: string): T[] {
  let state = 2166136261;
  for (let index = 0; index < seed.length; index += 1) state = Math.imul(state ^ seed.charCodeAt(index), 16777619) >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const shuffle = <V,>(items: V[]) => {
    for (let index = items.length - 1; index > 0; index -= 1) {
      const other = Math.floor(random() * (index + 1));
      [items[index], items[other]] = [items[other], items[index]];
    }
    return items;
  };

  const decadeGroups = new Map<string, T[]>();
  for (const title of titles) {
    const year = Number(title.releaseDate.slice(0, 4));
    const decade = Number.isFinite(year) && year > 0 ? `${Math.floor(year / 10) * 10}s` : "Unknown";
    decadeGroups.set(decade, [...(decadeGroups.get(decade) || []), title]);
  }
  const groups = shuffle([...decadeGroups.entries()].map(([decade, movies]) => ({ decade, movies: shuffle(movies) })));
  const mixed: T[] = [];
  for (let index = 0; groups.some((group) => index < group.movies.length); index += 1) {
    for (const group of groups) if (group.movies[index]) mixed.push(group.movies[index]);
  }
  return mixed;
}
