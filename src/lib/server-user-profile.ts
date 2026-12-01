import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUsernameValidationError, normalizeUsernameKey } from "@/lib/username-utils";
import { normalizeUserRecord } from "@/lib/users";
import type { User } from "@/types";

type Options = { uid: string; preferredName?: string | null; preferredUsername?: string | null; strictPreferredUsername?: boolean };

function usernameSeed(value?: string | null) {
  return normalizeUsernameKey(value || "").replace(/[^a-z0-9_]/g, "").replace(/^_+|_+$/g, "");
}

async function usernameAvailable(db: ReturnType<typeof createAdminClient>, candidate: string, uid: string) {
  const { data, error } = await db.from("users").select("id").ilike("username", candidate).maybeSingle();
  if (error) throw error;
  return !data || data.id === uid;
}

export async function ensureUserProfileRecord(options: Options): Promise<User> {
  const db = createAdminClient();
  const authResult = await db.auth.admin.getUserById(options.uid);
  if (authResult.error) throw authResult.error;
  const authUser = authResult.data.user;
  const { data: stored, error } = await db.from("users").select("*").eq("id", options.uid).maybeSingle();
  if (error) throw error;

  const requested = usernameSeed(options.preferredUsername);
  const existing = usernameSeed(stored?.username);
  const emailName = usernameSeed(authUser.email?.split("@")[0]);
  const nameSeed = usernameSeed(options.preferredName) || usernameSeed(authUser.user_metadata?.username) || existing || emailName || "user";
  const tail = options.uid.replace(/[^a-z0-9]/gi, "").slice(-6).toLowerCase() || "cine";
  const candidates = options.strictPreferredUsername
    ? [requested]
    : [...new Set([existing, requested, emailName, nameSeed.slice(0, 14) + tail, `${nameSeed.slice(0, 16)}2`, `${nameSeed.slice(0, 16)}3`].filter(Boolean))];
  let username = "";
  for (const candidate of candidates) {
    const invalid = getUsernameValidationError(candidate);
    if (!candidate || invalid) continue;
    if (await usernameAvailable(db, candidate, options.uid)) { username = candidate; break; }
    if (options.strictPreferredUsername) throw new Error("Username already taken.");
  }
  if (!username) throw new Error(options.strictPreferredUsername ? "Username already taken." : "Unable to reserve a username for this account.");

  const authName = authUser.user_metadata?.name || authUser.user_metadata?.full_name || authUser.email?.split("@")[0] || "";
  const name = options.preferredName?.trim() || stored?.name?.trim() || String(authName).trim() || username;
  const profile = {
    id: options.uid,
    email: authUser.email || null,
    username,
    name,
    avatar_url: stored?.avatar_url || authUser.user_metadata?.avatar_url || authUser.user_metadata?.picture || null,
    created_at: stored?.created_at || authUser.created_at || new Date().toISOString(),
  };
  const { data: saved, error: saveError } = await db.from("users").upsert(profile, { onConflict: "id" }).select("*").single();
  if (saveError) {
    if (saveError.code === "23505") throw new Error("Username already taken.");
    throw saveError;
  }
  return normalizeUserRecord(options.uid, saved) as User;
}
