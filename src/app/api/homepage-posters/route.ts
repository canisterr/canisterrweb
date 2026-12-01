import { NextResponse } from "next/server";
import { getHomepagePosters } from "@/lib/posters";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const posters = await getHomepagePosters();
  return NextResponse.json(posters, {
    headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" },
  });
}
