"use client";
import FilmTitle from "@/components/FilmTitle";

import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import Link from "next/link";
import Image from "@/components/AppImage";
import { getCountryCode } from "@/lib/passport";
import { getReactionAverageLabel, type DetailedUserStats, type StatDistributionItem } from "@/lib/profile";
import styles from "./home/HomeStatsBento.module.css";

interface StatsInsightsProps {
  stats: DetailedUserStats;
  onStatClick?: (type: "all" | "movie" | "tv" | "masterpiece" | "good" | "average" | "bad") => void;
  onTasteClick?: (type: "genre" | "actor" | "director" | "language", value: string) => void;
  filterAction?: ReactNode;
}

const CARD = "min-w-0 overflow-hidden rounded-xl border sm:rounded-2xl";
const SURFACE = {
  carbon: "border-[#f5f0de]/15 bg-[#0e0d0b]",
  charcoal: "border-[#f5f0de]/10 bg-[#1c1a17]",
  orange: "border-[#c45b2a] bg-[#c45b2a]",
  cream: "border-[#f5f0de] bg-[#f5f0de]",
};
const LABEL = "text-[10px] font-black uppercase tracking-[0.2em] text-[#f5f0de]/45 sm:text-xs";

type StatsTone = keyof typeof SURFACE;

function MetricCard({ label, value, tone, onClick }: { label: string; value: string | number; tone: StatsTone; onClick?: () => void }) {
  const className = `flex h-24 flex-col items-center justify-center p-2 text-center transition-colors sm:h-28 sm:p-3 lg:h-32 ${onClick ? "cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c45b2a]" : ""}`;
  const content = <>
    <span className={`text-[9px] font-black uppercase tracking-[0.14em] sm:text-[10px] sm:tracking-[0.18em] ${tone === "orange" ? "text-[#ff7a1a]" : "text-[#f5f0de]/50"}`}>{label}</span>
    <span className={`mt-2 text-2xl font-black leading-none tracking-normal sm:text-4xl ${tone === "orange" ? "text-[#ff7a1a]" : "text-[#f5f0de]"}`}>{value}</span>
  </>;
  return onClick ? <button type="button" onClick={onClick} className={className}>{content}</button> : <div className={className}>{content}</div>;
}

function RatingDistribution({ stats, onStatClick }: { stats: DetailedUserStats; onStatClick?: StatsInsightsProps["onStatClick"] }) {
  const categories = [
    { label: "Bad", key: "bad" as const, count: stats.badCount, color: "#595959", text: "text-[#777]" },
    { label: "Average", key: "average" as const, count: stats.averageCount, color: "#918a7c", text: "text-[#a49d90]" },
    { label: "Good", key: "good" as const, count: stats.goodCount, color: "#f5f0de", text: "text-[#f5f0de]" },
    { label: "Masterpiece", key: "masterpiece" as const, count: stats.masterpieceCount, color: "#c45b2a", text: "text-[#c45b2a]" },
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

  const bars = total
    ? segments.flatMap((item) => Array.from({ length: item.segments }, (_, index) => <span key={`${item.key}-${index}`} className="h-7 rounded-[2px] sm:h-9" style={{ backgroundColor: item.color }} />))
    : Array.from({ length: segmentCount }, (_, index) => <span key={index} className="h-7 rounded-[2px] bg-[#f5f0de]/10 sm:h-9" />);

  return <div className="col-span-3 min-w-0 px-2 py-4 sm:px-6 sm:py-6">
    <div className="grid gap-1 sm:gap-2" style={{ gridTemplateColumns: `repeat(${segmentCount}, minmax(0, 1fr))` }} role="img" aria-label={`Rating distribution across ${total} rated logs`}>
      {bars}
    </div>
    <div className="mt-3 grid grid-cols-4 gap-2 sm:mt-4 sm:gap-4">
      {segments.map((item) => <button key={item.key} type="button" onClick={onStatClick ? () => onStatClick(item.key) : undefined} className={`min-w-0 text-center ${onStatClick ? "focus-visible:outline-2 focus-visible:outline-[#c45b2a]" : "cursor-default"}`}>
        <span className={`block text-lg font-black tabular-nums sm:text-2xl ${item.text}`}>{item.percentage}%</span>
        <span className="mt-1 block truncate text-[10px] text-[#f5f0de]/55 sm:mt-2 sm:text-sm">{item.label}</span>
      </button>)}
    </div>
  </div>;
}

function TopGenres({ items, onItemClick }: { items: StatDistributionItem[]; onItemClick?: (value: string) => void }) {
  const top = items.slice(0, 4);
  const maxPercentage = Math.max(1, ...top.map((item) => item.percentage));
  return <div className={`${CARD} ${SURFACE.orange} col-span-2 flex min-h-32 flex-col p-2 sm:min-h-40 sm:p-3`}>
    <h3 className="text-sm font-black tracking-tight text-[#0e0d0b] sm:text-base">Top genres</h3>
    {top.length ? <div className="mt-2 grid flex-1 grid-cols-4 items-end gap-2 sm:mt-3 sm:gap-3" aria-label="Top genres by share">
      {top.map((item, index) => <button key={item.label} type="button" onClick={onItemClick ? () => onItemClick(item.label) : undefined} className="flex min-w-0 flex-col items-center justify-end gap-1.5 focus-visible:outline-2 focus-visible:outline-[#0e0d0b]" aria-label={`${item.label}: ${item.percentage}%`}>
        <span className={`text-xs font-black tabular-nums sm:text-base ${index === 0 ? "text-[#0e0d0b]" : "text-[#0e0d0b]/70"}`}>{item.percentage}%</span>
        <span className="flex h-12 w-full items-end justify-center border-b border-black/20 sm:h-16" aria-hidden="true"><span className={`block w-2/3 min-w-2 transition-[height] ${index === 0 ? "bg-[#0e0d0b]" : "bg-[#0e0d0b]/65"}`} style={{ height: `${(item.percentage / maxPercentage) * 100}%` }} /></span>
        <span className="w-full truncate text-center text-[11px] font-bold text-[#0e0d0b] sm:text-sm">{item.label}</span>
      </button>)}
    </div> : <p className="mt-8 text-sm text-[#0e0d0b]/55">Genres will appear as you log titles.</p>}
  </div>;
}

function SmallMetric({ label, value, tone, detail }: { label: string; value: string | number; tone: StatsTone; detail?: string }) {
  const isLight = tone === "orange" || tone === "cream";
  const compactValue = String(value).length > 5;
  return <div className={`${CARD} ${SURFACE[tone]} flex min-h-20 flex-col items-center justify-center p-2 text-center sm:min-h-20 sm:p-3`}>
    <p className={`whitespace-nowrap text-[8px] font-black uppercase tracking-[0.12em] sm:text-[10px] sm:tracking-[0.14em] ${isLight ? "text-[#0e0d0b]/60" : "text-[#f5f0de]/50"}`}>{label}</p>
    <p className={`mt-2 whitespace-nowrap font-black leading-none tabular-nums ${compactValue ? "text-xl tracking-tight sm:text-2xl" : "text-2xl tracking-normal sm:text-3xl"} ${isLight ? "text-[#0e0d0b]" : "text-[#f5f0de]"}`}>{value}</p>
    {detail && <p className={`mt-2 text-[10px] leading-tight sm:text-xs ${isLight ? "text-[#0e0d0b]/50" : "text-[#f5f0de]/45"}`}>{detail}</p>}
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
  return <div className={`${CARD} ${SURFACE.carbon} col-span-2 flex min-h-40 min-w-0 flex-col p-3 text-[#f5f0de] sm:p-6`}>
    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#f5f0de]/45 sm:text-xs">Your verdict</p>
    <div className="mt-3 grid flex-1 grid-cols-1 gap-4 sm:mt-5 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] sm:items-center sm:gap-8">
      <h3 className="min-w-0 max-w-full break-words text-2xl font-black leading-tight text-[#f5f0de] sm:text-3xl lg:text-4xl">{overallVerdict}</h3>
      <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-x-6 sm:gap-y-5">
        {verdicts.map((item) => <button key={item.key} type="button" onClick={onStatClick ? () => onStatClick(item.key) : undefined} className="min-w-0 text-left focus-visible:outline-2 focus-visible:outline-[#f5f0de]">
          <span className={`block text-2xl font-black leading-none tabular-nums sm:text-3xl ${item.label === overallVerdict ? "text-[#f5f0de]" : "text-[#f5f0de]/75"}`}>{item.count}</span>
          <span className="mt-1 block break-words text-[10px] font-bold uppercase leading-tight tracking-wide text-[#f5f0de]/45 sm:text-xs">{item.label}</span>
        </button>)}
      </div>
    </div>
  </div>;
}

function MonthCard({ stats }: { stats: DetailedUserStats }) {
  return <div className={`${CARD} ${SURFACE.charcoal} flex min-h-32 flex-col items-center justify-center p-3 text-center sm:p-5`}>
    <h3 className={LABEL}>This month</h3>
    <div className="mt-3 grid w-full grid-cols-2 gap-2">
      <div><p className="text-2xl font-black leading-none text-[#d46b35] sm:text-4xl">{stats.movieCountThisMonth}</p><p className="mt-2 text-xs font-bold text-[#f5f0de]/50">Movies</p></div>
      <div><p className="text-2xl font-black leading-none text-[#d46b35] sm:text-4xl">{stats.tvCountThisMonth}</p><p className="mt-2 text-xs font-bold text-[#f5f0de]/50">TV</p></div>
    </div>
  </div>;
}

function TheatreRunRate({ stats }: { stats: DetailedUserStats }) {
  const percentage = stats.movieWatchCount > 0
    ? Math.round((stats.theatreWatchCount / stats.movieWatchCount) * 100)
    : null;

  return <div className={`${CARD} ${SURFACE.charcoal} col-span-1 flex min-h-48 flex-col items-center justify-center p-3 text-center sm:min-h-56 sm:p-5`}>
    <div className="flex flex-col items-center gap-3">
      <div>
        <h3 className={LABEL}>Theatre run rate</h3>
      </div>
      <span className="text-3xl font-black tabular-nums text-[#f5f0de] sm:text-4xl">{percentage === null ? "—" : `${percentage}%`}</span>
    </div>
    <div className="mt-4 h-1 w-full overflow-hidden bg-[#f5f0de]/10" aria-hidden="true">
      <div className="h-full bg-[#c45b2a]" style={{ width: `${percentage ?? 0}%` }} />
    </div>
  </div>;
}

function RecentlyWatchedCard({ stats }: { stats: DetailedUserStats }) {
  const item = stats.recentlyWatched;
  const rating = item?.reaction === 2 ? "Masterpiece" : item?.reaction === 1.5 ? "Average" : item?.reaction === 1 ? "Good" : item?.reaction === 0 ? "Bad" : null;
  return <div className={`${CARD} ${SURFACE.charcoal} col-span-3 flex min-h-32 items-center gap-4 p-3 sm:min-h-40 sm:gap-6 sm:p-5`}>
    <div className="relative aspect-[2/3] h-24 shrink-0 overflow-hidden rounded-lg bg-[#0e0d0b] sm:h-32">
      {item?.posterUrl ? <Image src={item.posterUrl} alt="" fill sizes="80px" className="object-cover" /> : <span className="flex h-full items-center justify-center px-2 text-center text-[9px] font-bold uppercase tracking-wider text-[#f5f0de]/30">No poster</span>}
    </div>
    <div className="min-w-0">
      <p className={LABEL}>Recently watched</p>
      <h3 className="mt-2 truncate text-lg font-black text-[#f5f0de] sm:text-2xl"><FilmTitle title={item?.title || "Your latest watch will appear here"} contentId={item?.contentId} mediaType={item?.contentType} /></h3>
      {item && <div className="mt-2 flex flex-col items-start gap-1.5">
        {rating && <span className={`${styles.recentBadge} -ml-0.5`}>{rating}</span>}
        <p className="text-xs text-[#f5f0de]/50 sm:text-sm">{item.subtitle} · {new Date(`${item.value}T00:00:00`).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })}</p>
      </div>}
    </div>
  </div>;
}

function MostWatchedTitleCard({ item }: { item: DetailedUserStats["mostWatchedTitle"] }) {
  const href = item ? `/${item.contentType === "tv" ? "tv" : "movie"}/${item.contentId}` : "/logs";
  return <Link href={href} aria-label={item ? `Open most watched title: ${item.title}` : "Log your first title"} className={`${CARD} ${SURFACE.charcoal} relative col-span-1 row-span-2 h-full min-h-48 text-center transition hover:border-[#c45b2a]/60 focus-visible:outline-2 focus-visible:outline-[#c45b2a] sm:min-h-56`}>
    {item?.posterUrl ? <Image src={item.posterUrl} alt="" fill sizes="(max-width: 639px) 33vw, 240px" className="object-contain" /> : <span className="absolute inset-0 flex items-center justify-center text-xs text-[#f5f0de]/45">No title yet</span>}
    <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0e0d0b]/75 via-transparent to-[#0e0d0b]/40" />
    <p className="absolute inset-x-2 top-3 z-10 text-[9px] font-black uppercase tracking-[0.16em] text-[#f5f0de] sm:inset-x-3 sm:top-4 sm:text-[10px]">Most watched title</p>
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
  return <Link href="/passport" className={`${CARD} col-span-2 flex h-full min-h-48 flex-col justify-center border-[#A49D90] bg-[#A49D90] p-3 transition hover:border-[#f5f0de]/70 focus-visible:outline-2 focus-visible:outline-[#c45b2a] sm:min-h-56 sm:p-5`}>
    <h3 className="text-center text-base font-black text-[#0e0d0b] sm:text-lg">Most watched countries</h3>
    {countries.length ? <div className="mt-4 flex w-full justify-center sm:mt-5">
      {countries.map((item) => {
        const countryCode = getCountryCode(item.label);
        return <div key={item.label} className="flex w-1/3 min-w-0 flex-col items-center justify-center gap-2 px-1 text-center sm:gap-3 sm:px-2">
          {countryCode ? <span className="relative size-14 overflow-hidden rounded-full border border-black/15 shadow-lg sm:size-20 lg:size-24"><Image src={`https://flagcdn.com/w160/${countryCode.toLowerCase()}.png`} alt={`${item.label} flag`} fill sizes="(max-width: 639px) 56px, (max-width: 1023px) 80px, 96px" className="object-cover" /></span> : <span className="flex size-14 items-center justify-center rounded-full bg-black/10 px-1 text-center text-[9px] font-bold text-[#0e0d0b] sm:size-20 sm:text-xs">{item.label}</span>}
          <p className="text-xs font-semibold text-[#0e0d0b]/75 sm:text-sm">{item.count} {item.count === 1 ? "title" : "titles"}</p>
        </div>;
      })}
    </div> : <p className="mt-3 text-center text-xs text-[#f5f0de]/50 sm:text-sm">Country details will appear as you log titles.</p>}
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
      {top.map((item, index) => <button key={item.label} type="button" onClick={onItemClick ? () => onItemClick(item.label) : undefined} className={`relative aspect-square shrink-0 snap-start overflow-hidden border border-white/10 bg-[#29211e] text-left focus-visible:outline-2 focus-visible:outline-[#c45b2a] ${isDirector ? "w-[22%] rounded-lg sm:w-[16%] lg:w-[11%]" : "w-[28%] rounded-xl sm:w-[20%] lg:w-[14%]"}`}>
        {item.imageUrl ? <Image src={item.imageUrl} alt={`${item.label} portrait`} fill sizes={isDirector ? "(max-width: 639px) 22vw, (max-width: 1023px) 16vw, 11vw" : "(max-width: 639px) 28vw, (max-width: 1023px) 20vw, 14vw"} className="object-cover" /> : <span className="absolute inset-0 flex items-center justify-center text-3xl font-black text-[#ff9b52]">{item.label.slice(0, 1).toUpperCase()}</span>}
        <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/20" />
        <span className={`absolute left-2 top-1.5 font-black text-white drop-shadow ${isDirector ? "text-sm sm:text-base" : "text-xl sm:text-2xl"}`}>#{index + 1}</span>
        <span className={`absolute right-2 top-2 font-bold text-white drop-shadow ${isDirector ? "text-[10px] sm:text-xs" : "text-sm sm:text-base"}`}>{item.count}×</span>
        <span title={item.label} className={`absolute line-clamp-2 font-bold leading-tight text-white drop-shadow ${isDirector ? "inset-x-2 bottom-2 text-xs sm:text-sm" : "inset-x-3 bottom-3 text-base sm:text-lg"}`}>{item.label}</span>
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
  return <div className={`${CARD} ${SURFACE.orange} p-2 sm:p-3`}>
    <h3 className="text-sm font-black text-[#0e0d0b] sm:text-base">Top languages</h3>
    {languages.length ? <div className="mt-2 grid grid-cols-5 items-end gap-2 sm:mt-3 sm:gap-3" aria-label="Top languages by title count">
      {languages.map((item, index) => <button key={item.label} type="button" onClick={onItemClick ? () => onItemClick(item.label) : undefined} className="flex min-w-0 flex-col items-center justify-end gap-1 focus-visible:outline-2 focus-visible:outline-[#0e0d0b]" aria-label={`${item.label}: ${item.count} titles`}>
        <span className="text-[10px] font-black tabular-nums text-[#0e0d0b] sm:text-xs">{item.count}</span>
        <span className="flex h-10 w-full items-end justify-center border-b border-black/20 sm:h-12" aria-hidden="true"><span className={`block w-2/3 min-w-1 transition-[height] ${index === 0 ? "bg-[#0e0d0b]" : "bg-[#0e0d0b]/65"}`} style={{ height: `${(item.count / maxCount) * 100}%` }} /></span>
        <span title={item.label} className="w-full truncate text-center text-[9px] font-bold text-[#0e0d0b] sm:text-[11px]">{item.label}</span>
      </button>)}
    </div> : <p className="mt-3 text-sm text-[#0e0d0b]/60">Language data isn&apos;t available yet.</p>}
  </div>;
}

export default function StatsInsights({ stats, onStatClick, onTasteClick, filterAction }: StatsInsightsProps) {
  const [openRanking, setOpenRanking] = useState<"director" | "actor" | null>(null);
  const rankingItems = openRanking === "actor" ? stats.topActors : stats.topDirectors;
  const rankingTitle = openRanking === "actor" ? "Top actors" : "Top directors";
  return <section className={`${styles.screenStory} mb-10 w-full`} aria-label="Profile statistics">
    {filterAction ? <div className="mb-4 flex justify-end">{filterAction}</div> : null}
    <div className="grid grid-cols-3 gap-2 sm:gap-4">
      <RecentlyWatchedCard stats={stats} />
      <div className="col-span-3 grid grid-cols-3 gap-2 sm:gap-4">
        <MetricCard label="Total logs" value={stats.totalLogged} tone="charcoal" onClick={onStatClick ? () => onStatClick("all") : undefined} />
        <MetricCard label="Movies" value={stats.movieCount} tone="charcoal" onClick={onStatClick ? () => onStatClick("movie") : undefined} />
        <MetricCard label="TV shows" value={stats.tvCount} tone="orange" onClick={onStatClick ? () => onStatClick("tv") : undefined} />
      </div>
      <RatingDistribution stats={stats} onStatClick={onStatClick} />
      <div className="col-span-3 grid grid-cols-3 items-stretch gap-2 sm:gap-4">
        <TopGenres items={stats.genreDistribution} onItemClick={onTasteClick ? (value) => onTasteClick("genre", value) : undefined} />
        <MostWatchedTitleCard item={stats.mostWatchedTitle} />
        <div className="col-span-2 grid grid-cols-2 gap-2 sm:gap-4">
          <SmallMetric label="Monthly average" value={stats.monthlyAverage} tone="charcoal" />
          <SmallMetric label="Rewatches" value={stats.rewatchCount} tone="charcoal" />
        </div>
      </div>
      <div className="col-span-3 grid grid-cols-3 items-stretch gap-2 sm:gap-4">
        <TheatreRunRate stats={stats} />
        <TopCountriesCard items={stats.passportCountryDistribution} />
      </div>
      <VerdictCard stats={stats} onStatClick={onStatClick} />
      <MonthCard stats={stats} />
      <div className="col-span-3"><LanguagesCard items={stats.languageDistribution} onItemClick={onTasteClick ? (value) => onTasteClick("language", value) : undefined} /></div>
      <PeopleCard title="Top actors" items={stats.topActors} onItemClick={onTasteClick ? (value) => onTasteClick("actor", value) : undefined} onViewMore={() => setOpenRanking("actor")} />
      <PeopleCard title="Top directors" items={stats.topDirectors} onItemClick={onTasteClick ? (value) => onTasteClick("director", value) : undefined} onViewMore={() => setOpenRanking("director")} />
    </div>
    {openRanking && <PeopleRankingModal title={rankingTitle} items={rankingItems} onClose={() => setOpenRanking(null)} onItemClick={onTasteClick ? (value) => onTasteClick(openRanking === "actor" ? "actor" : "director", value) : undefined} />}
  </section>;
}
