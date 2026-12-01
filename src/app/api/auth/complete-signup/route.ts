import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensureUserProfileRecord } from "@/lib/server-user-profile";
import { PRIVACY_POLICY_VERSION, TERMS_VERSION } from "@/lib/legal-versions";
import { getUsernameValidationError, normalizeUsernameKey } from "@/lib/username-utils";

type CompleteSignupBody = {
  idToken?: string;
  username?: string;
  name?: string;
  termsAccepted?: boolean;
  privacyAccepted?: boolean;
};

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let body: CompleteSignupBody;

  try {
    body = (await request.json()) as CompleteSignupBody;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const authorization = request.headers.get("authorization") || "";
  const bearerToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  const idToken = body.idToken?.trim() || bearerToken;
  const rawUsername = body.username || "";
  const username = normalizeUsernameKey(rawUsername);
  const name = body.name?.trim() || "";

  if (!idToken) {
    return NextResponse.json({ error: "Missing Supabase access token." }, { status: 400 });
  }

  const usernameError = getUsernameValidationError(rawUsername);
  if (usernameError) {
    return NextResponse.json({ error: usernameError }, { status: 400 });
  }

  if (!name) {
    return NextResponse.json({ error: "Full name is required." }, { status: 400 });
  }
  if (body.termsAccepted !== true || body.privacyAccepted !== true) {
    return NextResponse.json({ error: "Accept the current Terms and Privacy Policy." }, { status: 400 });
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.auth.getUser(idToken);
    if (error || !data.user) return NextResponse.json({ error: "Invalid or expired access token." }, { status: 401 });
    await ensureUserProfileRecord({
      uid: data.user.id,
      preferredUsername: username,
      preferredName: name,
      strictPreferredUsername: true,
    });
    const acceptedAt = new Date().toISOString();
    const { error: legalError } = await admin.from("users").update({ legal_acceptance: {
      terms_version: TERMS_VERSION,
      privacy_policy_version: PRIVACY_POLICY_VERSION,
      terms_accepted_at: acceptedAt,
      privacy_accepted_at: acceptedAt,
      age_eligibility_clause_accepted_with_terms: true,
    } }).eq("id", data.user.id);
    if (legalError) throw legalError;

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Profile creation failed.";
    const status = message === "Username already taken." ? 409 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
