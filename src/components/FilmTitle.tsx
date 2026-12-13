import localFont from "next/font/local";
import { getDunePart } from "@/lib/film-typography";
import styles from "./FilmTitle.module.css";

const duneRise = localFont({
  src: "../../public/fonts/dune-rise/Dune_Rise.ttf",
  display: "swap",
  weight: "400",
  preload: false,
});

type FilmTitleProps = {
  title: string | null | undefined;
  contentId?: number | string | null;
  mediaType?: string | null;
  className?: string;
};

export default function FilmTitle({ title, contentId, mediaType, className = "" }: FilmTitleProps) {
  const part = getDunePart(contentId, mediaType);
  if (!part || !title) return title;
  const subtitle = part === 1 && !/part|\b1\b|\bi\b/i.test(title)
    ? null : `Part ${["One", "Two", "Three"][part - 1]}`;

  return <span className={`${styles.title} ${className}`}>
    <span className="sr-only">{title}</span>
    <span className={`${duneRise.className} ${styles.word}`} aria-hidden="true">Dune</span>
    {subtitle && <span className={styles.part} aria-hidden="true">{subtitle}</span>}
  </span>;
}
