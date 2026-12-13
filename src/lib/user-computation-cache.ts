import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// Only the service role reads these results. Authorization belongs at each caller.
export async function withUserComputationCache<T>(userId: string, key: string, compute: () => Promise<T>, maxAgeSeconds = 86400): Promise<T> {
  const db = createAdminClient();
  const { data: state, error } = await db.from("user_activity_versions").select("revision").eq("user_id", userId).maybeSingle();
  // Rolling deployments remain functional before the migration is installed.
  if (error) return compute();
  const revision = state?.revision || 0;
  const { data: cached } = await db.from("user_computation_cache").select("payload")
    .eq("user_id", userId).eq("cache_key", key).eq("revision", revision)
    .gt("expires_at", new Date().toISOString()).maybeSingle();
  if (cached) return cached.payload as T;
  const result = await compute();
  const { data: after, error: afterError } = await db.from("user_activity_versions").select("revision").eq("user_id", userId).maybeSingle();
  if (!afterError && (after?.revision || 0) === revision) {
    const tomorrow = new Date();
    tomorrow.setUTCHours(24, 0, 0, 0);
    await db.from("user_computation_cache").upsert({
      user_id: userId, cache_key: key, revision, expires_at: new Date(Math.min(tomorrow.getTime(), Date.now() + maxAgeSeconds * 1000)).toISOString(), payload: result,
    });
  }
  return result;
}
