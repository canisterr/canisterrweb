import "server-only";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseUserId } from "@/lib/supabase/auth-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const uid = await getSupabaseUserId(request);
  if (!uid) return NextResponse.json({ error: "Your session expired. Sign in again and retry." }, { status: 401 });
  try {
    const { error } = await createAdminClient().auth.admin.deleteUser(uid);
    if (error) throw error;
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Account deletion failed:", error);
    return NextResponse.json({ error: "Could not complete account deletion. Please contact support." }, { status: 503 });
  }
}
