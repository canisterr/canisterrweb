import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseUserId } from "@/lib/supabase/auth-server";

export async function canReadDna(request: Request, targetIds: string[]): Promise<boolean> {
  if (targetIds.some((id) => !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))) return false;
  const viewerId = await getSupabaseUserId(request);
  const db = createAdminClient();
  const ids = [...new Set([...targetIds, ...(viewerId ? [viewerId] : [])])];
  const { data: profiles, error } = await db.from("users").select("id,username,settings").in("id", ids);
  if (error) throw error;
  const viewer = profiles?.find((profile) => profile.id === viewerId);
  const { data: follows, error: followError } = viewerId
    ? await db.from("follows").select("following_id").eq("follower_id", viewerId).eq("status", "accepted").in("following_id", targetIds)
    : { data: [], error: null };
  if (followError) throw followError;
  return targetIds.every((id) => {
    const target = profiles?.find((profile) => profile.id === id);
    if (!target) return false;
    if (viewerId === id) return true;
    const blocked = (owner: typeof target | undefined, other: typeof target | undefined) =>
      Boolean(other?.username && (owner?.settings?.social?.blockedUsers || []).some((name: string) => name.toLowerCase() === other.username.toLowerCase()));
    if (blocked(target, viewer) || blocked(viewer, target)) return false;
    return ["profileVisibility", "logVisibility"].every((surface) => {
      const visibility = target.settings?.privacy?.[surface] || "public";
      return visibility === "public" || (visibility === "followers" && follows?.some((row) => row.following_id === id));
    });
  });
}
