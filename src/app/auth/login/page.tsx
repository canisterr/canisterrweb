"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { getAuthErrorMessage, signIn } from "@/lib/auth";
import { createClient } from "@/lib/supabase/client";
import AuthShell, { authInputClass } from "@/components/auth/AuthShell";
import { getUsernameValidationError } from "@/lib/username-utils";

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTarget = searchParams.get("redirect");
  const safeRedirect = redirectTarget?.startsWith("/") && !redirectTarget.startsWith("//") ? redirectTarget : "/dashboard";
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        const userId = session.user.id;
        queueMicrotask(() => {
          void supabase.from("users").select("username").eq("id", userId).maybeSingle().then(({ data }) => {
            const username = data?.username || null;
            if (typeof username === "string" && !getUsernameValidationError(username)) router.replace(safeRedirect);
            else router.replace(`/auth/complete-profile?redirect=${encodeURIComponent(safeRedirect)}`);
          });
        });
      }
    });

    return () => subscription.unsubscribe();
  }, [router, safeRedirect]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      await signIn(identifier, password);
      router.push(safeRedirect);
    } catch (err) {
      setError(getAuthErrorMessage(err, "login"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell mode="login">
      <div className="mb-9 text-center">
        <h1 className="text-2xl font-bold tracking-tight lg:text-3xl lg:uppercase" style={{ fontFamily: '"Ubuntu", ui-sans-serif, system-ui, sans-serif' }}>Welcome back</h1>
        <p className="mt-1 text-sm text-white/50 lg:text-white/50">Pick up where you left off.</p>
      </div>
      <form onSubmit={handleSubmit} className="space-y-5">
        {error ? <p role="alert" className="text-sm text-[#ff9d62] lg:text-[#ff9d62]">{error}</p> : null}
        <div className="space-y-2">
          <label htmlFor="login-identifier" className="sr-only">Username or email</label>
          <input id="login-identifier" type="text" value={identifier} onChange={(event) => setIdentifier(event.target.value)} autoComplete="username" placeholder="Username or email" required className={authInputClass} />
        </div>
        <div className="space-y-2">
          <label htmlFor="login-password" className="sr-only">Password</label>
          <input id="login-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" placeholder="Password" required className={authInputClass} />
        </div>
        <div className="text-right">
          <Link href="/auth/forgot-password" className="text-sm text-white/60 underline underline-offset-4 hover:text-[#f5f0de] lg:text-white/50 lg:hover:text-[#ff7a1a]">Forgot password?</Link>
        </div>
        <button type="submit" disabled={loading} className="w-full rounded-xl bg-[#f5f0de] px-4 py-3.5 text-base font-bold text-[#211f20] transition hover:bg-white disabled:opacity-60 lg:mx-auto lg:block lg:w-44 lg:rounded-full lg:bg-[#ff7a1a] lg:text-[#0b0b0b] lg:shadow-[0_6px_15px_rgba(255,122,26,0.25)] lg:hover:bg-[#ff8c35]">
        {loading ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[#050505]" aria-label="Loading sign in" />}>
      <LoginPageContent />
    </Suspense>
  );
}
