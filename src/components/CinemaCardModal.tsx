"use client";

import { X } from "lucide-react";

export type CinemaCardTaste = {
  label: string;
  totalScore: number;
  titleCount: number;
  films: Array<{ title: string; rating: number; score: number }>;
};

export type CinemaCardSummary = {
  topGenres: CinemaCardTaste[];
  topDirector: CinemaCardTaste | null;
  topActor: CinemaCardTaste | null;
  topLanguage: string | null;
  averageRuntimeMinutes: number | null;
  runtimeMovieCount: number;
  totalLoggedTitles: number;
  totalMovieLogs: number;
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
  if (!hours) return `${mins} min`;
  if (!mins) return `${hours} hr`;
  return `${hours} hr ${mins} min`;
}

function formatMovieRating(rating: number) {
  if (rating === 2) return "Masterpiece";
  if (rating === 1.5) return "Average";
  if (rating === 1) return "Good";
  if (rating === 0) return "Bad";
  return `${rating} / 2`;
}

function formatScore(score: number) {
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
}

function TasteEvidence({ item }: { item: CinemaCardTaste }) {
  return (
    <details className="mt-2 text-left">
      <summary className="cursor-pointer text-xs font-semibold text-[#ff9b52] hover:text-[#ffb36b]">
        See {item.titleCount} rated {item.titleCount === 1 ? "film" : "films"}
      </summary>
      <ul className="mt-2 space-y-1.5 border-l border-white/10 pl-3">
        {item.films.map((film, index) => (
          <li key={`${film.title}-${index}`} className="flex items-baseline justify-between gap-3 text-xs">
            <span className="min-w-0 truncate text-[#f5f0de]/75">{film.title}</span>
            <span className="shrink-0 font-semibold text-[#f5f0de]/45">{formatMovieRating(film.rating)} · {formatScore(film.score)} pts</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function TasteRow({ number, label, item }: { number: string; label: string; item: CinemaCardTaste | null }) {
  return (
    <section className="py-4 sm:py-5">
      <div className="flex items-start gap-4">
        <span className="pt-1 text-xs font-bold tabular-nums text-[#ff9b52]">{number}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/40">{label}</p>
          {item ? (
            <>
              <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="text-lg font-bold tracking-tight text-[#f5f0de]">{item.label}</h3>
                <span className="text-sm font-semibold tabular-nums text-[#f5f0de]/75">{formatScore(item.totalScore)} pts</span>
              </div>
              <p className="mt-0.5 text-xs text-white/40">{item.films.map((film) => formatScore(film.score)).join(" + ")} = {formatScore(item.totalScore)} points · {item.titleCount} {item.titleCount === 1 ? "film" : "films"}</p>
              <TasteEvidence item={item} />
            </>
          ) : (
            <p className="mt-1 text-sm text-white/45">Not enough rated films yet</p>
          )}
        </div>
      </div>
    </section>
  );
}

export default function CinemaCardModal({ isOpen, onClose, summary, loading, error }: CinemaCardModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-3 sm:p-5">
      <button type="button" className="absolute inset-0 cursor-default" onClick={onClose} aria-label="Close cinema card" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cinema-card-title"
        className="relative max-h-[calc(100dvh-1.5rem)] w-full max-w-xl overflow-y-auto border border-white/12 bg-[#090909] text-[#f5f0de] shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-white/10 px-5 py-5 sm:px-8 sm:py-6">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#ff9b52]">Your screen story</p>
            <h2 id="cinema-card-title" className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">Cinema card</h2>
            <p className="mt-1 text-xs text-white/40">Taste ranked by your movie ratings</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center border border-white/15 text-white/70 transition hover:border-[#ff9b52] hover:text-[#f5f0de]"
            aria-label="Close cinema card"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {loading ? (
          <p className="px-5 py-8 text-sm text-white/50 sm:px-8">Building your cinema card…</p>
        ) : error ? (
          <p className="px-5 py-8 text-sm text-rose-200 sm:px-8">{error}</p>
        ) : !summary || summary.totalLoggedTitles === 0 ? (
          <p className="px-5 py-8 text-sm leading-6 text-white/50 sm:px-8">Rated films and watch history will shape your card as you log.</p>
        ) : (
          <div className="px-5 sm:px-8">
            <section className="border-b border-white/10 py-4 sm:py-5">
              <div className="flex items-start gap-4">
                <span className="pt-1 text-xs font-bold tabular-nums text-[#ff9b52]">01</span>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/40">Top rated genres</p>
                  {summary.topGenres.length ? summary.topGenres.map((item) => (
                    <div key={item.label} className="mt-2 border-l border-white/10 pl-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <h3 className="text-lg font-bold tracking-tight text-[#f5f0de]">{item.label}</h3>
                        <span className="text-sm font-semibold tabular-nums text-[#f5f0de]/75">{formatScore(item.totalScore)} pts</span>
                      </div>
                      <p className="mt-0.5 text-xs text-white/40">{item.films.map((film) => formatScore(film.score)).join(" + ")} = {formatScore(item.totalScore)} points · {item.titleCount} {item.titleCount === 1 ? "film" : "films"}</p>
                      <TasteEvidence item={item} />
                    </div>
                  )) : <p className="mt-1 text-sm text-white/45">Not enough rated films yet</p>}
                </div>
              </div>
            </section>
            <div className="divide-y divide-white/10 border-b border-white/10">
              <TasteRow number="02" label="Top rated director" item={summary.topDirector} />
              <TasteRow number="03" label="Top rated lead actor" item={summary.topActor} />
            </div>
            <section className="grid gap-0 sm:grid-cols-2 sm:divide-x sm:divide-white/10">
              <div className="flex items-baseline justify-between gap-3 border-b border-white/10 py-4 sm:pr-5">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/40">Most watched language</p>
                  <p className="mt-1 text-base font-bold text-[#f5f0de]">{summary.topLanguage || "Not enough data yet"}</p>
                </div>
                <span className="text-xs font-bold tabular-nums text-[#ff9b52]">04</span>
              </div>
              <div className="flex items-baseline justify-between gap-3 py-4 sm:pl-5">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/40">Average movie runtime</p>
                  <p className="mt-1 text-base font-bold text-[#f5f0de]">{formatRuntime(summary.averageRuntimeMinutes)}</p>
                  <p className="mt-0.5 text-xs text-white/40">
                    {summary.runtimeMovieCount ? `Across ${summary.runtimeMovieCount} movies` : "Waiting for movie runtime details"}
                  </p>
                </div>
                <span className="text-xs font-bold tabular-nums text-[#ff9b52]">05</span>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
