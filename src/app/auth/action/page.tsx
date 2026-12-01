import Link from "next/link";

export default function LegacyAuthActionPage() {
  return <main className="flex min-h-dvh items-center justify-center bg-[#0b0b0b] px-5 py-12 text-[#f5f0de]">
    <section className="w-full max-w-lg border-y border-white/10 py-10 text-center">
      <h1 className="text-3xl font-bold">This link is no longer active</h1>
      <p className="mt-3 text-sm leading-6 text-white/60">Canisterr has updated its sign-in system. Request a fresh password reset link to continue.</p>
      <Link href="/auth/forgot-password" className="mt-7 inline-flex min-h-12 items-center justify-center rounded-xl bg-[#ff7a1a] px-6 font-bold text-[#0b0b0b]">Request a new link</Link>
    </section>
  </main>;
}
