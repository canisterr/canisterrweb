"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import FilmTitle from "@/components/FilmTitle";
import styles from "./FilmDiaryTicket.module.css";

type Props = {
  title: string;
  contentId: number;
  mediaType: "movie" | "tv";
  contentHref: string;
  posterUrl?: string | null;
  year: number | null;
  director?: string | null;
  directorHref?: string;
  review?: string | null;
  username: string;
  avatarUrl?: string | null;
  authorHref: string;
  watchedDate: string;
  verdict: string;
};

export default function FilmDiaryTicket(props: Props) {
  const reviewRef = useRef<HTMLParagraphElement>(null);
  const [reviewOverflows, setReviewOverflows] = useState(false);

  useEffect(() => {
    const element = reviewRef.current;
    if (!element) return;
    const measure = () => setReviewOverflows(element.scrollHeight > element.clientHeight + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [props.review]);

  return (
    <div className={styles.frame}>
      <article className={styles.ticket} aria-label={`${props.title} film diary`}>
        <div className={styles.main}>
          <Link href={props.contentHref} className={styles.poster} aria-label={`Open ${props.title}`}>
            {props.posterUrl ? (
              <img src={props.posterUrl} alt={props.title} />
            ) : <span>No poster</span>}
          </Link>
          <div className={styles.copy}>
            <Link href={props.contentHref}>
              <h1 className={styles.title}>
                <FilmTitle title={props.title} contentId={props.contentId} mediaType={props.mediaType} />
              </h1>
            </Link>
            <div className={styles.credits}>
              {props.year && <span>{props.year}</span>}
              {props.year && props.director && <span aria-hidden="true">·</span>}
              {props.director && (props.directorHref ? (
                <Link href={props.directorHref}>{props.director}</Link>
              ) : <span>{props.director}</span>)}
            </div>
            <div className={styles.ratingAndDate}>
              <span className={styles.verdict}>{props.verdict}</span>
              <span className={styles.date}>{props.watchedDate}</span>
            </div>
          </div>
        </div>
        {props.review?.trim() && <p ref={reviewRef} className={styles.review}>{props.review}</p>}
        <footer className={styles.footer}>
          <Link href={props.authorHref} className={styles.author}>
            <span className={styles.avatar}>
              {props.avatarUrl ? <img src={props.avatarUrl} alt="" /> : props.username.charAt(0).toUpperCase()}
            </span>
            <span className={styles.identity}>
              <span className={styles.username}>{props.username}</span>
            </span>
          </Link>
          <span className={styles.brand}>canisterr.</span>
        </footer>
      </article>
      {reviewOverflows && (
        <details className={styles.fullReview}>
          <summary>Read full review</summary>
          <p>{props.review}</p>
        </details>
      )}
    </div>
  );
}
