"use client";

import { X } from "lucide-react";

export type CinemaCardSummary = {
  genres: string[];
  director: string | null;
  leadActor: string | null;
  language: string | null;
  averageRuntimeMinutes: number | null;
  totalLoggedTitles: number;
};

type CinemaCardModalProps = {
  isOpen: boolean;
  onClose: () => void;
  summary: CinemaCardSummary | null;
  loading: boolean;
  error: string | null;
};

function formatRuntime(minutes: number | null): string {
  if (!minutes || minutes <= 0) return "Runtime data unavailable";
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (!hours) return `${mins} min average`;
  if (!mins) return `${hours} hr average`;
  return `${hours} hr ${mins} min average`;
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-4 border-b border-white/10 py-4 last:border-0 sm:grid-cols-[10rem_minmax(0,1fr)]">
      <dt className="text-xs font-semibold text-white/45">{label}</dt>
      <dd className="min-w-0 text-sm font-semibold leading-6 text-[#f5f0de] sm:text-base">{value || "Not enough data yet"}</dd>
    </div>
  );
}

export default function CinemaCardModal({ isOpen, onClose, summary, loading, error }: CinemaCardModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-3 sm:p-5">
      <button type="button" className="absolute inset-0" onClick={onClose} aria-label="Close cinema card" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cinema-card-title"
        className="relative max-h-[calc(100dvh-1.5rem)] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/12 bg-[#090909] text-[#f5f0de] shadow-2xl"
      >
        <header className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-4 sm:px-7">
          <h2 id="cinema-card-title" className="text-xl font-bold tracking-tight sm:text-2xl">Cinema card</h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/15 text-white/70 transition hover:border-[#ff9b52] hover:text-[#f5f0de]"
            aria-label="Close cinema card"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {loading ? (
          <p className="px-5 py-6 text-sm text-white/50 sm:px-7">Loading cinema card…</p>
        ) : error ? (
          <p className="px-5 py-6 text-sm text-rose-200 sm:px-7">{error}</p>
        ) : !summary || !Array.isArray(summary.genres) || summary.totalLoggedTitles === 0 ? (
          <p className="px-5 py-6 text-sm text-white/50 sm:px-7">Log a movie to start your cinema card.</p>
        ) : (
          <dl className="px-5 sm:px-7">
            <DetailRow label="Genres" value={summary.genres.join(", ")} />
            <DetailRow label="Director" value={summary.director || ""} />
            <DetailRow label="Lead actor" value={summary.leadActor || ""} />
            <DetailRow label="Language" value={summary.language || ""} />
            <DetailRow label="Runtime" value={formatRuntime(summary.averageRuntimeMinutes)} />
          </dl>
        )}
      </div>
    </div>
  );
}
