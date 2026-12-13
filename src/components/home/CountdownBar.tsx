"use client";

import { useEffect, useRef, useState } from "react";
import Image from "@/components/AppImage";
import Link from "next/link";
import FilmTitle from "@/components/FilmTitle";
import { getDunePart } from "@/lib/film-typography";
import styles from "./CountdownBar.module.css";
import type { MovieLog } from "@/types";

type CountdownEntry = { log: MovieLog; target: number };

function getCountdownTarget(value: string): number {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).getTime();
}

function formatDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(year, month - 1, day));
}

function CountdownCard({ entry, now }: { entry: CountdownEntry; now: number }) {
  const { log, target } = entry;

  const remainingHours = Math.max(0, Math.floor((target - now) / 3_600_000));
  const days = Math.floor(remainingHours / 24);
  const hours = remainingHours % 24;
  const title = log.content_summary?.title || log.title_snapshot || "Upcoming title";
  const duneTitle = getDunePart(log.content_id, log.content_type);
  const poster = log.content_summary?.poster_url || log.poster_url_snapshot || null;
  const href = `/${log.content_type}/${log.content_id}`;

  return (
    <Link href={href} className={styles.card} aria-label={`${title}, releases ${formatDate(log.countdown_date!)}. ${days} days and ${hours} hours remaining.`}>
      <div className={styles.poster}>
        {poster && <Image src={poster} alt="" fill sizes="56px" className="object-cover" />}
      </div>
      <div className={styles.details}>
        {poster && <Image src={poster} alt="" fill sizes="(max-width: 640px) 65vw, 600px" className={styles.posterBackground} />}
        <p className={styles.date}>Releases {formatDate(log.countdown_date!)}</p>
        <p className={`${styles.title}${duneTitle ? ` ${styles.duneTitle}` : ""}`}>
          <FilmTitle title={title} contentId={log.content_id} mediaType={log.content_type} />
        </p>
      </div>
      <div className={styles.timer} aria-hidden="true">
        <span className={styles.timeUnit}>
          <strong>{String(days).padStart(2, "0")}</strong>
          <span>{days === 1 ? "day" : "days"}</span>
        </span>
        <span className={styles.separator}>/</span>
        <span className={styles.timeUnit}>
          <strong>{String(hours).padStart(2, "0")}</strong>
          <span>{hours === 1 ? "hour" : "hours"}</span>
        </span>
      </div>
    </Link>
  );
}

export default function CountdownBar({ logs }: { logs: MovieLog[] }) {
  const [now, setNow] = useState(() => Date.now());
  const [activeIndex, setActiveIndex] = useState(0);
  const carouselRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const countdowns = logs
    .filter((log) => typeof log.countdown_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(log.countdown_date))
    .map((log) => ({ log, target: getCountdownTarget(log.countdown_date!) }))
    .filter((entry) => entry.target > now)
    .sort((first, second) => first.target - second.target);

  useEffect(() => {
    if (activeIndex >= countdowns.length) setActiveIndex(Math.max(0, countdowns.length - 1));
  }, [activeIndex, countdowns.length]);

  if (!countdowns.length) return null;

  const moveTo = (index: number) => {
    carouselRef.current?.scrollTo({ left: index * carouselRef.current.clientWidth, behavior: "smooth" });
    setActiveIndex(index);
  };

  return (
    <section className="mb-4" aria-label="Release countdowns">
      <div
        ref={carouselRef}
        onScroll={(event) => {
          const element = event.currentTarget;
          const nextIndex = Math.round(element.scrollLeft / Math.max(1, element.clientWidth));
          setActiveIndex(Math.min(countdowns.length - 1, nextIndex));
        }}
        className="flex snap-x snap-mandatory gap-0 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        aria-label="Swipe through release countdowns"
      >
        {countdowns.map((entry) => <CountdownCard key={entry.log.id} entry={entry} now={now} />)}
      </div>
      {countdowns.length > 1 ? (
        <div className="mt-2 flex items-center justify-center gap-1.5" role="group" aria-label="Choose a countdown">
          {countdowns.map((entry, index) => (
            <button
              key={entry.log.id}
              type="button"
              onClick={() => moveTo(index)}
              aria-label={`Show countdown ${index + 1}: ${entry.log.content_summary?.title || entry.log.title_snapshot || "Upcoming title"}`}
              aria-current={activeIndex === index ? "true" : undefined}
              className={`h-1.5 rounded-full transition-all duration-300 ${activeIndex === index ? "w-5 bg-[#ff7a1a]" : "w-1.5 bg-white/30 hover:bg-white/60"}`}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
