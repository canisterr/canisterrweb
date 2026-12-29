import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAdminIdentity } from "@/lib/admin-auth";
import { readAllRows as readAll } from "@/lib/supabase/read-all";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
let cached: { expires: number; value: Record<string, unknown> } | null = null;

export async function GET(request: Request) {
  if (!await getAdminIdentity(request)) return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  if (cached && cached.expires > Date.now()) return NextResponse.json(cached.value, { headers: { "Cache-Control": "private, max-age=60" } });
  try {
    const db = createAdminClient();
    const since = Date.now() - 30 * 86_400_000;
    const { data: aggregate, error: aggregateError } = await db.rpc("admin_analytics_snapshot", { p_since: new Date(since).toISOString() });
    if (!aggregateError && aggregate) {
      cached = { value: aggregate as Record<string, unknown>, expires: Date.now() + 5 * 60 * 1000 };
      return NextResponse.json(aggregate, { headers: { "Cache-Control": "private, max-age=60" } });
    }
    // Rolling deployment: only a missing RPC may use the original, authorized path.
    if (aggregateError && !["PGRST202", "42883"].includes(aggregateError.code)) throw aggregateError;
    const [users, logs] = await Promise.all([
      readAll((from, to) => db.from("users").select("id,created_at").order("id").range(from, to)),
      readAll((from, to) => db.from("movie_logs").select("user_id,content_type,watched_date,watch_later").eq("watch_later", false).not("watched_date", "is", null).order("id").range(from, to)),
    ]);
    const activeIds = new Set<string>();
    const byUser = new Map<string, Set<string>>();
    let movieLogs = 0; let tvLogs = 0;
    for (const log of logs) {
      if (!log.user_id) continue;
      const timestamp = Date.parse(log.watched_date || "");
      if (Number.isFinite(timestamp) && timestamp >= since) activeIds.add(log.user_id);
      if (log.content_type === "tv") tvLogs++; else movieLogs++;
      const types = byUser.get(log.user_id) || new Set<string>();
      types.add(log.content_type === "tv" ? "tv" : "movie");
      byUser.set(log.user_id, types);
    }
    const newUsers30d = users.filter((user) => { const date = Date.parse(user.created_at || ""); return Number.isFinite(date) && date >= since; }).length;
    let movieOnly = 0; let tvOnly = 0; let both = 0; let noLogs = 0;
    for (const user of users) {
      const types = byUser.get(user.id);
      if (!types?.size) noLogs++;
      else if (types.has("movie") && types.has("tv")) both++;
      else if (types.has("tv")) tvOnly++;
      else movieOnly++;
    }
    const generatedAt = new Date().toISOString();
    const value = { totals: { users: users.length, newUsers30d, activeUsers30d: activeIds.size, logs: logs.length, movieLogs, tvLogs }, audience: { movieOnly, tvOnly, both, noLogs }, generatedAt };
    cached = { value, expires: Date.now() + 5 * 60 * 1000 };
    return NextResponse.json(value, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch (error) {
    console.error("Admin analytics query failed:", error);
    return NextResponse.json({ error: "Could not load analytics." }, { status: 503 });
  }
}
