import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type TargetType = "profile" | "log" | "list" | "comment" | "share_comment";
const reasons = new Set(["harassment", "hate", "spam", "inappropriate", "other"]);

async function getReporter(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;
  const { data, error } = await createAdminClient().auth.getUser(token);
  return error || !data.user ? null : data.user;
}

export async function POST(request: Request) {
  const reporter = await getReporter(request);
  if (!reporter) return NextResponse.json({ error: "Sign in to report this content." }, { status: 401 });

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid report." }, { status: 400 }); }
  const targetType = body.targetType as TargetType;
  const targetId = typeof body.targetId === "string" ? body.targetId.trim() : "";
  const reason = typeof body.reason === "string" ? body.reason : "";
  const details = typeof body.details === "string" ? body.details.trim().slice(0, 1000) : "";
  if (!["profile", "log", "list", "comment", "share_comment"].includes(targetType) || !targetId || targetId.length > 100 || !reasons.has(reason)) {
    return NextResponse.json({ error: "Choose a reason and try again." }, { status: 400 });
  }

  const db = createAdminClient();
  let reportedUserId = "";
  let targetLabel = "";
  let targetUrl = "";
  if (targetType === "profile") {
    const { data } = await db.from("users").select("id,username,name").eq("username", targetId.toLowerCase()).maybeSingle();
    reportedUserId = data?.id || "";
    targetLabel = data ? `@${data.username}` : "Profile";
    targetUrl = data ? `/profile/${encodeURIComponent(data.username)}` : "";
  } else if (targetType === "log") {
    const { data } = await db.from("movie_logs").select("id,user_id,title_snapshot,content_summary").eq("id", targetId).maybeSingle();
    reportedUserId = data?.user_id || "";
    const summary = data?.content_summary && typeof data.content_summary === "object" ? data.content_summary as { title?: string } : null;
    targetLabel = data?.title_snapshot || summary?.title || "Log";
    targetUrl = data ? `/logs/${data.id}` : "";
  } else if (targetType === "list") {
    const { data } = await db.from("lists").select("id,owner_id,name").eq("id", targetId).maybeSingle();
    reportedUserId = data?.owner_id || "";
    targetLabel = data?.name || "List";
    targetUrl = data ? `/lists/${data.id}` : "";
  } else if (targetType === "comment") {
    const { data } = await db.from("log_comments").select("id,user_id,content,log_id").eq("id", targetId).maybeSingle();
    reportedUserId = data?.user_id || "";
    targetLabel = data?.content?.slice(0, 120) || "Comment";
    targetUrl = data ? `/logs/${data.log_id}?comment=${data.id}` : "";
  } else {
    const { data } = await db.from("share_replies").select("id,sender_id,content,share_id").eq("id", targetId).maybeSingle();
    reportedUserId = data?.sender_id || "";
    targetLabel = data?.content?.slice(0, 120) || "Shared comment";
    targetUrl = data ? `/share?share_id=${data.share_id}&panel=history` : "";
  }

  if (!reportedUserId) return NextResponse.json({ error: "That content is no longer available." }, { status: 404 });
  if (reportedUserId === reporter.id) return NextResponse.json({ error: "You can’t report your own content." }, { status: 400 });

  const { error } = await db.from("user_reports").insert({
    reporter_user_id: reporter.id,
    reported_user_id: reportedUserId,
    target_type: targetType,
    target_id: targetId,
    target_label: targetLabel,
    target_url: targetUrl,
    reason,
    details,
  });
  if (error?.code === "23505") return NextResponse.json({ error: "You’ve already reported this item. Our team will review it." }, { status: 409 });
  if (error) {
    console.error("Report creation failed:", error);
    return NextResponse.json({ error: "Could not send the report. Please try again." }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
