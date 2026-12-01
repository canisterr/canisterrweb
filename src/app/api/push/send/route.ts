import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseUserId } from "@/lib/supabase/auth-server";
import { sendWebPushToUser } from "@/lib/web-push-server";

type PushSendBody = { userId?: string; title?: string; body?: string; url?: string; tag?: string; type?: string; notificationId?: string; test?: boolean };

export async function POST(request: NextRequest) {
  try {
    const senderId = await getSupabaseUserId(request);
    if (!senderId) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    const body = await request.json() as PushSendBody;
    const userId = body.userId?.trim();
    const title = body.title?.trim();
    const message = body.body?.trim();
    if (!userId || !title || !message) return NextResponse.json({ ok: false, error: "Missing required fields." }, { status: 400 });
    if (body.test && userId !== senderId) return NextResponse.json({ ok: false, error: "You can only test your own push subscription." }, { status: 403 });

    const db = createAdminClient();
    if (!body.test) {
      const { data: recentNotification, error: notificationError } = await db.from("notifications")
        .select("id").eq("user_id", userId).eq("from_user_id", senderId).eq("type", body.type || "")
        .gte("created_at", new Date(Date.now() - 5 * 60_000).toISOString()).limit(1).maybeSingle();
      if (notificationError) throw notificationError;
      if (!recentNotification) return NextResponse.json({ ok: false, error: "No matching notification was found." }, { status: 403 });
    }

    const result = await sendWebPushToUser(userId, { title, body: message, url: body.url, tag: body.tag || body.notificationId || body.type, type: body.type });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("Push send route failed:", error);
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Failed to send push notification." }, { status: 500 });
  }
}
