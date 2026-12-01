import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensureUserProfileRecord } from "@/lib/server-user-profile";

type EnsureProfileBody = {
  idToken?: string;
  name?: string;
};

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let body: EnsureProfileBody;

  try {
    body = (await request.json()) as EnsureProfileBody;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const idToken = body.idToken?.trim();
  if (!idToken) {
    return NextResponse.json({ error: "Missing Supabase access token." }, { status: 400 });
  }

  try {
    const { data, error } = await createAdminClient().auth.getUser(idToken);
    if (error || !data.user) return NextResponse.json({ error: "Invalid or expired access token." }, { status: 401 });
    const user = await ensureUserProfileRecord({
      uid: data.user.id,
      preferredName: body.name,
    });

    return NextResponse.json({ ok: true, user });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Profile repair failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
