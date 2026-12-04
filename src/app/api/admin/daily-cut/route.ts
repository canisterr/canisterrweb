import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAdminIdentity } from "@/lib/admin-auth";
import { getIstDate } from "@/lib/daily-cut-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!await getAdminIdentity(request)) return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  try {
    const db = createAdminClient();
    const [today, last, editions, pending, usage, logs] = await Promise.all([
      db.from("daily_cut_editions").select("edition_date,status,edition_number,generated_at,published_at,model").eq("edition_date", getIstDate()).maybeSingle(),
      db.from("daily_cut_editions").select("edition_date,status,generated_at,published_at").in("status", ["published", "partial"]).order("edition_date", { ascending: false }).limit(1).maybeSingle(),
      db.from("daily_cut_editions").select("id", { count: "exact", head: true }).in("status", ["published", "partial"]),
      db.from("daily_cut_events").select("id,category,title,description,event_year,source_urls,evidence,created_at").eq("verification_status", "pending").order("created_at", { ascending: false }).limit(50),
      db.from("daily_cut_usage").select("daily_period,daily_ai_attempts,monthly_period,monthly_ai_attempts,monthly_tokens,active_lease_until").eq("singleton", true).maybeSingle(),
      db.from("daily_cut_generation_logs").select("status,error_code,created_at,completed_at,model").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    const failure = [today.error, last.error, editions.error, pending.error, usage.error, logs.error].find(Boolean);
    if (failure) throw failure;
    return NextResponse.json({ today: today.data, lastSuccess: last.data, publishedCount: editions.count || 0, pending: pending.data || [], usage: usage.data, lastLog: logs.data, aiEnabled: process.env.DAILY_CUT_AI_ENABLED === "true", provider: process.env.DAILY_CUT_AI_PROVIDER || "openrouter", automationConfigured: Boolean(process.env.DAILY_CUT_AUTOMATION_CONFIGURED) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Daily Cut admin status unavailable:", error instanceof Error ? error.message : "database_error");
    return NextResponse.json({ error: "Daily Cut tables are unavailable. Apply the Daily Cut migration first." }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  if (!await getAdminIdentity(request)) return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
  const id = typeof body.id === "string" ? body.id : "";
  const status = body.status;
  if (!id || !["verified", "rejected"].includes(String(status))) return NextResponse.json({ error: "Choose a candidate and approve or reject it." }, { status: 400 });
  const db = createAdminClient();
  const { error } = await db.from("daily_cut_events").update({ verification_status: status, updated_at: new Date().toISOString() }).eq("id", id).eq("verification_status", "pending");
  if (error) return NextResponse.json({ error: "Could not update candidate verification." }, { status: 503 });
  return NextResponse.json({ ok: true });
}
