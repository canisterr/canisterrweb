import "server-only";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseUserId } from "@/lib/supabase/auth-server";
import type { MovieLog, User } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const emptyStats = { bad: 0, average: 0, good: 0, masterpiece: 0, total: 0, totalLogs: 0, totalWatched: 0 };

type Profile = { id: string; username?: string | null; name?: string | null; avatar_url?: string | null; created_at?: string; settings?: Record<string, any> };

export async function GET(request: Request) {
  try {
    const viewerId = await getSupabaseUserId(request);
    const url = new URL(request.url);
    const contentId = Number(url.searchParams.get("contentId") || 0);
    const contentType = url.searchParams.get("contentType") === "tv" ? "tv" : "movie";
    if (!Number.isSafeInteger(contentId) || contentId <= 0) return NextResponse.json({ logs: [], stats: emptyStats }, { headers: { "Cache-Control": "private, no-store" } });

    const db = createAdminClient();
    const [{ data: rows, error: logsError }, { data: followRows, error: followError }] = await Promise.all([
      db.from("movie_logs").select("*").eq("content_id", contentId).eq("content_type", contentType).eq("watch_later", false).not("watched_date", "is", null).order("watched_date", { ascending: false }).order("created_at", { ascending: false }),
      viewerId ? db.from("follows").select("following_id").eq("follower_id", viewerId).eq("status", "accepted") : Promise.resolve({ data: [], error: null }),
    ]);
    if (logsError) throw logsError;
    if (followError) throw followError;
    const contentLogs = (rows || []) as MovieLog[];
    const ids = [...new Set([...contentLogs.map((row) => row.user_id), ...(viewerId ? [viewerId] : [])])];
    const { data: profiles, error: profileError } = ids.length
      ? await db.from("users").select("id,username,name,avatar_url,created_at,settings").in("id", ids)
      : { data: [], error: null };
    if (profileError) throw profileError;
    const profileById = new Map(((profiles || []) as Profile[]).map((profile) => [profile.id, profile]));
    const followed = new Set((followRows || []).map((row: { following_id: string }) => row.following_id));
    const viewer = viewerId ? profileById.get(viewerId) : undefined;
    const visibility = (ownerId: string) => profileById.get(ownerId)?.settings?.privacy?.logVisibility || "public";
    const blocked = (ownerId: string) => {
      if (!viewer || ownerId === viewerId) return false;
      const owner = profileById.get(ownerId);
      const viewerBlocks = viewer.settings?.social?.blockedUsers || [];
      const ownerBlocks = owner?.settings?.social?.blockedUsers || [];
      return Boolean((owner?.username && viewerBlocks.some((name: string) => name.toLowerCase() === owner.username?.toLowerCase())) ||
        (viewer.username && ownerBlocks.some((name: string) => name.toLowerCase() === viewer.username?.toLowerCase())));
    };
    const aggregate = contentLogs.filter((log) => {
      const mode = visibility(log.user_id);
      if (mode === "private") return log.user_id === viewerId;
      if (mode === "followers") return log.user_id === viewerId || followed.has(log.user_id);
      return true;
    });
    const visible = viewerId ? contentLogs.filter((log) => log.user_id === viewerId || (followed.has(log.user_id) && visibility(log.user_id) !== "private" && !blocked(log.user_id))) : [];
    const logs = visible.map((log) => {
      const profile = profileById.get(log.user_id);
      const user: User = { id: log.user_id, username: profile?.username || log.user_id, name: profile?.name || profile?.username || "User", avatar_url: profile?.avatar_url || null, created_at: profile?.created_at || log.created_at };
      return { ...log, user };
    });
    const bad = aggregate.filter((log) => log.reaction === 0).length;
    const average = aggregate.filter((log) => log.reaction === 1.5).length;
    const good = aggregate.filter((log) => log.reaction === 1).length;
    const masterpiece = aggregate.filter((log) => log.reaction === 2).length;
    return NextResponse.json({ logs, stats: { bad, average, good, masterpiece, total: bad + average + good + masterpiece, totalLogs: aggregate.length, totalWatched: new Set(aggregate.map((log) => log.user_id)).size } }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Failed to load content activity:", error);
    return NextResponse.json({ logs: [], stats: emptyStats }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
  }
}
