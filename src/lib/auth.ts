import type { User as SupabaseUser } from "@supabase/supabase-js";
import type { User as DBUser } from "@/types";
import { createClient } from "@/lib/supabase/client";
import { normalizeUserRecord } from "@/lib/users";
import { getUsernameValidationError, normalizeUsernameKey, isUsernameAvailable } from "@/lib/username-index";

export function getSignupPasswordError(password: string): string | null {
  return password.length >= 6 && /[A-Za-z]/.test(password) && /\d/.test(password)
    ? null
    : "Use at least 6 characters, including a letter and a number. Symbols are allowed.";
}

export function getAuthErrorMessage(error: unknown, action: "login" | "signup"): string {
  const value = error as { code?: string; message?: string } | null;
  const code = value?.code || "";
  const message = value?.message || "";
  const normalized = `${code} ${message}`.toLowerCase();

  if (normalized.includes("invalid_credentials") || normalized.includes("invalid login credentials")) return "The username/email or password is incorrect.";
  if (normalized.includes("email_not_confirmed")) return "Please verify your email before signing in.";
  if (normalized.includes("user_already_exists") || normalized.includes("email_exists") || normalized.includes("already registered")) return "An account already uses this email. Try logging in instead.";
  if (normalized.includes("weak_password")) return "Choose a stronger password with at least 6 characters.";
  if (normalized.includes("invalid email") || normalized.includes("email_address_invalid")) return "Enter a valid email address.";
  if (normalized.includes("over_request_rate_limit") || normalized.includes("too many requests")) return "Too many attempts. Wait a little, then try again.";
  if (normalized.includes("username")) return "That username is taken or unavailable. Try another one.";
  if (/network|fetch failed|failed to fetch/i.test(normalized)) return "We couldn’t connect. Check your internet connection and try again.";
  return message || (action === "login" ? "Login failed. Please try again." : "Sign up failed. Please try again.");
}

export async function signUp(
  email: string,
  password: string,
  username: string,
  name: string,
  acceptance: { termsAccepted: boolean; privacyAccepted: boolean }
) {
  if (!acceptance.termsAccepted || !acceptance.privacyAccepted) {
    throw new Error("Accept the Terms and Privacy Policy to create an account.");
  }
  const passwordError = getSignupPasswordError(password);
  if (passwordError) throw new Error(passwordError);
  const usernameError = getUsernameValidationError(username);
  if (usernameError) throw new Error(usernameError);

  const normalizedUsername = normalizeUsernameKey(username);
  if (!(await isUsernameAvailable(normalizedUsername))) throw new Error("Username already taken");

  const supabase = createClient();
  const { data, error } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      emailRedirectTo: `${window.location.origin}/auth/callback?flow=verify-email&next=/auth/email-verified`,
      data: {
        username: normalizedUsername,
        name: name.trim(),
        legal_acceptance: {
          terms_accepted: true,
          privacy_accepted: true,
          accepted_at: new Date().toISOString(),
        },
      },
    },
  });
  if (error) throw error;
  return data;
}

export async function signIn(identifier: string, password: string) {
  const value = identifier.trim();
  if (value.includes("@") && !value.startsWith("@")) {
    const { data, error } = await createClient().auth.signInWithPassword({ email: value.toLowerCase(), password });
    if (error) throw error;
    return data;
  }

  const response = await fetch("/api/auth/username-login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: value, password }),
  });
  const result = await response.json().catch(() => null) as { error?: string; session?: { access_token?: string; refresh_token?: string } } | null;
  if (!response.ok || !result?.session?.access_token || !result.session.refresh_token) {
    throw new Error(result?.error || "Username or password is incorrect.");
  }
  const { data, error } = await createClient().auth.setSession({ access_token: result.session.access_token, refresh_token: result.session.refresh_token });
  if (error) throw error;
  return data;
}

export async function signInWithGoogle() {
  const { error } = await createClient().auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${window.location.origin}/auth/callback?next=/dashboard` },
  });
  if (error) throw error;
}

export async function completeGoogleSignup(
  user: SupabaseUser,
  username: string,
  name: string,
  acceptance: { termsAccepted: boolean; privacyAccepted: boolean }
) {
  if (!acceptance.termsAccepted || !acceptance.privacyAccepted) {
    throw new Error("Accept the Terms and Privacy Policy to create an account.");
  }
  const usernameError = getUsernameValidationError(username);
  if (usernameError) throw new Error(usernameError);
  const normalizedUsername = normalizeUsernameKey(username);
  if (!(await isUsernameAvailable(normalizedUsername))) throw new Error("Username already taken");
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error("Your session expired. Sign in again and retry.");
  const response = await fetch("/api/auth/complete-signup", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({
      username: normalizedUsername,
      name: name.trim() || user.user_metadata?.name || user.email?.split("@")[0] || "User",
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(payload?.error || "Could not finish setting up your account.");
  }
}

export async function sendResetPasswordEmail(email: string) {
  const { error } = await createClient().auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: `${window.location.origin}/auth/callback?next=/auth/reset-password`,
  });
  if (error) throw error;
}

export async function signOut() {
  const { error } = await createClient().auth.signOut();
  if (error) throw error;
}

function userFromAuth(authUser: SupabaseUser): DBUser {
  const profileName = authUser.user_metadata?.name || authUser.user_metadata?.full_name || authUser.email?.split("@")[0] || "User";
  return normalizeUserRecord(authUser.id, {
    id: authUser.id,
    username: authUser.user_metadata?.username,
    name: profileName,
    avatar_url: authUser.user_metadata?.avatar_url || authUser.user_metadata?.picture || null,
    created_at: authUser.created_at || new Date().toISOString(),
  }) as DBUser;
}

export async function ensureCurrentUserProfile(authUser: SupabaseUser): Promise<DBUser> {
  const supabase = createClient();
  const { data, error } = await supabase.from("users").select("*").eq("id", authUser.id).maybeSingle();
  if (error) throw error;
  if (data) return normalizeUserRecord(authUser.id, data) as DBUser;

  const fallback = userFromAuth(authUser);
  const { error: insertError } = await supabase.from("users").insert({
    id: authUser.id,
    name: fallback.name,
    avatar_url: fallback.avatar_url,
  });
  if (insertError) throw insertError;
  return fallback;
}

export async function getCurrentUser(): Promise<DBUser | null> {
  const supabase = createClient();
  const { data: { user: authUser }, error: authError } = await supabase.auth.getUser();
  if (authError || !authUser) return null;
  try {
    return await ensureCurrentUserProfile(authUser);
  } catch {
    return userFromAuth(authUser);
  }
}

export async function checkUsernameAvailability(username: string) {
  if (getUsernameValidationError(username)) return false;
  try {
    return await isUsernameAvailable(username);
  } catch {
    return false;
  }
}
