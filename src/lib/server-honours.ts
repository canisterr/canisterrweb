import "server-only";
import { withUserComputationCache } from "./user-computation-cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { calculateHonourMetrics, type HonourMetadata } from "@/lib/honours-calculator";
import { evaluateHonours, HONOUR_DEFINITIONS, HONOUR_TIERS, type HonourProgress } from "@/lib/honours-engine";
import type { MovieLog, User } from "@/types";

type PersistedHonour = HonourProgress & { unlockedAt?: string | null };

function definitionRecords() {
  return HONOUR_DEFINITIONS.map((definition) => ({ id: definition.id, data: { ...definition, tierDetails: HONOUR_TIERS[definition.tier] } }));
}

async function refreshEligibleUserCounts(now: Date) {
  const db = createAdminClient();
  const [{ data: rows, error }, { data: oldStats, error: statsError }, { data: unlockRows, error: unlockError }] = await Promise.all([
    db.from("users").select("created_at"),
    db.from("honour_stats").select("honour_id,metadata"),
    db.from("honour_unlocks").select("honour_id"),
  ]);
  if (error) throw error;
  if (statsError) throw statsError;
  if (unlockError) throw unlockError;
  const counts = new Map<number, number>(Object.keys(HONOUR_TIERS).map((tier) => [Number(tier), 0]));
  for (const { created_at } of rows || []) {
    const createdAt = Date.parse(created_at || "");
    if (!Number.isFinite(createdAt) || createdAt > now.getTime()) continue;
    for (const [tierKey, tier] of Object.entries(HONOUR_TIERS)) {
      if (now.getTime() - createdAt >= tier.minimumMembershipDays * 86_400_000) {
        const tierId = Number(tierKey);
        counts.set(tierId, (counts.get(tierId) || 0) + 1);
      }
    }
  }
  const oldMetadata = new Map((oldStats || []).map((row) => [row.honour_id, row.metadata as Record<string, unknown>]));
  const unlocked = new Map<string, number>();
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
    db.from("movie_logs").select("*").eq("user_id", userId),
    db.from("follows").select("id").eq("follower_id", userId).eq("status", "accepted"),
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
  const metrics = calculateHonourMetrics({ user, logs, metadataByMediaKey, followingCount: (followsResult.data || []).length });
  const calculated = evaluateHonours(metrics, user.created_at);
  const old = existingResult.data || { achievements: {}, pins: [] };
  const oldAchievements = (old.achievements || {}) as Record<string, PersistedHonour>;
  const nowDate = new Date();
  const now = nowDate.toISOString();
  await refreshEligibleUserCounts(nowDate);
  const nextAchievements: Record<string, PersistedHonour> = {};
  const newlyUnlocked: HonourProgress[] = [];

  for (const item of calculated) {
    const previous = oldAchievements[item.id];
    const wasUnlocked = Boolean(previous?.unlocked || previous?.unlockedAt);
    const unlocked = wasUnlocked || item.unlocked;
    const unlockedAt = previous?.unlockedAt || (unlocked && !wasUnlocked ? now : null);
    const saved = { ...item, unlocked, unlockedAt };
    nextAchievements[item.id] = saved;
    if (unlocked && !wasUnlocked) {
      newlyUnlocked.push(item);
      await db.from("notifications").insert({ user_id: userId, type: "honour_unlocked", data: { title: `Honour unlocked: ${item.name}`, body: item.description, url: `/profile/${encodeURIComponent(user.username)}?tab=honours` }, created_at: now }).then(({ error }) => { if (error) console.warn("Honour notification insert failed:", error.message); });
    }
    if (unlocked) await db.from("honour_unlocks").upsert({ honour_id: item.id, user_id: userId, unlocked_at: unlockedAt || now }, { onConflict: "honour_id,user_id", ignoreDuplicates: true });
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
