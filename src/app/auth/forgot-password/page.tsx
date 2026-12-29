"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { sendResetPasswordEmail } from "@/lib/auth";
import { getResetEmailFailure, RESET_EMAIL_COOLDOWN_KEY, RESET_EMAIL_COOLDOWN_MS } from "@/lib/password-reset";
import AuthShell, { authInputClass, authLabelClass } from "@/components/auth/AuthShell";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [remaining, setRemaining] = useState(0);
  const sending = useRef(false);
  const retryAt = useRef(0);

  useEffect(() => {
    try { retryAt.current = Number(sessionStorage.getItem(RESET_EMAIL_COOLDOWN_KEY)) || 0; } catch { /* Storage can be unavailable. */ }
    const tick = () => setRemaining(Math.max(0, Math.ceil((retryAt.current - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const startCooldown = () => {
    retryAt.current = Date.now() + RESET_EMAIL_COOLDOWN_MS;
    setRemaining(RESET_EMAIL_COOLDOWN_MS / 1000);
    try { sessionStorage.setItem(RESET_EMAIL_COOLDOWN_KEY, String(retryAt.current)); } catch { /* Keep the in-memory cooldown. */ }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (sending.current || Date.now() < retryAt.current) return;
    sending.current = true;
    setError("");
    setSuccess("");
    setLoading(true);

    try {
      await sendResetPasswordEmail(email);
      startCooldown();
      setSuccess("If an account uses this email, a reset link has been requested. Check your inbox and spam folder.");
    } catch (err) {
      const failure = getResetEmailFailure(err);
      setError(failure.message);
      if (failure.cooldown) startCooldown();
    } finally {
      sending.current = false;
      setLoading(false);
    }
  };

  return (
    <AuthShell mode="forgot">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-9 lg:text-center">
          <h1 className="text-2xl font-bold tracking-tight lg:text-3xl lg:uppercase" style={{ fontFamily: '"Ubuntu", ui-sans-serif, system-ui, sans-serif' }}>Forgot password</h1>
          <p className="mt-1 text-sm text-white/50">Enter your email and we will send a reset link.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-7">
          {error ? <p role="alert" className="text-sm text-[#ff9d62]">{error}</p> : null}
          {success ? <p role="status" className="text-sm text-emerald-300">{success}</p> : null}
          <div className="space-y-2">
            <label htmlFor="forgot-email" className={authLabelClass}>Email</label>
            <input
              id="forgot-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
              className={authInputClass}
            />
          </div>
          <button type="submit" disabled={loading || remaining > 0} className="w-full rounded-xl bg-[#f5f0de] px-4 py-3.5 text-base font-bold text-[#211f20] transition hover:bg-white disabled:opacity-60 lg:mx-auto lg:block lg:w-56 lg:rounded-full lg:bg-[#ff7a1a] lg:text-[#0b0b0b] lg:shadow-[0_6px_15px_rgba(255,122,26,0.25)] lg:hover:bg-[#ff8c35]">
            {loading ? "Sending…" : remaining > 0 ? `Try again in ${remaining}s` : "Send reset link"}
          </button>
        </form>

        <p className="mt-7 text-center text-sm text-white/55 lg:text-center">
          <Link href="/auth/login" className="font-semibold text-[#ffb36b] hover:text-[#ff8d3b]">Back to sign in</Link>
        </p>
      </div>
    </AuthShell>
  );
}
