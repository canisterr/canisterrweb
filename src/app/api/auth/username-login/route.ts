import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeUsernameKey } from "@/lib/username-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const genericError = "Username or password is incorrect.";

export async function POST(request: Request) {
  let body: { username?: unknown; password?: unknown };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: genericError }, { status: 400 }); }

  const rawUsername = typeof body.username === "string" ? body.username : "";
  const username = normalizeUsernameKey(rawUsername);
  const password = typeof body.password === "string" ? body.password : "";
  if (!username || !password || username.length > 64 || password.length > 1024) {
    return NextResponse.json({ error: genericError }, { status: 401 });
  }

  try {
    const admin = createAdminClient();
    const { data: profile, error: profileError } = await admin.from("users").select("id,email").eq("username", username).maybeSingle();
    if (profileError) throw profileError;

    let email = typeof profile?.email === "string" ? profile.email : "";
    if (!email && typeof profile?.id === "string") {
      const { data, error } = await admin.auth.admin.getUserById(profile.id);
      if (error) throw error;
      email = data.user?.email || "";
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!supabaseUrl || !publishableKey) throw new Error("Supabase client credentials are not configured.");
    const authClient = createClient(supabaseUrl, publishableKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const loginEmail = email || "unknown-user@invalid.invalid";
    const { data, error } = await authClient.auth.signInWithPassword({ email: loginEmail, password });
    if (!profile || error || !data.session) return NextResponse.json({ error: genericError }, { status: 401 });

    return NextResponse.json({ session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token } }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not sign in right now. Please try again." }, { status: 503 });
  }
}
