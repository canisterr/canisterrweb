import "server-only";
import { readAllRows } from "@/lib/supabase/read-all";
import { withUserComputationCache } from "./user-computation-cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { calculateHonourMetrics, type HonourMetadata } from "@/lib/honours-calculator";
import { evaluateHonours, HONOUR_DEFINITIONS, HONOUR_TIERS, type HonourProgress } from "@/lib/honours-engine";
import type { MovieLog, User } from "@/types";

type PersistedHonour = HonourProgress & { unlockedAt?: string | null };

function definitionRecords() {
  return HONOUR_DEFINITIONS.map((definition) => ({ id: definition.id, data: { ...definition, tierDetails: HONOUR_TIERS[definition.tier] } }));
}

let populationRefresh: Promise<void> | null = null;

function refreshEligibleUserCounts(now: Date) {
  if (populationRefresh) return populationRefresh;
  const work = updateEligibleUserCounts(now).finally(() => { populationRefresh = null; });
  populationRefresh = work;
  return work;
}

async function updateEligibleUserCounts(now: Date) {
  const db = createAdminClient();
  const { data: oldStats, error: statsError } = await db.from("honour_stats").select("honour_id,metadata");
  if (statsError) throw statsError;
  // Check persisted freshness across instances; no shared user/session data is cached.
  if (HONOUR_DEFINITIONS.every((definition) => {
    const row = oldStats?.find((item) => item.honour_id === definition.id);
    const updated = Date.parse(String((row?.metadata as Record<string, unknown> | null)?.eligibility_updated_at || ""));
    const age = now.getTime() - updated;
    return Number.isFinite(updated) && age >= 0 && age < 60_000;
  })) return;
  const thresholds = Object.values(HONOUR_TIERS).map((tier) => tier.minimumMembershipDays);
  const { data: population, error: populationError } = await db.rpc("honour_population_snapshot", {
    p_minimum_days: thresholds, p_now: now.toISOString(),
  });
  const counts = new Map<number, number>();
  let unlockRows: Array<{ honour_id: string }> = [];
  let aggregateUnlocks: Record<string, number> | null = null;
  if (!populationError && population) {
    const result = population as { eligible: Record<string, number>; unlocked: Record<string, number> };
    for (const [tier, definition] of Object.entries(HONOUR_TIERS)) counts.set(Number(tier), Number(result.eligible[definition.minimumMembershipDays] || 0));
    aggregateUnlocks = result.unlocked;
  } else {
    if (populationError && !["PGRST202", "42883"].includes(populationError.code)) throw populationError;
    // Preserve complete counts on installations awaiting the additive migration.
    const [rows, unlocks] = await Promise.all([
      readAllRows((from, to) => db.from("users").select("id,created_at").order("id").range(from, to)),
      readAllRows((from, to) => db.from("honour_unlocks").select("honour_id,user_id").order("honour_id").order("user_id").range(from, to)),
    ]);
    unlockRows = unlocks;
    for (const [tier, definition] of Object.entries(HONOUR_TIERS)) counts.set(Number(tier), rows.filter((row) => {
      const created = Date.parse(row.created_at || "");
      return Number.isFinite(created) && now.getTime() - created >= definition.minimumMembershipDays * 86_400_000;
    }).length);
  }
  const oldMetadata = new Map((oldStats || []).map((row) => [row.honour_id, row.metadata as Record<string, unknown>]));
  const unlocked = new Map<string, number>(Object.entries(aggregateUnlocks || {}));
  for (const row of unlockRows || []) unlocked.set(row.honour_id, (unlocked.get(row.honour_id) || 0) + 1);
  const stats = HONOUR_DEFINITIONS.map((definition) => ({ honour_id: definition.id, unlocked_count: unlocked.get(definition.id) || 0, metadata: { ...(oldMetadata.get(definition.id) || {}), eligible_count: counts.get(definition.tier) || 0, eligibility_updated_at: now.toISOString() } }));
  const { error: upsertError } = await db.from("honour_stats").upsert(stats, { onConflict: "honour_id" });
  if (upsertError) throw upsertError;
}

export async function recalculateHonoursForUser(userId: string) {
  let recalculated = false;
  const result = await withUserComputationCache(userId, "honours-v1", async () => {
    recalculated = true;
    return calculateAndPersistHonours(userId);
  }, 60);
  return { ...result, newlyUnlocked: recalculated ? result.newlyUnlocked : [] };
}

async function calculateAndPersistHonours(userId: string) {
  const db = createAdminClient();
  const [userResult, logsResult, followsResult, metaResult, existingResult] = await Promise.all([
    db.from("users").select("id,username,name,avatar_url,created_at,bio").eq("id", userId).maybeSingle(),
    readAllRows((from, to) => db.from("movie_logs")
      .select("id,user_id,content_id,content_type,watched_date,reaction,notes,watch_later,season,episode,imported_from_csv,created_at,updated_at")
      .eq("user_id", userId).order("id").range(from, to)).then((data) => ({ data, error: null })),
    db.from("follows").select("id", { count: "exact", head: true }).eq("follower_id", userId).eq("status", "accepted"),
    db.from("watched_movies_meta").select("story_details").eq("user_id", userId).maybeSingle(),
    db.from("honours").select("achievements,pins").eq("user_id", userId).maybeSingle(),
  ]);
  for (const result of [userResult, logsResult, followsResult, metaResult, existingResult]) if (result.error) throw result.error;
  if (!userResult.data) throw new Error("Profile not found");
  const row = userResult.data;
  const user = { id: row.id, username: row.username || "", name: row.name || "", avatar_url: row.avatar_url || null, created_at: row.created_at, bio: row.bio || "" } as User;
  const logs = (logsResult.data || []) as MovieLog[];
  const storyDetails = (metaResult.data?.story_details || {}) as Record<string, HonourMetadata>;
  const metadataByMediaKey: Record<string, HonourMetadata | null> = {};
  for (const [key, value] of Object.entries(storyDetails)) {
    const separator = key.lastIndexOf("_");
    if (separator < 0) continue;
    const mediaType = key.slice(0, separator);
    const mediaId = key.slice(separator + 1);
    if ((mediaType === "movie" || mediaType === "tv") && /^\d+$/.test(mediaId)) metadataByMediaKey[`${mediaType}:${mediaId}`] = value;
  }
  const metrics = calculateHonourMetrics({ user, logs, metadataByMediaKey, followingCount: followsResult.count || 0 });
  const calculated = evaluateHonours(metrics, user.created_at);
  const old = existingResult.data || { achievements: {}, pins: [] };
  const oldAchievements = (old.achievements || {}) as Record<string, PersistedHonour>;
  const nowDate = new Date();
  const now = nowDate.toISOString();
  await refreshEligibleUserCounts(nowDate);
  const nextAchievements: Record<string, PersistedHonour> = {};
  const newlyUnlocked: HonourProgress[] = [];

  const unlockWrites: Array<{ honour_id: string; user_id: string; unlocked_at: string }> = [];
  const notificationWrites: Array<Record<string, unknown>> = [];
  for (const item of calculated) {
    const previous = oldAchievements[item.id];
    const wasUnlocked = Boolean(previous?.unlocked || previous?.unlockedAt);
    const unlocked = wasUnlocked || item.unlocked;
    const unlockedAt = previous?.unlockedAt || (unlocked && !wasUnlocked ? now : null);
    const saved = { ...item, unlocked, unlockedAt };
    nextAchievements[item.id] = saved;
    if (unlocked && !wasUnlocked) {
      newlyUnlocked.push(item);
      notificationWrites.push({ user_id: userId, type: "honour_unlocked", data: { title: `Honour unlocked: ${item.name}`, body: item.description, url: `/profile/${encodeURIComponent(user.username)}?tab=honours` }, created_at: now });
    }
    if (unlocked) unlockWrites.push({ honour_id: item.id, user_id: userId, unlocked_at: unlockedAt || now });
  }
  if (notificationWrites.length) {
    const { error } = await db.from("notifications").insert(notificationWrites);
    if (error) console.warn("Honour notification insert failed:", error.message);
  }
  if (unlockWrites.length) {
    const { error } = await db.from("honour_unlocks").upsert(unlockWrites, { onConflict: "honour_id,user_id", ignoreDuplicates: true });
    if (error) throw error;
  }

  const { data: statRows, error: statsError } = await db.from("honour_stats").select("honour_id,unlocked_count,metadata");
  if (statsError) throw statsError;
  const statsById = new Map((statRows || []).map((stat) => [stat.honour_id, stat]));
  const rarity: Record<string, number> = {};
  for (const { id } of HONOUR_DEFINITIONS) {
    const stat = statsById.get(id);
    const eligible = Number((stat?.metadata as Record<string, unknown> | null)?.eligible_count || 0);
    const unlockedCount = Number(stat?.unlocked_count || 0);
    rarity[id] = eligible ? Math.min(100, Math.round(unlockedCount / eligible * 1000) / 10) : 0;
  }
  const { error: saveError } = await db.from("honours").upsert({ user_id: userId, achievements: nextAchievements, pins: old.pins || [], updated_at: now }, { onConflict: "user_id" });
  if (saveError) throw saveError;
  return { achievements: nextAchievements, pins: old.pins || [], rarity, metrics, newlyUnlocked: newlyUnlocked.map(({ id }) => id) };
}

export async function getHonoursForUser(userId: string) {
  const db = createAdminClient();
  const [{ data, error }, { data: stats, error: statsError }] = await Promise.all([
    db.from("honours").select("achievements,pins").eq("user_id", userId).maybeSingle(),
    db.from("honour_stats").select("honour_id,unlocked_count,metadata"),
  ]);
  if (error) throw error;
  if (statsError) throw statsError;
  if (!data) return null;
  const rarity: Record<string, number> = {};
  for (const stat of stats || []) {
    const eligible = Number((stat.metadata as Record<string, unknown> | null)?.eligible_count || 0);
    rarity[stat.honour_id] = eligible ? Math.min(100, Math.round(Number(stat.unlocked_count || 0) / eligible * 1000) / 10) : 0;
  }
  return { ...data, rarity };
}
