"use client";

import { useState } from "react";
import { Flag, MoreVertical, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export type ReportTargetType = "profile" | "log" | "list" | "comment" | "share_comment";

export default function ReportMenu({ targetType, targetId, targetLabel, inlineAction = false, onChooseReport }: {
  targetType: ReportTargetType;
  targetId: string;
  targetLabel: string;
  inlineAction?: boolean;
  onChooseReport?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const openReport = () => {
    setOpen(false);
    setError("");
    setDialogOpen(true);
  };

  const closeReport = () => {
    setDialogOpen(false);
    onChooseReport?.();
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const client = createClient();
      const { data } = await client.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Sign in to report this content.");
      const response = await fetch("/api/reports", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ targetType, targetId, reason, details }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "Could not send the report.");
      setSent(true);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not send the report.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {inlineAction ? (
        <button type="button" onClick={openReport} className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-white/75 transition hover:bg-white/5 hover:text-[#ffb36b]">
          <Flag className="h-3.5 w-3.5" /> Report
        </button>
      ) : (
        <div className="relative">
          <button type="button" onClick={() => setOpen((value) => !value)} aria-label={`More options for ${targetLabel}`} aria-expanded={open} className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 text-white/55 transition hover:bg-white/5 hover:text-[#f5f0de]">
            <MoreVertical className="h-4 w-4" />
          </button>
          {open && <div className="absolute right-0 top-full z-30 mt-1 min-w-36 border border-white/10 bg-[#111] p-1 shadow-xl">
            <button type="button" onClick={openReport} className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-white/75 hover:bg-white/5 hover:text-[#ffb36b]"><Flag className="h-3.5 w-3.5" />Report</button>
          </div>}
        </div>
      )}

      {dialogOpen && <div className="fixed inset-0 z-[150] flex items-end justify-center bg-black/80 p-3 backdrop-blur-sm sm:items-center" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) closeReport(); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="report-content-title" className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111] p-5 text-[#f5f0de] shadow-2xl sm:p-6">
          <header className="flex items-start justify-between gap-3">
            <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#ff9b52]">Safety</p><h2 id="report-content-title" className="mt-1 text-lg font-bold">{sent ? "Report sent" : "Report this content"}</h2></div>
            <button type="button" onClick={closeReport} aria-label="Close report" className="rounded-full p-2 text-white/55 hover:bg-white/5"><X className="h-4 w-4" /></button>
          </header>
          {sent ? <><p className="mt-4 text-sm leading-6 text-white/65">Thanks for letting us know. The Canisterr team will review it.</p><button type="button" onClick={closeReport} className="mt-5 w-full rounded-full bg-[#ff7a1a] px-4 py-2.5 text-sm font-bold text-black">Done</button></> : <form onSubmit={(event) => void submit(event)}>
            <p className="mt-3 line-clamp-2 text-xs text-white/45">{targetLabel}</p>
            <label className="mt-4 block text-xs font-semibold text-white/70" htmlFor="report-reason">Why are you reporting this?</label>
            <select id="report-reason" required value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#191919] px-3 py-2.5 text-sm text-[#f5f0de] outline-none focus:border-[#ff7a1a]">
              <option value="" disabled>Choose a reason</option><option value="harassment">Harassment or bullying</option><option value="hate">Hate or discrimination</option><option value="spam">Spam or scam</option><option value="inappropriate">Inappropriate content</option><option value="other">Something else</option>
            </select>
            <label className="mt-4 block text-xs font-semibold text-white/70" htmlFor="report-details">What happened? <span className="font-normal text-white/35">(optional)</span></label>
            <textarea id="report-details" value={details} onChange={(event) => setDetails(event.target.value)} maxLength={1000} rows={3} placeholder="Add any details that can help us review this" className="mt-1.5 w-full resize-y rounded-lg border border-white/10 bg-[#191919] px-3 py-2.5 text-sm text-[#f5f0de] outline-none placeholder:text-white/30 focus:border-[#ff7a1a]" />
            {error && <p role="alert" className="mt-3 text-xs text-rose-300">{error}</p>}
            <div className="mt-4 flex justify-end gap-2"><button type="button" onClick={closeReport} disabled={busy} className="rounded-full border border-white/10 px-4 py-2.5 text-sm text-white/65 disabled:opacity-40">Cancel</button><button type="submit" disabled={busy || !reason} className="rounded-full bg-[#ff7a1a] px-5 py-2.5 text-sm font-bold text-black disabled:opacity-50">{busy ? "Sending…" : "Send report"}</button></div>
          </form>}
        </section>
      </div>}
    </>
  );
}
