import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

function safeNextPath(value: string | null): string {
  return value?.startsWith("/") && !value.startsWith("//") ? value : "/dashboard";
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const next = safeNextPath(request.nextUrl.searchParams.get("next"));
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const requestedType = request.nextUrl.searchParams.get("type");
  const allowedTypes: EmailOtpType[] = ["signup", "invite", "magiclink", "recovery", "email_change", "email"];
  const isEmailVerification = request.nextUrl.searchParams.get("flow") === "verify-email" || next === "/auth/email-verified";
  const supabase = await createClient();
  let error: Error | null = null;

  if (code) {
    ({ error } = await supabase.auth.exchangeCodeForSession(code));
  } else if (tokenHash && requestedType && allowedTypes.includes(requestedType as EmailOtpType)) {
    ({ error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: requestedType as EmailOtpType }));
  } else {
    error = new Error("Missing or unsupported confirmation token.");
  }

  if (error) return NextResponse.redirect(new URL("/auth/verification-error", request.url));
  if (isEmailVerification) {
    await supabase.auth.signOut();
    return NextResponse.redirect(new URL("/auth/email-verified", request.url));
  }
  return NextResponse.redirect(new URL(next, request.url));
}
