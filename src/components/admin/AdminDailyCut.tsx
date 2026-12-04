"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Snapshot = {
  today: { edition_date: string; status: string; edition_number: number | null } | null;
  lastSuccess: { edition_date: string; status: string } | null;
  publishedCount: number;
  pending: Array<{ id: string; category: string; event_year: number | null; title: string; description: string; source_urls: string[] }>;
  usage: { daily_ai_attempts: number; monthly_ai_attempts: number; monthly_tokens: number } | null;
  lastLog: { error_code: string | null; created_at: string } | null;
  aiEnabled: boolean;
  provider: string;
  automationConfigured: boolean;
};
export default function AdminDailyCut({ requestHeaders }: { requestHeaders: () => Promise<Record<string, string>> }) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => {
    setError("");
    try { const response = await fetch("/api/admin/daily-cut", { headers: await requestHeaders(), cache: "no-store" }); const body = await response.json(); if (!response.ok) throw new Error(body.error || "Could not load Daily Cut status."); setData(body as Snapshot); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load Daily Cut status."); }
  }, [requestHeaders]);
  useEffect(() => { void load(); }, [load]);
  const review = async (id: string, status: "verified" | "rejected") => {
    setBusy(id); setError("");
    try { const response = await fetch("/api/admin/daily-cut", { method: "PATCH", headers: await requestHeaders(), body: JSON.stringify({ id, status }) }); const body = await response.json(); if (!response.ok) throw new Error(body.error || "Could not review candidate."); setData(current => current ? { ...current, pending: current.pending.filter(item => item.id !== id) } : current); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not review candidate."); }
    finally { setBusy(""); }
  };
  if (!data && !error) return <section className="mt-6 text-sm text-white/50">Loading Daily Cut status…</section>;
  return <section className="mt-6 space-y-5">{error && <p role="alert" className="border border-red-400/20 p-3 text-sm text-red-200">{error}</p>}{data && <>
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">Daily Cut operations</h2><p className="mt-1 text-xs text-white/45">Automation runs at 05:55 IST · live AI is {data.aiEnabled ? "enabled" : "disabled"}.</p></div><div className="flex gap-2"><Link href="/dailycut" className="rounded-full border border-white/15 px-4 py-2 text-xs">Open edition</Link><button onClick={() => void load()} className="rounded-full bg-[#ff7a1a] px-4 py-2 text-xs font-bold text-black">Refresh</button></div></div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[["Today", data.today?.status || "Not generated"], ["Last success", data.lastSuccess?.edition_date || "—"], ["Published editions", data.publishedCount], ["Provider", `${data.provider} · free-only`], ["Daily attempts", `${data.usage?.daily_ai_attempts ?? 0} / 3`], ["Monthly attempts", `${data.usage?.monthly_ai_attempts ?? 0} / 93`], ["Monthly tokens", Number(data.usage?.monthly_tokens || 0).toLocaleString()], ["Automation", data.automationConfigured ? "Configured" : "Needs Supabase Vault secrets"]].map(([label, value]) => <article key={String(label)} className="border border-white/10 bg-[#10100f] p-4"><p className="text-xs text-white/45">{label}</p><p className="mt-2 font-semibold">{value}</p></article>)}</div>
    <p className="text-xs text-white/45">Last error: {data.lastLog?.error_code || "None"} · last run: {data.lastLog?.created_at || "—"}. Provider limits complement provider-side billing controls.</p>
    <div className="border border-white/10 bg-[#10100f] p-5"><h3 className="font-bold">Pending verification ({data.pending.length})</h3>{data.pending.length ? <ul className="mt-3 divide-y divide-white/10">{data.pending.map(item => <li key={item.id} className="py-4"><p className="text-[10px] uppercase tracking-wider text-[#ff9b52]">{item.category} · {item.event_year || "date not set"}</p><h4 className="mt-1 font-semibold">{item.title}</h4><p className="mt-1 text-sm text-white/55">{item.description}</p><div className="mt-3 flex gap-2"><button disabled={busy === item.id} onClick={() => void review(item.id, "verified")} className="rounded-full bg-[#ff7a1a] px-3 py-1.5 text-xs font-bold text-black disabled:opacity-50">Approve</button><button disabled={busy === item.id} onClick={() => void review(item.id, "rejected")} className="rounded-full border border-white/15 px-3 py-1.5 text-xs text-white/70 disabled:opacity-50">Reject</button>{Array.isArray(item.source_urls) && item.source_urls[0] && <a href={item.source_urls[0]} target="_blank" rel="noreferrer" className="px-2 py-1.5 text-xs text-[#ff9b52] underline">Evidence ↗</a>}</div></li>)}</ul> : <p className="mt-3 text-sm text-white/45">No candidates waiting for review.</p>}</div>
  </>}</section>;
}
