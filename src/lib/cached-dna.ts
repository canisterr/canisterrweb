import "server-only";
import { getServerMovieLogs, getServerTasteProfile } from "./movie-dna-server";
import { computeMovieDna, contentToTitleFeatures } from "./movie-dna";
import { withUserComputationCache } from "./user-computation-cache";

export function getComputedDna(userId: string) {
  return withUserComputationCache(userId, "dna-v1", async () => {
    const logs = await getServerMovieLogs(userId);
    return computeMovieDna(logs.map((log) => ({
      title: contentToTitleFeatures(log.content as unknown as Record<string, unknown>, log.content_id, log.content_type),
      rating: log.reaction, loggedAt: log.watched_date || log.created_at,
    })));
  });
}

export function getComputedTasteDna(userId: string) {
  return withUserComputationCache(userId, "taste-dna-v1", async () => {
    const tastes = await getServerTasteProfile(userId);
    return computeMovieDna(tastes.map((taste) => ({
      title: contentToTitleFeatures(taste.content as unknown as Record<string, unknown>, taste.content_id, taste.content_type),
      rating: 2, loggedAt: taste.added_at,
    })));
  });
}
