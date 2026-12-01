import "server-only";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseUserId } from "@/lib/supabase/auth-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(request: Request) {
  const uid = await getSupabaseUserId(request);
  if (!uid) return NextResponse.json({ error: "Sign in again to delete your logs." }, { status: 401 });
  try {
    const db = createAdminClient();
    const { count, error: countError } = await db.from("movie_logs").select("id", { count: "exact", head: true }).eq("user_id", uid);
    if (countError) throw countError;
    const { error } = await db.from("movie_logs").delete().eq("user_id", uid);
    if (error) throw error;
    return NextResponse.json({ ok: true, deletedCount: count || 0 }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Log deletion failed:", error);
    return NextResponse.json({ error: "Could not delete your logs. Please try again." }, { status: 503 });
  }
}
