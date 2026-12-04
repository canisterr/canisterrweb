"use client";

import Link from "next/link";
import Image from "@/components/AppImage";
import { useCurrentUser } from "@/components/CurrentUserProvider";
import ShareLinkButton from "@/components/ShareLinkButton";
import { addToWatchlist } from "@/lib/logs";
import { useState } from "react";
import type { DailyCutEdition, DailyCutStory } from "@/lib/daily-cut-core";

function Story({ story, date, gem = false }: { story: DailyCutStory; date: string; gem?: boolean }) {
  const { user } = useCurrentUser();
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const poster = story.posterUrl;
  const movieHref = story.movieId ? `/movie/${story.movieId}` : undefined;
  async function saveGem() {
    if (!user || !story.movieId) { window.location.href = "/auth/login?redirect=/dailycut"; return; }
    if (saving || saved) return;
    setSaving(true);
    try { await addToWatchlist(user.id, story.movieId, "movie", { title: story.title, poster_url: poster, release_date: typeof story.evidence.release_date === "string" ? story.evidence.release_date : null }); setSaved(true); }
    catch { window.alert("Could not add this movie to your watchlist. Try again."); }
    finally { setSaving(false); }
  }
  return <article className={`grid gap-4 border-t border-white/10 py-5 ${poster ? "sm:grid-cols-[92px_1fr]" : "sm:grid-cols-1"}`}>
    {poster ? <div className="relative aspect-[2/3] w-full max-w-[140px] bg-[#151515]"><Image src={poster} alt={`${story.title} artwork`} fill sizes="(max-width: 640px) 36vw, 140px" className="object-cover" loading="lazy" /></div> : null}
    <div className="min-w-0"><div className="flex items-start justify-between gap-3"><h3 className="font-serif text-xl leading-tight text-[#f5f0de]">{movieHref ? <Link href={movieHref} className="hover:text-[#ff9b52]">{story.title}</Link> : story.title}</h3><ShareLinkButton href={`/dailycut/${date}#${encodeURIComponent(story.recordId)}`} title={story.title} text={story.description} className="shrink-0 rounded-full border border-white/15 p-2 text-white/60 hover:text-white" /></div>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-white/65">{story.description}</p>
      {story.notableContribution && <p className="mt-2 text-xs leading-5 text-[#ffb36b]">{story.notableContribution}</p>}
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-white/40">{story.year ? <span>{story.year}{story.anniversaryYears ? ` · ${story.anniversaryYears} years ago` : ""}</span> : null}{story.language ? <span>{story.language}</span> : null}{story.runtime ? <span>{story.runtime} min</span> : null}{story.genre ? <span>{story.genre}</span> : null}{story.profession ? <span>{story.profession}{story.age ? ` · age ${story.age}` : story.deceased ? " · birth anniversary" : ""}</span> : null}</div>
      {story.sourceUrls.length > 0 && <a className="mt-3 inline-block text-xs text-[#ff9b52] underline decoration-white/20 underline-offset-4" href={story.sourceUrls[0]} target="_blank" rel="noreferrer">Source ↗</a>}
      {gem && <div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={() => void saveGem()} disabled={saving || saved} className="rounded-full bg-[#ff7a1a] px-4 py-2 text-xs font-bold text-black disabled:opacity-60">{saved ? "Added to watchlist" : saving ? "Saving…" : "Add to watchlist"}</button>{movieHref && <Link href={movieHref} className="rounded-full border border-white/15 px-4 py-2 text-xs font-semibold text-white/80">View movie</Link>}</div>}
    </div>
  </article>;
}

export default function DailyCutView({ edition, previousDate, nextDate, mock = false }: { edition: DailyCutEdition | null; previousDate: string | null; nextDate: string | null; mock?: boolean }) {
  const sections = [
    ["On This Day", edition?.content.onThisDay || []],
    ["Inside the Movie", edition?.content.insideTheMovie || []],
    ["Born Today", edition?.content.bornToday || []],
    ["Release Anniversaries", edition?.content.releaseAnniversaries || []],
    ["Did You Know?", edition?.content.didYouKnow || []],
  ] as const;
  return <main className="min-h-screen bg-[#0b0b0b] px-5 py-8 text-[#f5f0de] sm:px-8 sm:py-12"><div className="mx-auto max-w-5xl">
    <header className="border-b border-white/15 pb-6"><Link href="/" className="text-xs font-semibold uppercase tracking-[.18em] text-white/45">Canisterr</Link><p className="mt-8 text-xs font-bold uppercase tracking-[.28em] text-[#ff9b52]">The Daily Cut</p><h1 className="mt-2 font-serif text-4xl sm:text-6xl">Your daily dose of cinema.</h1><div className="mt-5 flex flex-wrap items-center justify-between gap-4"><p className="text-sm text-white/55">{edition ? new Date(`${edition.edition_date}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }) : "Edition unavailable"}{edition?.edition_number ? ` · Edition ${edition.edition_number}` : ""}</p><div className="flex items-center gap-3"><Link href={previousDate ? `/dailycut/${previousDate}` : "/dailycut/archive"} className="text-sm text-white/65">← Previous</Link>{nextDate && <Link href={`/dailycut/${nextDate}`} className="text-sm text-white/65">Next →</Link>}<Link href="/dailycut" className="text-sm text-[#ff9b52]">Today</Link><Link href="/dailycut/archive" className="text-sm text-white/55">Archive</Link><ShareLinkButton href={edition ? `/dailycut/${edition.edition_date}` : "/dailycut"} title="The Daily Cut" text={edition?.headline || "Your daily dose of cinema."} className="rounded-full border border-white/15 px-3 py-2 text-sm text-white/70" showLabel /></div></div></header>
    {mock && <p className="mt-5 border border-[#ff7a1a]/35 bg-[#ff7a1a]/5 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[#ffb36b]">Mock preview · sample entries below are not real cinema facts</p>}
    {edition ? <><section className="border-b border-white/15 py-8"><p className="text-xs font-bold uppercase tracking-[.2em] text-[#ff9b52]">Today’s lead</p><h2 className="mt-3 max-w-4xl font-serif text-3xl leading-tight sm:text-5xl">{edition.headline}</h2><p className="mt-4 max-w-3xl text-base leading-7 text-white/65">{edition.introduction}</p>{edition.content.heroRecordId && [...edition.content.onThisDay, ...edition.content.releaseAnniversaries, ...edition.content.bornToday].filter(s => s.recordId === edition.content.heroRecordId).map(s => <Story key={s.recordId} story={s} date={edition.edition_date} />)}</section>
      {sections.map(([title, stories]) => stories.length > 0 && <section key={title} className="py-7"><h2 className="font-serif text-2xl">{title}</h2><div className="mt-2">{stories.map(story => <div id={story.recordId} key={story.recordId}><Story story={story} date={edition.edition_date} /></div>)}</div></section>)}
      {edition.content.hiddenGem && <section className="my-7 border-y border-[#ff7a1a]/35 bg-[#ff7a1a]/5 px-5 py-6 sm:px-7"><p className="text-xs font-bold uppercase tracking-[.22em] text-[#ff9b52]">Today’s Hidden Gem</p><div className="mt-2"><Story story={edition.content.hiddenGem} date={edition.edition_date} gem /></div></section>}
      {edition.status === "partial" && <p className="mt-6 border-t border-white/10 pt-4 text-xs text-white/35">A partial edition: only supported, verified records are shown.</p>}</> : <div className="py-20 text-center"><h2 className="font-serif text-3xl">No edition for this date</h2><p className="mt-3 text-sm text-white/50">Historical editions are not generated on demand.</p><Link href="/dailycut" className="mt-6 inline-block rounded-full bg-[#ff7a1a] px-5 py-3 text-sm font-bold text-black">Go to today’s edition</Link></div>}
    <footer className="mt-14 border-t border-white/10 py-6 text-xs text-white/35">The Daily Cut · Verified cinema records, shared daily.</footer>
  </div></main>;
}
