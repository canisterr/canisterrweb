import "server-only";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseUserId } from "@/lib/supabase/auth-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const uid = await getSupabaseUserId(request);
  if (!uid) return NextResponse.json({ error: "Sign in to download your data." }, { status: 401 });
  try {
    const db = createAdminClient();
    const authResult = await db.auth.admin.getUserById(uid);
    if (authResult.error) throw authResult.error;
    const [user, logs, watched, tastes, signature, follows, sentShares, receivedShares, notifications, honors, unlocks] = await Promise.all([
      db.from("users").select("*").eq("id", uid).maybeSingle(),
      db.from("movie_logs").select("*").eq("user_id", uid),
      db.from("watched_movies").select("*").eq("user_id", uid),
      db.from("user_tastes").select("*").eq("user_id", uid),
      db.from("taste_signatures").select("*").eq("user_id", uid).maybeSingle(),
      db.from("follows").select("*").or(`follower_id.eq.${uid},following_id.eq.${uid}`),
      db.from("shares").select("*").eq("sender_id", uid),
      db.from("shares").select("*").eq("receiver_id", uid),
      db.from("notifications").select("*").eq("user_id", uid),
      db.from("honours").select("*").eq("user_id", uid).maybeSingle(),
      db.from("honour_unlocks").select("*").eq("user_id", uid),
    ]);
    const errors = [user, logs, watched, tastes, signature, follows, sentShares, receivedShares, notifications, honors, unlocks].filter((r) => r.error);
    if (errors.length) throw errors[0].error;
    const shareIds = [...(sentShares.data || []), ...(receivedShares.data || [])].map((row) => row.id);
    const [ownedLists, collaborations, comments, likes, saves] = await Promise.all([
      db.from("lists").select("*").eq("owner_id", uid),
      db.from("list_collaborators").select("*").eq("user_id", uid),
      db.from("log_comments").select("*").eq("user_id", uid),
      db.from("log_likes").select("*").eq("user_id", uid),
      db.from("log_saves").select("*").eq("user_id", uid),
    ]);
    const extraErrors = [ownedLists, collaborations, comments, likes, saves].filter((r) => r.error);
    if (extraErrors.length) throw extraErrors[0].error;
    const listIds = (ownedLists.data || []).map((row) => row.id);
    const [items, replies] = await Promise.all([
      listIds.length ? db.from("list_items").select("*").in("list_id", listIds) : Promise.resolve({ data: [], error: null }),
      shareIds.length ? db.from("share_replies").select("*").in("share_id", shareIds) : Promise.resolve({ data: [], error: null }),
    ]);
    if (items.error) throw items.error;
    if (replies.error) throw replies.error;
    const exported = {
      exported_at: new Date().toISOString(),
      account: { id: uid, email: authResult.data.user.email || null, profile: user.data },
      movie_logs: logs.data || [], watched_movies: watched.data || [], tastes: tastes.data || [],
      taste_signature: signature.data, follows: follows.data || [],
      shares: { sent: sentShares.data || [], received: receivedShares.data || [] },
      share_replies: replies.data || [],
      lists: ownedLists.data || [], list_items: items.data || [], collaborations: collaborations.data || [],
      comments: comments.data || [], likes: likes.data || [], saves: saves.data || [],
      notifications: notifications.data || [], honours: honors.data, honour_unlocks: unlocks.data || [],
    };
    return new NextResponse(JSON.stringify(exported, null, 2), {
      status: 200,
      headers: { "Cache-Control": "private, no-store", "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="canisterr-data-${uid}.json"` },
    });
  } catch (error) {
    console.error("Account data export failed:", error);
    return NextResponse.json({ error: "Could not prepare your data export." }, { status: 503 });
  }
}
