import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseGameDatabase } from "@/lib/games/supabase-db";

export type GameStreakKind = "reveal" | "connection" | "grid";
export type GameStreak = { current: number; best: number; lastPlayedDate: string };

export function previousGameDate(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00.000Z`) - 86_400_000).toISOString().slice(0, 10);
}

export function activeGameStreak(streak: GameStreak | null | undefined, today: string): number {
  if (!streak?.lastPlayedDate) return 0;
  return streak.lastPlayedDate === today || streak.lastPlayedDate === previousGameDate(today)
    ? Math.max(0, Number(streak.current) || 0)
    : 0;
}

export async function recordGameStreak(ownerKey: string, kind: GameStreakKind, date: string): Promise<number> {
  if (!ownerKey.startsWith("users/")) return 0;
  const userId = ownerKey.slice("users/".length);
  const { data, error } = await createAdminClient().rpc("record_game_streak", {
    p_user_id: userId,
    p_kind: kind,
    p_game_date: date,
  });
  if (!error) return Math.max(0, Number((data as GameStreak | null)?.current) || 0);
  if (!error || !["PGRST202", "42883"].includes(error.code || "")) throw error;

  // Temporary compatibility for a project that has not applied migration 010 yet.
  const db = getSupabaseGameDatabase();
  const ref = db.ref(`games/streaks/${ownerKey}/${kind}`);
  const current = (await ref.get()).val() as GameStreak | null;
  if (current?.lastPlayedDate === date) return Math.max(0, Number(current.current) || 0);
  const currentCount = current?.lastPlayedDate === previousGameDate(date)
    ? Math.max(0, Number(current.current) || 0) + 1
    : 1;
  const next = { current: currentCount, best: Math.max(Number(current?.best) || 0, currentCount), lastPlayedDate: date };
  await ref.set(next);
  return currentCount;
}
