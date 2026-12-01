import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export async function getSupabaseUserId(request: Request): Promise<string | null> {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;
  const { data, error } = await createAdminClient().auth.getUser(token);
  return error ? null : data.user?.id || null;
}
