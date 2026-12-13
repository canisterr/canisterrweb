import { NextResponse } from "next/server";
import { canReadDna } from "@/lib/dna-access";
import { getComputedDna, getComputedTasteDna } from "@/lib/cached-dna";
import { topDnaFeatures } from "@/lib/movie-dna";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    const { userId } = await params;
    if (!userId) return NextResponse.json({ error: "userId is required" }, { status: 400 });

    if (!await canReadDna(request, [userId])) {
      return NextResponse.json({ error: "Not found" }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
    }
    const [dna, prior] = await Promise.all([getComputedDna(userId), getComputedTasteDna(userId)]);

    return NextResponse.json({
      ...dna,
      top_genres: topDnaFeatures(dna, "genres"),
      top_keywords: topDnaFeatures(dna, "keywords"),
      top_directors: topDnaFeatures(dna, "director"),
      prior_log_count: prior.logCount,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Failed to compute Movie DNA:", error);
    return NextResponse.json({ error: "Failed to compute Movie DNA" }, { status: 500 });
  }
}
