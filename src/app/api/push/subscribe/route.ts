import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseUserId } from "@/lib/supabase/auth-server";

type SubscriptionBody = { subscription?: { endpoint?: string; expirationTime?: number | null; keys?: { p256dh?: string; auth?: string } } };

export async function POST(request: NextRequest) {
  const userId = await getSupabaseUserId(request);
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await request.json() as SubscriptionBody;
    const sub = body.subscription;
    if (!sub?.endpoint?.startsWith("https://") || !sub.keys?.p256dh || !sub.keys.auth) return NextResponse.json({ error: "Invalid push subscription." }, { status: 400 });
    const db = createAdminClient();
    const { error } = await db.from("push_subscriptions").upsert({
      user_id: userId,
      endpoint: sub.endpoint,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      expiration_time: sub.expirationTime || null,
      user_agent: request.headers.get("user-agent"),
      updated_at: new Date().toISOString(),
    }, { onConflict: "endpoint" });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save subscription." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const userId = await getSupabaseUserId(request);
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await request.json() as { endpoint?: string };
    if (!body.endpoint) return NextResponse.json({ error: "Missing endpoint." }, { status: 400 });
    const { error } = await createAdminClient().from("push_subscriptions").delete().eq("user_id", userId).eq("endpoint", body.endpoint);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not remove subscription." }, { status: 500 });
  }
}
