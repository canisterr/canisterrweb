import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { FeaturedList } from "@/lib/featured-lists";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const PUBLIC_CACHE = "public, s-maxage=300, stale-while-revalidate=1800";

export async function GET() {
  try {
    const { data, error } = await createAdminClient().from("home_featured_lists").select("id,data");
    if (error) throw error;

    const today = new Date().toISOString().slice(0, 10);
    const lists = (data || [])
      .map((row) => ({ ...(row.data as FeaturedList), id: row.id }))
      .filter((list) => list.items?.length && (!list.expires_at || list.expires_at >= today))
      .sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));

    return NextResponse.json({ lists }, { headers: { "Cache-Control": PUBLIC_CACHE } });
  } catch {
    return NextResponse.json({ lists: [] }, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
  }
}
