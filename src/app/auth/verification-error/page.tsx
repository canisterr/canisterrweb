import Link from "next/link";
import AuthShell from "@/components/auth/AuthShell";

export default function VerificationErrorPage() {
  return (
    <AuthShell mode="login">
      <div className="text-center">
        <p className="text-xs font-bold uppercase tracking-[.2em] text-[#ff9b52]">Verification link</p>
        <h1 className="mt-3 text-2xl font-bold tracking-tight">This link could not be verified</h1>
        <p className="mt-3 text-sm leading-6 text-white/55">The link may have expired or already been used. Try signing in if you already verified your email, or create a new verification email.</p>
        <div className="mt-8 grid gap-3 sm:grid-cols-2">
          <Link href="/auth/login" className="flex w-full items-center justify-center rounded-xl border border-white/15 px-4 py-3.5 text-sm font-bold text-[#f5f0de] transition hover:bg-white/5">
            Go to sign in
          </Link>
          <Link href="/auth/signup" className="flex w-full items-center justify-center rounded-xl bg-[#f5f0de] px-4 py-3.5 text-sm font-bold text-[#0b0b0b] transition hover:bg-white lg:bg-[#ff7a1a] lg:hover:bg-[#ff8c35]">
            Try again
          </Link>
        </div>
      </div>
    </AuthShell>
  );
}
