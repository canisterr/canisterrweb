import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUsernameValidationError, normalizeUsernameKey } from "@/lib/username-utils";

type Body = { idToken?: string; username?: string };
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let body: Body;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
  const token = body.idToken?.trim() || request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return NextResponse.json({ error: "Missing Supabase access token." }, { status: 400 });
  const raw = body.username || "";
  const username = normalizeUsernameKey(raw);
  const validationError = getUsernameValidationError(raw);
  if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });
  try {
    const db = createAdminClient();
    const { data: authData, error: authError } = await db.auth.getUser(token);
    if (authError || !authData.user) return NextResponse.json({ error: "Invalid or expired access token." }, { status: 401 });
    const { error } = await db.from("users").update({ username }).eq("id", authData.user.id);
    if (error?.code === "23505") return NextResponse.json({ error: "Username already taken." }, { status: 409 });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Username update failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
