import { createClient } from "@/lib/supabase/client";

export interface MatchScorePoint { date: string; score: number; }
function orderedPair(userAId: string, userBId: string): [string, string] {
  return [userAId, userBId].sort() as [string, string];
}

export async function recordMatchScorePoint(userAId: string, userBId: string, score: number): Promise<void> {
  if (userAId === userBId) return;
  const [user_low, user_high] = orderedPair(userAId, userBId);
  const { error } = await createClient().from("match_history").upsert({
    user_low, user_high, match_date: new Date().toISOString().slice(0, 10), data: { score },
  }, { onConflict: "user_low,user_high,match_date" });
  if (error) console.warn("recordMatchScorePoint: failed to write", error);
}

export async function getMatchScoreHistory(userAId: string, userBId: string): Promise<MatchScorePoint[]> {
  if (userAId === userBId) return [];
  const [user_low, user_high] = orderedPair(userAId, userBId);
  const { data, error } = await createClient().from("match_history").select("match_date,data")
    .eq("user_low", user_low).eq("user_high", user_high).order("match_date", { ascending: true }).limit(30);
  if (error) { console.warn("getMatchScoreHistory: failed to read", error); return []; }
  return (data || []).map((row) => ({ date: row.match_date, score: Number(row.data?.score || 0) }));
}
