import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getIstDate } from "@/lib/daily-cut-core";

export const runtime = "nodejs";
export const revalidate = 300;

export async function GET() {
  try {
    const db = createAdminClient();
    const { data, error } = await db.from("daily_cut_editions").select("edition_date,edition_number,headline,content,status").eq("edition_date", getIstDate()).in("status", ["published", "partial"]).maybeSingle();
    if (error) throw error;
    const content = data?.content && typeof data.content === "object" ? data.content as { onThisDay?: unknown; releaseAnniversaries?: unknown; hiddenGem?: unknown } : {};
    const onThisDay = Array.isArray(content.onThisDay) ? content.onThisDay : [];
    const releases = Array.isArray(content.releaseAnniversaries) ? content.releaseAnniversaries : [];
    return NextResponse.json({ edition: data ? { edition_date: data.edition_date, edition_number: data.edition_number, headline: data.headline, status: data.status, featured: onThisDay[0] || releases[0] || null, hiddenGem: content.hiddenGem || null } : null }, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
  } catch {
    return NextResponse.json({ edition: null }, { status: 200, headers: { "Cache-Control": "public, s-maxage=60" } });
  }
}
