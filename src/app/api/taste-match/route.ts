import { NextResponse } from "next/server";
import { canReadDna } from "@/lib/dna-access";
import { getComputedDna } from "@/lib/cached-dna";
import { calculateTasteMatch } from "@/lib/movie-dna";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { user_a?: string; user_b?: string };
    if (typeof body.user_a !== "string" || typeof body.user_b !== "string" || !body.user_a || !body.user_b) {
      return NextResponse.json({ error: "user_a and user_b are required" }, { status: 400 });
    }

    if (!await canReadDna(request, [body.user_a, body.user_b])) {
      return NextResponse.json({ error: "Not found" }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
    }
    const [dnaA, dnaB] = await Promise.all([getComputedDna(body.user_a), getComputedDna(body.user_b)]);
    const result = calculateTasteMatch(dnaA, dnaB);

    return NextResponse.json({
      overall_score: result.overallScore,
      overall_percentage: Math.round(Math.max(0, result.overallScore) * 100),
      sub_scores: result.subScores,
      confidence: result.confidence,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Failed to calculate Taste Match:", error);
    return NextResponse.json({ error: "Failed to calculate Taste Match" }, { status: 500 });
  }
}
