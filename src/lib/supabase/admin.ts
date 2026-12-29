import "server-only";
import { createClient } from "@supabase/supabase-js";

function newAdminClient(url: string, key: string) {
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

let cached: { url: string; key: string; client: ReturnType<typeof newAdminClient> } | undefined;

export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error("Supabase admin access is not configured on the server.");
  }

  if (cached?.url === url && cached.key === key) return cached.client;
  const client = newAdminClient(url, key);
  // This client never adopts a user's session. Token verification still passes
  // each request's bearer token explicitly to getUser; auth decisions are not cached.
  cached = { url, key, client };
  return client;
}
