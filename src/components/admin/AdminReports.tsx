"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ShieldAlert, RefreshCw, Ban, Bell, Check, X } from "lucide-react";

type Report = {
  id: string;
  reporter_user_id: string;
  reported_user_id: string;
  target_type: string;
  target_id: string;
  target_label: string;
  target_url: string;
  reason: string;
  details: string;
  status: "pending" | "resolved" | "dismissed";
  action: string | null;
  moderator_note: string;
  created_at: string;
  reporter: { username: string; name: string } | null;
  reportedUser: { username: string; name: string } | null;
};

const reasonLabels: Record<string, string> = { harassment: "Harassment or bullying", hate: "Hate or discrimination", spam: "Spam or scam", inappropriate: "Inappropriate content", other: "Something else" };

export default function AdminReports({ requestHeaders }: { requestHeaders: () => Promise<Record<string, string>> }) {
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [showClosed, setShowClosed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/reports", { headers: await requestHeaders(), cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load reports.");
      setReports(Array.isArray(body.reports) ? body.reports : []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load reports.");
    } finally { setLoading(false); }
  }, [requestHeaders]);

  useEffect(() => { void load(); }, [load]);

  const moderate = async (report: Report, action: "warn" | "block" | "dismiss") => {
    if (action === "block" && !window.confirm(`Block @${report.reportedUser?.username || "this user"}? They will be signed out and unable to sign in.`)) return;
    setBusyId(report.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/reports", {
        method: "POST",
        headers: await requestHeaders(),
        body: JSON.stringify({ reportId: report.id, action, moderatorNote: notes[report.id] || "" }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not review this report.");
      setReports((current) => current.map((item) => item.id === report.id ? { ...item, status: action === "dismiss" ? "dismissed" : "resolved", action: action === "dismiss" ? null : action, moderator_note: notes[report.id] || "" } : item));
      setNotice(action === "warn" ? "Warning sent to the user." : action === "block" ? "Account blocked." : "Report dismissed.");
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not review this report.");
    } finally { setBusyId(""); }
  };

  const visible = reports.filter((report) => showClosed || report.status === "pending");
  return <section className="mt-6 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3 border border-white/10 bg-[#10100f] p-4 sm:p-5">
      <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#ff9b52]">User safety</p><h2 className="mt-1 text-xl font-bold">Reports <span className="text-white/40">· {reports.filter((item) => item.status === "pending").length} pending</span></h2></div>
      <div className="flex items-center gap-2"><button type="button" onClick={() => setShowClosed((value) => !value)} className="rounded-full border border-white/10 px-3 py-2 text-xs font-semibold text-white/65 hover:text-white">{showClosed ? "Pending only" : "Show reviewed"}</button><button type="button" onClick={() => void load()} aria-label="Refresh reports" className="rounded-full border border-white/10 p-2 text-white/60 hover:text-white"><RefreshCw size={15}/></button></div>
    </div>
    {error && <p role="alert" className="border border-red-400/20 bg-red-400/5 px-4 py-3 text-sm text-red-200">{error}</p>}
    {notice && <p role="status" className="text-sm text-[#ffb36b]">{notice}</p>}
    {loading ? <p className="py-10 text-center text-sm text-white/45">Loading reports…</p> : visible.length ? visible.map((report) => <article key={report.id} className="border border-white/10 bg-[#10100f] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-sm font-bold text-[#f5f0de]">{reasonLabels[report.reason] || report.reason}</p><p className="mt-1 text-xs text-white/45">{report.target_type.replace("_", " ")} · {report.target_url ? <Link href={report.target_url} target="_blank" className="text-[#ffb36b] underline underline-offset-2">{report.target_label || "Open reported content"}</Link> : report.target_label} · {new Date(report.created_at).toLocaleString()}</p></div>
        <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${report.status === "pending" ? "bg-[#ff7a1a]/15 text-[#ffb36b]" : "bg-white/5 text-white/45"}`}>{report.status}{report.action ? ` · ${report.action}` : ""}</span>
      </div>
      <div className="mt-3 grid gap-2 text-xs text-white/55 sm:grid-cols-2"><p>Reported by <strong className="text-white/80">@{report.reporter?.username || "unknown"}</strong></p><p>Account <strong className="text-white/80">@{report.reportedUser?.username || "unknown"}</strong></p></div>
      <p className="mt-3 whitespace-pre-wrap rounded-lg bg-black/20 p-3 text-sm leading-6 text-white/70">{report.details || "No extra details provided."}</p>
      {report.status === "pending" ? <>
        <label className="mt-3 block text-xs font-semibold text-white/55">Warning note <span className="font-normal">(optional; users see this if you warn them)</span><textarea value={notes[report.id] || ""} onChange={(event) => setNotes((current) => ({ ...current, [report.id]: event.target.value }))} maxLength={500} rows={2} placeholder="A short message to the user" className="mt-1.5 w-full resize-y rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30 focus:border-[#ff7a1a]" /></label>
        <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={Boolean(busyId)} onClick={() => void moderate(report, "warn")} className="inline-flex items-center gap-1.5 rounded-full border border-[#ff7a1a]/30 px-3.5 py-2 text-xs font-bold text-[#ffb36b] disabled:opacity-40"><Bell size={14}/> Warn user</button><button type="button" disabled={Boolean(busyId)} onClick={() => void moderate(report, "block")} className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/25 px-3.5 py-2 text-xs font-bold text-rose-200 disabled:opacity-40"><Ban size={14}/> Block account</button><button type="button" disabled={Boolean(busyId)} onClick={() => void moderate(report, "dismiss")} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3.5 py-2 text-xs font-bold text-white/60 disabled:opacity-40"><X size={14}/> Dismiss</button>{busyId === report.id && <span className="self-center text-xs text-white/40">Saving…</span>}</div>
      </> : <p className="mt-3 text-xs text-white/40">Reviewed by an admin{report.moderator_note ? ` · ${report.moderator_note}` : ""}</p>}
    </article>) : <div className="border border-white/10 bg-[#10100f] px-4 py-12 text-center"><ShieldAlert className="mx-auto h-7 w-7 text-white/30"/><p className="mt-3 text-sm font-semibold text-white/65">{showClosed ? "No reports yet." : "No pending reports."}</p></div>}
  </section>;
}
