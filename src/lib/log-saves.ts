import { createClient } from "@/lib/supabase/client";

export async function saveLog(logId: string, userId: string): Promise<void> {
  const { error } = await createClient().from("log_saves").upsert({ log_id: logId, user_id: userId }, { onConflict: "log_id,user_id" });
  if (error) throw error;
}

export async function unsaveLog(logId: string, userId: string): Promise<void> {
  const { error } = await createClient().from("log_saves").delete().eq("log_id", logId).eq("user_id", userId);
  if (error) throw error;
}

export async function getLogSaves(logId: string, userId: string): Promise<{ count: number; saved: boolean }> {
  const supabase = createClient();
  const [{ count, error: countError }, { data, error }] = await Promise.all([
    supabase.from("log_saves").select("user_id", { count: "exact", head: true }).eq("log_id", logId),
    supabase.from("log_saves").select("user_id").eq("log_id", logId).eq("user_id", userId).maybeSingle(),
  ]);
  if (countError) throw countError;
  if (error) throw error;
  return { count: count || 0, saved: Boolean(data) };
}
