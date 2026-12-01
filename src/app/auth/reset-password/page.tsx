"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import AuthShell, { authInputClass, authLabelClass } from "@/components/auth/AuthShell";

export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password.length < 6 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      setError("Use at least 6 characters, including a letter and a number. Symbols are allowed.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords don’t match.");
      return;
    }
    setBusy(true);
    const { error: updateError } = await createClient().auth.updateUser({ password });
    setBusy(false);
    if (updateError) {
      setError(updateError.message || "This reset link may have expired. Request a new one and try again.");
      return;
    }
    setSuccess(true);
    setPassword("");
    setConfirmPassword("");
  }

  return <AuthShell mode="forgot">
    <div className="mx-auto w-full max-w-2xl">
      <div className="mb-9 lg:text-center">
        <h1 className="text-2xl font-bold tracking-tight lg:text-3xl">Choose a new password</h1>
        <p className="mt-1 text-sm text-white/50">Set a new password for your Canisterr account.</p>
      </div>
      {success ? <div className="space-y-6 text-center">
        <p role="status" className="text-sm text-emerald-300">Your password has been updated.</p>
        <Link href="/auth/login" className="inline-flex rounded-xl bg-[#f5f0de] px-6 py-3 font-bold text-[#211f20]">Back to sign in</Link>
      </div> : <form onSubmit={(event) => void submit(event)} className="space-y-6">
        {error && <p role="alert" className="text-sm text-[#ff9d62]">{error}</p>}
        <div className="space-y-2">
          <label htmlFor="new-password" className={authLabelClass}>New password</label>
          <input id="new-password" type="password" autoComplete="new-password" minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} className={authInputClass} />
          <p className="mt-1 text-xs text-white/40">At least 6 characters, including a letter and a number. Symbols are allowed.</p>
        </div>
        <div className="space-y-2">
          <label htmlFor="confirm-password" className={authLabelClass}>Confirm new password</label>
          <input id="confirm-password" type="password" autoComplete="new-password" minLength={6} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className={authInputClass} />
        </div>
        <button type="submit" disabled={busy} className="w-full rounded-xl bg-[#f5f0de] px-4 py-3.5 font-bold text-[#211f20] disabled:opacity-60">{busy ? "Updating…" : "Save new password"}</button>
      </form>}
      {!success && <p className="mt-7 text-center text-sm text-white/55"><Link href="/auth/forgot-password" className="font-semibold text-[#ffb36b]">Request another reset link</Link></p>}
    </div>
  </AuthShell>;
}
