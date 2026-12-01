import { createClient } from "@/lib/supabase/client";
import { getUsernameValidationError, normalizeUsernameKey } from "@/lib/username-utils";

export { getUsernameValidationError, normalizeUsernameKey } from "@/lib/username-utils";

export async function isUsernameAvailable(username: string): Promise<boolean> {
  const normalized = normalizeUsernameKey(username);
  if (!normalized) return true;
  const { data, error } = await createClient().rpc("is_username_available", {
    input_username: normalized,
  });
  if (error) throw error;
  return data === true;
}

// Username uniqueness lives on the users table's case-insensitive unique index.
// Keep this helper during the service migration so profile updates remain safe.
export async function syncUsernameIndex(_userId: string, _username: string, _previousUsername?: string | null) {
  return;
}
