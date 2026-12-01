import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAdminIdentity } from "@/lib/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!await getAdminIdentity(request)) return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  const db = createAdminClient();
  const { data, error } = await db.from("user_reports").select("*").order("created_at", { ascending: false }).limit(300);
  if (error) {
    console.error("Admin report queue query failed:", error);
    return NextResponse.json({ error: "Could not load reports. Apply the user reports migration first." }, { status: 503 });
  }
  const ids = Array.from(new Set((data || []).flatMap((report) => [report.reporter_user_id, report.reported_user_id])));
  const { data: users, error: usersError } = ids.length
    ? await db.from("users").select("id,username,name,avatar_url").in("id", ids)
    : { data: [], error: null };
  if (usersError) return NextResponse.json({ error: "Could not load report accounts." }, { status: 503 });
  const userById = new Map((users || []).map((user) => [user.id, user]));
  const reports = (data || []).map((report) => ({
    ...report,
    reporter: userById.get(report.reporter_user_id) || null,
    reportedUser: userById.get(report.reported_user_id) || null,
  }));
  return NextResponse.json({ reports }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const admin = await getAdminIdentity(request);
  if (!admin) return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
  const reportId = typeof body.reportId === "string" ? body.reportId : "";
  const action = body.action;
  const moderatorNote = typeof body.moderatorNote === "string" ? body.moderatorNote.trim().slice(0, 500) : "";
  if (!reportId || !["warn", "block", "dismiss"].includes(String(action))) return NextResponse.json({ error: "Choose a report and moderation action." }, { status: 400 });

  const db = createAdminClient();
  const { data: report, error: reportError } = await db.from("user_reports").select("id,reported_user_id,status,target_label").eq("id", reportId).maybeSingle();
  if (reportError || !report) return NextResponse.json({ error: "Report not found." }, { status: 404 });
  if (report.status !== "pending") return NextResponse.json({ error: "This report has already been reviewed." }, { status: 409 });

  if (action === "block") {
    const { error } = await db.auth.admin.updateUserById(report.reported_user_id, { ban_duration: "876000h" });
    if (error) {
      console.error("Account block failed:", error);
      return NextResponse.json({ error: "Could not block this account." }, { status: 503 });
    }
  }

  if (action === "warn") {
    const warning = moderatorNote
      ? `Account warning: ${moderatorNote}`
      : `A moderator reviewed a report about “${report.target_label || "your activity"}” and issued a warning. Please follow Canisterr’s community guidelines.`;
    const { error } = await db.from("notifications").insert({
      user_id: report.reported_user_id,
      type: "moderation_warning",
      data: { title: "Account warning", content: warning },
    });
    if (error) {
      console.error("Warning notification failed:", error);
      return NextResponse.json({ error: "Could not deliver the warning." }, { status: 503 });
    }
  }

  const status = action === "dismiss" ? "dismissed" : "resolved";
  const { error: updateError } = await db.from("user_reports").update({
    status,
    action: action === "dismiss" ? null : action,
    moderator_note: moderatorNote,
    resolved_by: admin.uid,
    updated_at: new Date().toISOString(),
  }).eq("id", reportId).eq("status", "pending");
  if (updateError) {
    console.error("Report resolution update failed:", updateError);
    return NextResponse.json({ error: "The action ran, but the report status could not be updated." }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
