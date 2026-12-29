import "server-only";
import { unstable_cache, revalidateTag } from "next/cache";

import { createAdminClient } from "@/lib/supabase/admin";
import { GAME_MOVIE_COOLDOWN_MS } from "@/lib/games/movie-cooldown";
import { normalizeGameAnswer } from "@/lib/games/types";
import { readAllRows } from "@/lib/supabase/read-all";

type Row = Record<string, any>;
export type GameOwner = { userId: string | null; guestId: string | null };

const CATALOGUE_TAG = "game-title-catalogue-v1";
// Shared title facts only: daily answers, progress, ownership and cooldowns stay fresh/private.
const readCatalogue = unstable_cache(async () => {
  const rows = await readAllRows((from, to) => createAdminClient().from("game_catalogue")
    .select("id,data").order("id").range(from, to));
  return Object.fromEntries(rows.map((row) => [row.id, row.data]));
}, ["game-title-catalogue-v1"], { revalidate: 300, tags: [CATALOGUE_TAG] });

function isMissingRpc(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && ["PGRST202", "42883"].includes(String((error as { code?: unknown }).code)));
}

class Snapshot {
  constructor(private readonly value: any) {}
  val() { return this.value; }
  exists() { return this.value !== null && this.value !== undefined; }
  child(key: string) { return new Snapshot(this.value?.[key] ?? null); }
}

function gameOwner(ownerPath: string) {
  const [kind, id] = ownerPath.split("/");
  if (kind === "users") return { user_id: id, guest_id: null };
  if (kind === "guests") return { user_id: null, guest_id: id };
  return null;
}

async function getValue(path: string): Promise<any> {
  const db = createAdminClient();
  const parts = path.split("/").filter(Boolean);
  const [root, key, sub, leaf, kind] = parts;
  if (root !== "games") return null;
  if (key === "catalogue") {
    if (!sub) return readCatalogue();
    let query = db.from("game_catalogue").select("id,data");
    if (sub) query = query.eq("id", sub);
    const { data, error } = await query;
    if (error) throw error;
    if (sub) return data?.[0]?.data ?? null;
    return Object.fromEntries((data || []).map((row: Row) => [row.id, row.data]));
  }
  if (key === "daily") {
    let query = db.from("game_daily").select("game_date,category,kind,data");
    if (sub && /^\d{4}-\d{2}-\d{2}$/.test(sub)) query = query.eq("game_date", sub);
    if (sub && !/^\d{4}-\d{2}-\d{2}$/.test(sub)) query = query.gte("game_date", sub);
    const { data, error } = await query;
    if (error) throw error;
    if (!sub) return Object.fromEntries(Object.entries((data || []).reduce((all: Row, row: Row) => {
      (all[row.game_date] ||= {})[row.category] ||= {};
      all[row.game_date][row.category][row.kind] = row.data;
      return all;
    }, {})));
    const rows = (data || []).filter((row: Row) => /^\d{4}-\d{2}-\d{2}$/.test(sub) && row.game_date === sub);
    if (parts.length === 5) return rows.find((row: Row) => row.category === leaf && row.kind === kind)?.data ?? null;
    if (parts.length === 3 && sub.match(/^\d{4}-/)) return rows.reduce((all: Row, row: Row) => { (all[row.category] ||= {})[row.kind] = row.data; return all; }, {});
    if (parts.length === 4) return rows.filter((row: Row) => row.category === leaf).reduce((all: Row, row: Row) => { all[row.kind] = row.data; return all; }, {});
    return null;
  }
  if (key === "movieCooldown") {
    const { data, error } = await db.from("game_movie_cooldown").select("content_id,used_at").gt("used_at", new Date(Date.now() - GAME_MOVIE_COOLDOWN_MS).toISOString());
    if (error) throw error;
    const now = Date.now();
    return Object.fromEntries((data || []).flatMap((row: Row) => {
      const expiry = Date.parse(row.used_at) + GAME_MOVIE_COOLDOWN_MS;
      return expiry > now ? [[String(row.content_id), expiry]] : [];
    }));
  }
  if (key === "grids" && sub) {
    const { data, error } = await db.from("game_grids").select("data,created_at").eq("id", sub).maybeSingle();
    if (error) throw error;
    return data?.data ?? null;
  }
  if (key === "sessions" && sub) {
    const owner = gameOwner(`${sub}/${leaf || ""}`);
    if (!owner) return null;
    let query = db.from("game_sessions").select("category,kind,data,session_date");
    query = owner.user_id ? query.eq("user_id", owner.user_id) : query.eq("guest_id", owner.guest_id);
    const sessionDate = parts[4];
    if (sessionDate && /^\d{4}-\d{2}-\d{2}$/.test(sessionDate)) query = query.eq("session_date", sessionDate);
    if (parts[5]) query = query.eq("category", parts[5]);
    if (parts[6]) query = query.eq("kind", parts[6]);
    const { data, error } = await query;
    if (error) throw error;
    if (parts.length === 7) return data?.find((row: Row) => row.category === parts[5] && row.kind === parts[6])?.data ?? null;
    if (parts.length === 5) return (data || []).reduce((all: Row, row: Row) => { (all[row.category] ||= {})[row.kind] = row.data; return all; }, {});
    return (data || []).reduce((all: Row, row: Row) => {
      const day = (all[row.session_date] ||= {});
      (day[row.category] ||= {})[row.kind] = row.data;
      return all;
    }, {});
  }
  if (key === "streaks" && sub) {
    const owner = gameOwner(`${sub}/${leaf || ""}`);
    if (!owner?.user_id) return null;
    const { data, error } = await db.from("game_streaks").select("kind,data").eq("user_id", owner.user_id);
    if (error) throw error;
    return Object.fromEntries((data || []).map((row: Row) => [row.kind, row.data]));
  }
  if (key === "meta") {
    const { data, error } = await db.from("site_settings").select("value").eq("key", "games_meta").maybeSingle();
    if (error) throw error;
    return data?.value ?? null;
  }
  return null;
}

async function setValue(path: string, value: any): Promise<void> {
  const db = createAdminClient();
  const parts = path.split("/").filter(Boolean);
  const [root, key, sub, leaf, kind] = parts;
  if (root !== "games") return;
  if (key === "catalogue") {
    try {
    if (sub) {
      if (value === null) { const { error } = await db.from("game_catalogue").delete().eq("id", sub); if (error) throw error; }
      else { const { error } = await db.from("game_catalogue").upsert({ id: sub, data: value, updated_at: new Date().toISOString() }); if (error) throw error; }
      return;
    }
    const rows = Object.entries(value || {}).map(([id, data]) => ({ id, data, updated_at: new Date().toISOString() }));
    const { error: clearError } = await db.from("game_catalogue").delete().neq("id", "");
    if (clearError) throw clearError;
    if (rows.length) { const { error } = await db.from("game_catalogue").upsert(rows); if (error) throw error; }
    return;
    } finally {
      // No stale-while-revalidate after editorial corrections or failed partial writes.
      revalidateTag(CATALOGUE_TAG, { expire: 0 });
    }
  }
  if (key === "daily" && sub) {
    if (parts.length === 3) { await persistDailyGames(sub, value, null); return; }
    if (leaf && !kind) { await persistDailyGames(sub, value, leaf); return; }
    if (leaf && kind) {
      if (value === null) {
        const { error } = await db.from("game_daily").delete().eq("game_date", sub).eq("category", leaf).eq("kind", kind);
        if (error) throw error;
      } else {
        await persistDailyGames(sub, { [kind]: value }, leaf, kind);
      }
      return;
    }
  }
  if (key === "grids" && sub) { const { error } = await db.from("game_grids").upsert({ id: sub, data: value }); if (error) throw error; return; }
  if (key === "sessions" && sub) {
    const owner = gameOwner(`${sub}/${leaf || ""}`);
    if (!owner || !parts[6]) return;
    const sessionDate = parts[4];
    const category = parts[5];
    const gameKind = parts[6];
    if (!category || !gameKind) return;
    const row = { ...owner, session_date: sessionDate, category, kind: gameKind, data: value, updated_at: new Date().toISOString() };
    const conflict = owner.user_id ? "user_id,session_date,category,kind" : "guest_id,session_date,category,kind";
    const { error } = await db.from("game_sessions").upsert(row as any, { onConflict: conflict });
    if (error) throw error;
    return;
  }
  if (key === "streaks" && sub && leaf && kind) {
    const owner = gameOwner(`${sub}/${leaf}`);
    if (!owner?.user_id) return;
    const { error } = await db.from("game_streaks").upsert({ user_id: owner.user_id, kind, data: value, updated_at: new Date().toISOString() }, { onConflict: "user_id,kind" });
    if (error) throw error;
    return;
  }
  if (key === "meta") { const { error } = await db.from("site_settings").upsert({ key: "games_meta", value, updated_at: new Date().toISOString() }); if (error) throw error; }
  if (key === "movieCooldown") {
    const rows = Object.entries(value || {}).map(([content_id, expiry]) => ({ content_id: Number(content_id), used_at: new Date(Number(expiry) - GAME_MOVIE_COOLDOWN_MS).toISOString() }));
    if (rows.length) { const { error } = await db.from("game_movie_cooldown").upsert(rows, { onConflict: "content_id" }); if (error) throw error; }
  }
}

async function updateValue(path: string, patch: Row): Promise<void> {
  const current = await getValue(path);
  await setValue(path, { ...(current && typeof current === "object" ? current : {}), ...patch });
}

function puzzleMovieIds(kind: string, data: any): number[] {
  const ids = kind === "reveal"
    ? data?.answerMediaType === "movie" ? [Number(data.answerTmdbId)] : []
    : kind === "connection" && Array.isArray(data?.pair)
      ? data.pair.filter((item: Row) => item?.mediaType === "movie").map((item: Row) => Number(item.tmdbId))
      : [];
  return [...new Set<number>(ids.filter((id: number) => Number.isSafeInteger(id) && id > 0))];
}

async function persistDailyGames(
  date: string,
  value: any,
  categoryScope: string | null,
  kindScope?: string,
): Promise<void> {
  const db = createAdminClient();
  let query = db.from("game_daily").select("game_date,category,kind,data").eq("game_date", date);
  if (categoryScope) query = query.eq("category", categoryScope);
  const { data: existingRows, error: readError } = await query;
  if (readError) throw readError;

  const incoming: Array<{ category: string; kind: string; data: any }> = [];
  if (categoryScope && kindScope) {
    incoming.push({ category: categoryScope, kind: kindScope, data: value[kindScope] });
  } else if (categoryScope) {
    for (const [gameKind, data] of Object.entries(value || {})) incoming.push({ category: categoryScope, kind: gameKind, data });
  } else {
    for (const [category, kinds] of Object.entries(value || {}) as Array<[string, any]>) {
      for (const [gameKind, data] of Object.entries(kinds || {})) incoming.push({ category, kind: gameKind, data });
    }
  }

  const wanted = new Set(incoming.map((row) => `${row.category}\u0000${row.kind}`));
  for (const row of incoming) {
    if (!row.data || !["reveal", "connection"].includes(row.kind)) continue;
    const old = (existingRows || []).find((candidate) => candidate.category === row.category && candidate.kind === row.kind);
    if (old && JSON.stringify(old.data) === JSON.stringify(row.data)) continue;
    const sameMovieIds = old && JSON.stringify(puzzleMovieIds(row.kind, old.data)) === JSON.stringify(puzzleMovieIds(row.kind, row.data));
    if (sameMovieIds) {
      const { error } = await db.from("game_daily").upsert({ game_date: date, category: row.category, kind: row.kind, data: row.data }, { onConflict: "game_date,category,kind" });
      if (error) throw error;
      continue;
    }

    const { data: scheduled, error } = await db.rpc("schedule_game_puzzle", {
      p_game_date: date,
      p_category: row.category,
      p_kind: row.kind,
      p_data: row.data,
      p_movie_ids: puzzleMovieIds(row.kind, row.data),
    });
    if (error) {
      if (!isMissingRpc(error)) throw error;
      // Older projects can still seed games before migration 010 is applied.
      const { error: fallbackError } = await db.from("game_daily").upsert({ game_date: date, category: row.category, kind: row.kind, data: row.data }, { onConflict: "game_date,category,kind" });
      if (fallbackError) throw fallbackError;
      continue;
    }
    if (scheduled !== true) throw new Error(`Puzzle scheduling conflict for ${date}/${row.category}/${row.kind}.`);
  }

  // A date or category set replaces that scope, matching the old database adapter.
  if (kindScope) return;
  const stale = (existingRows || []).filter((row) => !wanted.has(`${row.category}\u0000${row.kind}`));
  if (stale.length) {
    for (const row of stale) {
      const { error } = await db.from("game_daily").delete().eq("game_date", date).eq("category", row.category).eq("kind", row.kind);
      if (error) throw error;
    }
  }
}

function reference(path: string, range?: { start?: string; end?: string }) {
  return {
    get: async () => {
      if (path === "games/daily" && range) {
        const db = createAdminClient();
        let query = db.from("game_daily").select("game_date,category,kind,data").gte("game_date", range.start || "0000-01-01").lte("game_date", range.end || "9999-12-31");
        const { data, error } = await query;
        if (error) throw error;
        const byDate = (data || []).reduce((all: Row, row: Row) => { ((all[row.game_date] ||= {})[row.category] ||= {})[row.kind] = row.data; return all; }, {});
        return new Snapshot(byDate);
      }
      return new Snapshot(await getValue(path));
    },
    set: (value: any) => setValue(path, value),
    update: (value: Row) => updateValue(path, value),
    remove: () => setValue(path, null),
    transaction: async (updater: (current: any) => any) => {
      const current = await getValue(path);
      const next = updater(current);
      if (next === undefined) return { committed: false, snapshot: new Snapshot(current) };
      if (path === "games/movieCooldown") {
        const { error } = await createAdminClient().rpc("record_game_movie_cooldowns", { p_entries: next || {} });
        if (error && !isMissingRpc(error)) throw error;
        // Preserve local compatibility until migration 202611300010 is applied.
        if (error) {
          await setValue(path, next);
          return { committed: true, snapshot: new Snapshot(next) };
        }
        return { committed: true, snapshot: new Snapshot(await getValue(path)) };
      }
      const parts = path.split("/").filter(Boolean);
      if (parts[0] === "games" && parts[1] === "daily" && /^\d{4}-\d{2}-\d{2}$/.test(parts[2] || "") && parts.length === 4) {
        await persistDailyGames(parts[2], next, parts[3]);
        return { committed: true, snapshot: new Snapshot(await getValue(path)) };
      }
      await setValue(path, next);
      return { committed: true, snapshot: new Snapshot(next) };
    },
    orderByKey() { return this; },
    startAt(value: string) { range = { ...range, start: value }; return this; },
    endAt(value: string) { range = { ...range, end: value }; return this; },
  };
}

export function getSupabaseGameDatabase() {
  return { ref: (path: string) => reference(path) };
}

export async function getSupabaseGameUserId(token: string | null): Promise<string | null> {
  if (!token) return null;
  const { data, error } = await createAdminClient().auth.getUser(token);
  return error ? null : data.user?.id || null;
}

export async function submitSupabaseGameGuess(
  owner: GameOwner,
  date: string,
  category: string,
  kind: string,
  guess: string,
  acceptedAnswers: string[],
  pointsPerSolve: number,
) {
  if (!owner.userId && !owner.guestId) throw new Error("A valid game session is required.");
  const { data, error } = await createAdminClient().rpc("submit_game_guess", {
    p_user_id: owner.userId,
    p_guest_id: owner.guestId,
    p_session_date: date,
    p_category: category,
    p_kind: kind,
    p_guess: guess,
    p_guess_normalized: normalizeGameAnswer(guess),
    p_accepted_normalized: acceptedAnswers.map(normalizeGameAnswer),
    p_points_per_solve: pointsPerSolve,
    p_attempt_limit: kind === "reveal" ? 6 : 3,
  });
  if (error) throw error;
  return data as { conflict: "complete" | "duplicate" | null; session: { attempts: number; complete: boolean; won: boolean; score: number; answers: string[]; completedAt: number | null } };
}
