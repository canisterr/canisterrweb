"use client";
import FilmTitle from "@/components/FilmTitle";

import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import Link from "next/link";
import Image from "@/components/AppImage";
import { getCountryCode } from "@/lib/passport";
import { getReactionAverageLabel, type DetailedUserStats, type StatDistributionItem } from "@/lib/profile";
import styles from "./StatsInsights.module.css";

interface StatsInsightsProps {
  stats: DetailedUserStats;
  onStatClick?: (type: "all" | "movie" | "tv" | "masterpiece" | "good" | "average" | "bad") => void;
  onTasteClick?: (type: "genre" | "actor" | "director" | "language", value: string) => void;
  filterAction?: ReactNode;
}

function SectionHeading({ number, children }: { number: string; children: string }) {
  return <div className="col-span-3 mb-0 flex items-center gap-2.5 border-t border-[#55e4d4]/20 pt-3 sm:pt-4">
    <span className="font-mono text-[10px] font-bold tabular-nums text-[#ff9b52]">{number} /</span>
    <h3 className="font-mono text-sm font-bold uppercase tracking-[0.1em] text-[#f5f0de] sm:text-base">{children}</h3>
  </div>;
}

function CollectionOverview({ stats, onStatClick }: { stats: DetailedUserStats; onStatClick?: StatsInsightsProps["onStatClick"] }) {
  return <div className="col-span-3 flex items-center gap-4 border-y border-[#55e4d4]/25 bg-[#0b1c22]/75 px-3 py-4 sm:gap-6 sm:px-5 sm:py-5">
    <button type="button" onClick={onStatClick ? () => onStatClick("all") : undefined} className={`${styles.displayNumber} text-5xl font-bold leading-none tracking-[-0.08em] focus-visible:outline-2 focus-visible:outline-[#55e4d4] sm:text-6xl`}>{stats.totalLogged}</button>
    <div className="min-w-0 flex-1 border-l border-[#55e4d4]/25 pl-4 sm:pl-6">
      <p className="font-mono text-[9px] font-bold uppercase tracking-[0.16em] text-[#55e4d4] sm:text-[10px]">Archive index</p>
      <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.12em] text-[#f5f0de]/40 sm:text-[10px]">Titles logged</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm sm:text-base">
        <button type="button" onClick={onStatClick ? () => onStatClick("movie") : undefined} className="font-mono text-xs text-[#f5f0de]/75 transition hover:text-[#f5f0de]"><strong className="font-bold text-[#f5f0de]">{stats.movieCount}</strong> films</button>
        <span className="h-3 w-px bg-white/15" aria-hidden="true" />
        <button type="button" onClick={onStatClick ? () => onStatClick("tv") : undefined} className="font-mono text-xs text-[#f5f0de]/75 transition hover:text-[#f5f0de]"><strong className="font-bold text-[#ff9b52]">{stats.tvCount}</strong> {stats.tvCount === 1 ? "show" : "shows"}</button>
      </div>
    </div>
  </div>;
}

function RatingDistribution({ stats, onStatClick }: { stats: DetailedUserStats; onStatClick?: StatsInsightsProps["onStatClick"] }) {
  const categories = [
    { label: "Bad", key: "bad" as const, count: stats.badCount, color: "#a85b55", text: "text-[#c98278]" },
    { label: "Average", key: "average" as const, count: stats.averageCount, color: "#c5a15a", text: "text-[#d3b976]" },
    { label: "Good", key: "good" as const, count: stats.goodCount, color: "#55e4d4", text: "text-[#55e4d4]" },
    { label: "Masterpiece", key: "masterpiece" as const, count: stats.masterpieceCount, color: "#ff9b52", text: "text-[#ff9b52]" },
  ];
  const total = categories.reduce((sum, item) => sum + item.count, 0);
  const segmentCount = 40;
  const segments = categories.map((item) => {
    const exact = total ? (item.count / total) * segmentCount : 0;
    const count = total ? Math.floor(exact) : 0;
    return { ...item, segments: count, percentage: total ? Math.round((item.count / total) * 100) : 0 };
  });

  // Distribute leftover segments by largest fractional remainder so the strip always fills evenly.
  if (total) {
    const remaining = segmentCount - segments.reduce((sum, item) => sum + item.segments, 0);
    const ranked = categories.map((item, index) => ({ index, remainder: ((item.count / total) * segmentCount) % 1 }))
      .sort((a, b) => b.remainder - a.remainder);
    for (let index = 0; index < remaining; index += 1) segments[ranked[index % ranked.length].index].segments += 1;
  }

  const emptyBars = Array.from({ length: segmentCount }, (_, index) => <span key={index} className="h-1.5 bg-[#f5f0de]/10 sm:h-2" />);

  return <div className="col-span-3 min-w-0 py-1">
    <div className="grid gap-1 sm:gap-1.5" style={{ gridTemplateColumns: `repeat(${segmentCount}, minmax(0, 1fr))` }} role="img" aria-label={`Rating distribution across ${total} rated logs`}>
      {total ? segments.flatMap((item) => Array.from({ length: item.segments }, (_, index) => <span key={`${item.key}-${index}`} className="h-2.5 sm:h-3" style={{ backgroundColor: item.color }} />)) : emptyBars}
    </div>
    <div className="mt-3 grid grid-cols-4 gap-2 sm:mt-4 sm:gap-4">
      {segments.map((item) => <button key={item.key} type="button" onClick={onStatClick ? () => onStatClick(item.key) : undefined} className={`min-w-0 text-center ${onStatClick ? "focus-visible:outline-2 focus-visible:outline-[#c45b2a]" : "cursor-default"}`}>
        <span className={`block text-base font-semibold tabular-nums sm:text-xl ${item.text}`}>{item.percentage}%</span>
        <span className="mt-1 block truncate text-[9px] text-[#f5f0de]/45 sm:text-[11px]">{item.label}</span>
      </button>)}
    </div>
  </div>;
}

function TopGenres({ items, onItemClick }: { items: StatDistributionItem[]; onItemClick?: (value: string) => void }) {
  const top = items.slice(0, 4);
  const maxPercentage = Math.max(1, ...top.map((item) => item.percentage));
  return <div className="col-span-2 flex min-h-32 flex-col border-l-2 border-[#55e4d4]/55 bg-[#0b1c22]/45 py-3 pl-3 sm:min-h-40 sm:py-4 sm:pl-4">
    <h3 className="font-mono text-[9px] font-bold uppercase tracking-[0.16em] text-[#55e4d4]/80 sm:text-[10px]">Genres</h3>
    {top.length ? <div className="mt-3 space-y-2.5" aria-label="Top genres by share">
      {top.map((item) => <button key={item.label} type="button" onClick={onItemClick ? () => onItemClick(item.label) : undefined} className="block w-full text-left focus-visible:outline-2 focus-visible:outline-[#c45b2a]" aria-label={`${item.label}: ${item.percentage}%`}>
        <span className="flex items-baseline justify-between gap-2 text-xs"><span className="truncate font-medium text-[#f5f0de]/85">{item.label}</span><span className="shrink-0 tabular-nums text-[#f5f0de]/50">{item.percentage}%</span></span>
        <span className="mt-1.5 block h-1 bg-[#f5f0de]/[0.07]"><span className="block h-full bg-[#55e4d4]" style={{ width: `${(item.percentage / maxPercentage) * 100}%` }} /></span>
      </button>)}
    </div> : <p className="mt-8 text-xs text-white/45">Genre details will appear as you log titles.</p>}
  </div>;
}

function SmallMetric({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  const compactValue = String(value).length > 5;
  return <div className="flex min-h-20 flex-col items-center justify-center p-2 text-center sm:p-3">
    <p className="whitespace-nowrap text-[8px] font-semibold uppercase tracking-[0.12em] text-[#f5f0de]/45 sm:text-[10px] sm:tracking-[0.14em]">{label}</p>
    <p className={`mt-2 whitespace-nowrap font-semibold leading-none tabular-nums text-[#f5f0de] ${compactValue ? "text-xl tracking-tight sm:text-2xl" : "text-2xl tracking-normal sm:text-3xl"}`}>{value}</p>
    {detail && <p className="mt-2 text-[10px] leading-tight text-[#f5f0de]/40 sm:text-xs">{detail}</p>}
  </div>;
}

function VerdictCard({ stats, onStatClick }: { stats: DetailedUserStats; onStatClick?: StatsInsightsProps["onStatClick"] }) {
  const overallVerdict = getReactionAverageLabel(stats);
  const verdicts = [
    { label: "Bad", count: stats.badCount, key: "bad" as const },
    { label: "Average", count: stats.averageCount, key: "average" as const },
    { label: "Good", count: stats.goodCount, key: "good" as const },
    { label: "Masterpiece", count: stats.masterpieceCount, key: "masterpiece" as const },
  ];
  return <div className="col-span-2 min-w-0 pt-1 text-[#f5f0de]">
    <p className="font-mono text-[9px] font-bold uppercase tracking-[0.16em] text-[#55e4d4]/75 sm:text-[10px]">Your verdict</p>
    <div className="mt-3 flex min-w-0 flex-col gap-3 sm:gap-4">
      <h3 className="min-w-0 max-w-full break-words text-2xl font-semibold leading-tight text-[#f5f0de] sm:text-3xl">{overallVerdict}</h3>
      <div className="grid grid-cols-4 gap-2">
        {verdicts.map((item) => <button key={item.key} type="button" onClick={onStatClick ? () => onStatClick(item.key) : undefined} className="min-w-0 text-left focus-visible:outline-2 focus-visible:outline-[#c45b2a]">
          <span className={`block text-lg font-semibold leading-none tabular-nums sm:text-2xl ${item.label === overallVerdict ? "text-[#f5f0de]" : "text-[#f5f0de]/50"}`}>{item.count}</span>
          <span className="mt-1 block truncate text-[8px] font-medium uppercase tracking-wide text-[#f5f0de]/40 sm:text-[10px]">{item.label}</span>
        </button>)}
      </div>
    </div>
  </div>;
}

function MonthCard({ stats }: { stats: DetailedUserStats }) {
  return <div className="flex min-h-32 flex-col pt-1 text-center">
    <h3 className="font-mono text-[9px] font-bold uppercase tracking-[0.16em] text-[#55e4d4]/75 sm:text-[10px]">This month</h3>
    <div className="mt-3 grid w-full grid-cols-2 gap-2">
      <div><p className="font-mono text-2xl font-bold leading-none text-[#ff9b52] sm:text-3xl">{stats.movieCountThisMonth}</p><p className="mt-2 text-[10px] text-[#f5f0de]/45 sm:text-xs">Movies</p></div>
      <div><p className="font-mono text-2xl font-bold leading-none text-[#ff9b52] sm:text-3xl">{stats.tvCountThisMonth}</p><p className="mt-2 text-[10px] text-[#f5f0de]/45 sm:text-xs">TV</p></div>
    </div>
  </div>;
}

function TheatreRunRate({ stats }: { stats: DetailedUserStats }) {
  const percentage = stats.movieWatchCount > 0
    ? Math.round((stats.theatreWatchCount / stats.movieWatchCount) * 100)
    : null;

  return <div className="col-span-1 flex min-h-24 flex-col justify-center pt-1 text-left sm:min-h-32">
    <h3 className="font-mono text-[9px] font-bold uppercase tracking-[0.16em] text-[#55e4d4]/75 sm:text-[10px]">In theatres</h3>
    <span className="mt-2 font-mono text-3xl font-bold tabular-nums text-[#f5f0de] sm:text-4xl">{percentage === null ? "—" : `${percentage}%`}</span>
    <div className="mt-3 h-1 w-full overflow-hidden bg-[#f5f0de]/10" aria-hidden="true">
      <div className="h-full bg-[#55e4d4]" style={{ width: `${percentage ?? 0}%` }} />
    </div>
  </div>;
}

function RecentlyWatchedCard({ stats }: { stats: DetailedUserStats }) {
  const item = stats.recentlyWatched;
  const rating = item?.reaction === 2 ? "Masterpiece" : item?.reaction === 1.5 ? "Average" : item?.reaction === 1 ? "Good" : item?.reaction === 0 ? "Bad" : null;
  return <div className="col-span-3 flex min-h-28 items-center gap-4 border-b border-white/10 pb-4 sm:min-h-36 sm:gap-6 sm:pb-5">
    <div className="relative aspect-[2/3] h-24 shrink-0 overflow-hidden bg-[#0e0d0b] sm:h-32">
      {item?.posterUrl ? <Image src={item.posterUrl} alt="" fill sizes="80px" className="object-cover" /> : <span className="flex h-full items-center justify-center px-2 text-center text-[9px] font-bold uppercase tracking-wider text-[#f5f0de]/30">No poster</span>}
    </div>
    <div className="min-w-0">
    <p className="font-mono text-[9px] font-bold uppercase tracking-[0.16em] text-[#55e4d4]/75">Recently watched</p>
      <h3 className="mt-2 truncate font-mono text-base font-bold text-[#f5f0de] sm:text-xl"><FilmTitle title={item?.title || "Your latest watch"} contentId={item?.contentId} mediaType={item?.contentType} /></h3>
      {item && <div className="mt-2 flex flex-col items-start gap-1">
        <p className="text-xs text-[#f5f0de]/50 sm:text-sm">{rating ? `${rating} · ` : ""}{item.subtitle} · {new Date(`${item.value}T00:00:00`).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })}</p>
      </div>}
    </div>
  </div>;
}

function MostWatchedTitleCard({ item }: { item: DetailedUserStats["mostWatchedTitle"] }) {
  const href = item ? `/${item.contentType === "tv" ? "tv" : "movie"}/${item.contentId}` : "/logs";
  return <Link href={href} aria-label={item ? `Open most watched title: ${item.title}` : "Log your first title"} className="relative col-span-1 row-span-2 h-full min-h-48 overflow-hidden border border-[#55e4d4]/35 bg-[#071116] text-center focus-visible:outline-2 focus-visible:outline-[#ff9b52] sm:min-h-56">
    {item?.posterUrl ? <Image src={item.posterUrl} alt="" fill sizes="(max-width: 639px) 33vw, 240px" className="bg-[#0b0b0b] object-contain" /> : <span className="absolute inset-0 flex items-center justify-center text-xs text-[#f5f0de]/45">No title yet</span>}
    <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/65 via-transparent to-black/75" />
    <p className="absolute inset-x-2 top-3 z-10 font-mono text-[9px] font-bold uppercase tracking-[0.12em] text-[#55e4d4] sm:inset-x-3 sm:top-4 sm:text-[10px]">Most watched title</p>
  </Link>;
}

function TopCountriesCard({ items }: { items: StatDistributionItem[] }) {
  const combinedCountries = new Map<string, { label: string; count: number }>();
  for (const item of items) {
    const normalizedLabel = item.label.trim();
    const countryCode = /^[a-z]{2}$/i.test(normalizedLabel)
      ? normalizedLabel.toUpperCase()
      : getCountryCode(normalizedLabel);
    const key = countryCode || normalizedLabel.toLocaleLowerCase();
    const existing = combinedCountries.get(key);
    if (existing) {
      existing.count += item.count;
    } else {
      const label = countryCode && typeof Intl !== "undefined" && "DisplayNames" in Intl
        ? new Intl.DisplayNames(["en"], { type: "region" }).of(countryCode) || normalizedLabel
        : normalizedLabel;
      combinedCountries.set(key, { label, count: item.count });
    }
  }
  const countries = [...combinedCountries.values()].sort((a, b) => b.count - a.count).slice(0, 3);
  return <Link href="/passport" className="col-span-2 flex h-full min-h-24 flex-col justify-center border-l-2 border-[#ff9b52]/55 bg-[#111a1b]/65 py-3 pl-3 transition focus-visible:outline-2 focus-visible:outline-[#ff9b52] sm:min-h-32 sm:py-4 sm:pl-4">
    <h3 className="font-mono text-[9px] font-bold uppercase tracking-[0.16em] text-[#ff9b52] sm:text-[10px]">Countries</h3>
    {countries.length ? <div className="mt-4 flex w-full justify-start sm:mt-5">
      {countries.map((item) => {
        const countryCode = getCountryCode(item.label);
        return <div key={item.label} className="flex w-1/3 min-w-0 flex-col items-center justify-center gap-2 px-1 text-center sm:gap-3 sm:px-2">
          {countryCode ? <span className="relative size-10 overflow-hidden border border-[#f5f0de]/20 sm:size-12"><Image src={`https://flagcdn.com/w160/${countryCode.toLowerCase()}.png`} alt={`${item.label} flag`} fill sizes="(max-width: 639px) 40px, 48px" className="object-cover" /></span> : <span className="flex size-10 items-center justify-center border border-[#55e4d4]/30 bg-[#071116] px-1 text-center text-[8px] font-semibold text-[#f5f0de] sm:size-12 sm:text-[10px]">{item.label}</span>}
          <p className="font-mono text-[10px] text-[#55e4d4] sm:text-xs">{item.count} titles</p>
        </div>;
      })}
    </div> : <p className="mt-3 text-xs text-[#f5f0de]/45">Country details appear as you log titles.</p>}
  </Link>;
}

function PeopleCard({ title, items, onItemClick, onViewMore }: { title: string; items: StatDistributionItem[]; onItemClick?: (value: string) => void; onViewMore: () => void }) {
  const top = items.slice(0, 5);
  const isDirector = title === "Top directors";
  return <div className="col-span-3 min-w-0">
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-lg font-bold tracking-tight text-[#f5f0de] sm:text-xl">{title}</h3>
      <button type="button" onClick={onViewMore} className="text-[10px] font-semibold uppercase tracking-[0.12em] text-white/40 transition hover:text-white/75">View all</button>
    </div>
    {top.length ? <div className="-mx-1 mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-4">
      {top.map((item, index) => <button key={item.label} type="button" onClick={onItemClick ? () => onItemClick(item.label) : undefined} className={`relative aspect-square shrink-0 snap-start overflow-hidden border border-[#55e4d4]/30 bg-[#0b1c22] text-left focus-visible:outline-2 focus-visible:outline-[#ff9b52] ${isDirector ? "w-[22%] sm:w-[16%] lg:w-[11%]" : "w-[28%] sm:w-[20%] lg:w-[14%]"}`}>
        {item.imageUrl ? <Image src={item.imageUrl} alt={`${item.label} portrait`} fill sizes={isDirector ? "(max-width: 639px) 22vw, (max-width: 1023px) 16vw, 11vw" : "(max-width: 639px) 28vw, (max-width: 1023px) 20vw, 14vw"} className="object-cover" /> : <span className="absolute inset-0 flex items-center justify-center text-3xl font-black text-[#ff9b52]">{item.label.slice(0, 1).toUpperCase()}</span>}
        <span className="absolute inset-0 bg-gradient-to-t from-[#061014]/95 via-[#061014]/5 to-[#061014]/35" />
        <span className={`absolute left-2 top-1.5 font-mono font-bold text-[#55e4d4] drop-shadow ${isDirector ? "text-sm sm:text-base" : "text-xl sm:text-2xl"}`}>#{index + 1}</span>
        <span className={`absolute right-2 top-2 font-mono font-bold text-[#ff9b52] drop-shadow ${isDirector ? "text-[10px] sm:text-xs" : "text-sm sm:text-base"}`}>{item.count}×</span>
        <span title={item.label} className={`absolute line-clamp-2 font-semibold leading-tight text-[#f5f0de] drop-shadow ${isDirector ? "inset-x-2 bottom-2 text-xs sm:text-sm" : "inset-x-3 bottom-3 text-base sm:text-lg"}`}>{item.label}</span>
      </button>)}
    </div> : <p className="mt-3 py-4 text-sm leading-6 text-white/40">People will appear as you log titles.</p>}
  </div>;
}

function PeopleRankingModal({ title, items, onClose, onItemClick }: { title: string; items: StatDistributionItem[]; onClose: () => void; onItemClick?: (value: string) => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/80 p-3 backdrop-blur-sm sm:items-center" role="presentation">
    <button type="button" className="absolute inset-0" onClick={onClose} aria-label="Close ranking" />
    <div role="dialog" aria-modal="true" aria-label={`${title} ranking`} className="relative flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#f5f0de]/15 bg-[#1c1a17] text-[#f5f0de] shadow-2xl">
      <div className="flex items-center justify-between border-b border-[#f5f0de]/10 p-4 sm:p-5">
        <div><h3 className="text-lg font-bold">{title}</h3><p className="text-xs text-[#f5f0de]/45">Full ranking · {items.length} people</p></div>
        <button type="button" onClick={onClose} aria-label="Close ranking" className="rounded-full p-2 text-[#f5f0de]/60 hover:bg-[#f5f0de]/10 hover:text-white"><X className="h-5 w-5" /></button>
      </div>
      <div className="overflow-y-auto p-3 sm:p-4">
        {items.map((item, index) => <button key={item.label} type="button" onClick={onItemClick ? () => onItemClick(item.label) : undefined} className="flex w-full items-center gap-3 border-b border-[#f5f0de]/10 px-2 py-3 text-left last:border-0 hover:bg-[#f5f0de]/5 focus-visible:outline-2 focus-visible:outline-[#c45b2a]">
          <span className="w-7 shrink-0 text-sm font-bold text-[#d46b35]">{index + 1}</span>
          <span className="flex h-12 w-9 shrink-0 items-center justify-center overflow-hidden rounded border border-[#f5f0de]/10 bg-[#25211d] text-sm font-bold text-[#d46b35]">
            {item.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img loading="lazy" src={item.imageUrl} alt="" className="h-full w-full object-cover" />
            ) : item.label.slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{item.label}</span>
          <span className="shrink-0 text-sm text-[#f5f0de]/50">{item.count} {item.count === 1 ? "title" : "titles"}</span>
        </button>)}
      </div>
    </div>
  </div>;
}

function LanguagesCard({ items, onItemClick }: { items: StatDistributionItem[]; onItemClick?: (value: string) => void }) {
  const languages = items.filter((item) => item.label.trim() && !/^\d+$/.test(item.label.trim())).slice(0, 5);
  const maxCount = Math.max(1, ...languages.map((item) => item.count));
  return <div>
    {languages.length ? <div className="grid grid-cols-5 items-end gap-2 border-l-2 border-[#55e4d4]/55 bg-[#0b1c22]/45 px-3 py-3 sm:gap-3 sm:px-4" aria-label="Top languages by title count">
      {languages.map((item, index) => <button key={item.label} type="button" onClick={onItemClick ? () => onItemClick(item.label) : undefined} className="flex min-w-0 flex-col items-center justify-end gap-1 focus-visible:outline-2 focus-visible:outline-[#ff9b52]" aria-label={`${item.label}: ${item.count} titles`}>
        <span className="font-mono text-[10px] font-medium tabular-nums text-[#f5f0de]/75 sm:text-xs">{item.count}</span>
        <span className="flex h-10 w-full items-end justify-center border-b border-[#55e4d4]/20 sm:h-12" aria-hidden="true"><span className={`block w-2/3 min-w-1 transition-[height] ${index === 0 ? "bg-[#ff9b52]" : "bg-[#55e4d4]/55"}`} style={{ height: `${(item.count / maxCount) * 100}%` }} /></span>
        <span title={item.label} className="w-full truncate text-center font-mono text-[9px] font-medium text-[#f5f0de]/75 sm:text-[11px]">{item.label}</span>
      </button>)}
    </div> : <p className="mt-3 text-xs text-[#f5f0de]/45">Language details aren&apos;t available yet.</p>}
  </div>;
}

export default function StatsInsights({ stats, onStatClick, onTasteClick, filterAction }: StatsInsightsProps) {
  const [openRanking, setOpenRanking] = useState<"director" | "actor" | null>(null);
  const rankingItems = openRanking === "actor" ? stats.topActors : stats.topDirectors;
  const rankingTitle = openRanking === "actor" ? "Top actors" : "Top directors";
  return <section className={`${styles.console} mb-10 w-full p-3.5 text-[#f5f0de] sm:p-5`} aria-label="Profile statistics">
    <div className="mb-3 flex items-end justify-between gap-3 border-b border-[#55e4d4]/25 pb-3 sm:mb-4 sm:pb-4">
      <div><p className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-[#55e4d4] sm:text-[10px]">CANISTERR / PERSONAL ARCHIVE</p><h2 className="mt-1 font-mono text-xl font-bold uppercase tracking-[0.05em] text-[#f5f0de] sm:text-2xl">Cinema stats</h2></div>
      {filterAction ? <div className="shrink-0">{filterAction}</div> : null}
    </div>
    <div className="grid grid-cols-3 gap-x-3 gap-y-4 sm:gap-x-5 sm:gap-y-5">
      <RecentlyWatchedCard stats={stats} />
      <CollectionOverview stats={stats} onStatClick={onStatClick} />
      <SectionHeading number="01">The rating mix</SectionHeading>
      <RatingDistribution stats={stats} onStatClick={onStatClick} />
      <SectionHeading number="02">Your taste</SectionHeading>
      <div className="col-span-3 grid grid-cols-3 items-stretch gap-x-3 gap-y-2 sm:gap-x-5">
        <TopGenres items={stats.genreDistribution} onItemClick={onTasteClick ? (value) => onTasteClick("genre", value) : undefined} />
        <MostWatchedTitleCard item={stats.mostWatchedTitle} />
        <div className="col-span-2 grid grid-cols-2 divide-x divide-white/10 border-b border-white/10 pb-2 sm:pb-3">
          <SmallMetric label="Monthly average" value={stats.monthlyAverage} />
          <SmallMetric label="Rewatches" value={stats.rewatchCount} />
        </div>
      </div>
      <SectionHeading number="03">Where you watch</SectionHeading>
      <div className="col-span-3 grid grid-cols-3 items-stretch gap-x-3 sm:gap-x-5">
        <TheatreRunRate stats={stats} />
        <TopCountriesCard items={stats.passportCountryDistribution} />
      </div>
      <SectionHeading number="04">Your viewing rhythm</SectionHeading>
      <VerdictCard stats={stats} onStatClick={onStatClick} />
      <MonthCard stats={stats} />
      <SectionHeading number="05">Languages</SectionHeading>
      <div className="col-span-3"><LanguagesCard items={stats.languageDistribution} onItemClick={onTasteClick ? (value) => onTasteClick("language", value) : undefined} /></div>
      <SectionHeading number="06">People in your films</SectionHeading>
      <PeopleCard title="Top actors" items={stats.topActors} onItemClick={onTasteClick ? (value) => onTasteClick("actor", value) : undefined} onViewMore={() => setOpenRanking("actor")} />
      <PeopleCard title="Top directors" items={stats.topDirectors} onItemClick={onTasteClick ? (value) => onTasteClick("director", value) : undefined} onViewMore={() => setOpenRanking("director")} />
    </div>
    {openRanking && <PeopleRankingModal title={rankingTitle} items={rankingItems} onClose={() => setOpenRanking(null)} onItemClick={onTasteClick ? (value) => onTasteClick(openRanking === "actor" ? "actor" : "director", value) : undefined} />}
  </section>;
}
