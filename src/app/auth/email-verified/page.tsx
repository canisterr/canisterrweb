import Link from "next/link";
import AuthShell from "@/components/auth/AuthShell";

export default function EmailVerifiedPage() {
  return (
    <AuthShell mode="login">
      <div className="text-center">
        <p className="text-xs font-bold uppercase tracking-[.2em] text-[#ff9b52]">Email confirmed</p>
        <h1 className="mt-3 text-2xl font-bold tracking-tight">You’re verified</h1>
        <p className="mt-3 text-sm leading-6 text-white/55">Your email address is verified. Sign in to continue to Canisterr.</p>
        <Link href="/auth/login" className="mt-8 flex w-full items-center justify-center rounded-xl bg-[#f5f0de] px-4 py-3.5 text-base font-bold text-[#0b0b0b] transition hover:bg-white lg:mx-auto lg:w-52 lg:rounded-full lg:bg-[#ff7a1a] lg:hover:bg-[#ff8c35]">
          Go to sign in
        </Link>
      </div>
    </AuthShell>
  );
}
