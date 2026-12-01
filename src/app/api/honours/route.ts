import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseUserId } from "@/lib/supabase/auth-server";
import { getHonoursForUser, recalculateHonoursForUser } from "@/lib/server-honours";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const viewerId = await getSupabaseUserId(request);
  if (!viewerId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const userId = request.nextUrl.searchParams.get("userId") || viewerId;
  if (userId !== viewerId) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  try {
    const honours = await getHonoursForUser(viewerId);
    return NextResponse.json({ honours }, { headers: { "Cache-Control": "private, no-store" } });
  } catch { return NextResponse.json({ error: "unavailable" }, { status: 503 }); }
}

export async function POST(request: NextRequest) {
  const userId = await getSupabaseUserId(request);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    let body: { acceptedFollowId?: unknown } = {};
    try { body = await request.json(); } catch { /* Self recalculation needs no request body. */ }
    if (typeof body.acceptedFollowId === "string") {
      const { data: follow, error } = await createAdminClient().from("follows").select("follower_id,following_id,status").eq("id", body.acceptedFollowId).maybeSingle();
      if (error) throw error;
      if (!follow || follow.following_id !== userId || follow.status !== "accepted") return NextResponse.json({ error: "forbidden" }, { status: 403 });
      await recalculateHonoursForUser(follow.follower_id);
      return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
    }
    const honours = await recalculateHonoursForUser(userId);
    return NextResponse.json({ honours }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Honours recalculation failed:", error);
    return NextResponse.json({ error: "Could not recalculate honours.", ...(process.env.NODE_ENV !== "production" ? { detail: error instanceof Error ? error.message : String(error) } : {}) }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  const userId = await getSupabaseUserId(request);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let body: { pins?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
  if (!Array.isArray(body.pins) || body.pins.length > 3 || body.pins.some((id) => typeof id !== "string")) return NextResponse.json({ error: "Choose up to three honours." }, { status: 400 });
  const pins = [...new Set(body.pins as string[])];
  try {
    const db = createAdminClient();
    const [{ data: profile, error: profileError }, { data: honours, error: honoursError }] = await Promise.all([
      db.from("users").select("id").eq("id", userId).maybeSingle(),
      db.from("honours").select("achievements").eq("user_id", userId).maybeSingle(),
    ]);
    if (profileError) throw profileError;
    if (honoursError) throw honoursError;
    if (!profile) return NextResponse.json({ error: "Profile not found." }, { status: 404 });
    const unlocked = (honours?.achievements || {}) as Record<string, { unlocked?: boolean }>;
    if (pins.some((id) => !unlocked[id]?.unlocked)) return NextResponse.json({ error: "Only unlocked honours can be pinned." }, { status: 400 });
    const { error } = await db.from("honours").upsert({ user_id: userId, achievements: honours?.achievements || {}, pins, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) throw error;
    return NextResponse.json({ pins });
  } catch { return NextResponse.json({ error: "Could not save pinned honours." }, { status: 503 }); }
}
