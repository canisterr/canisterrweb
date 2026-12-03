"use client";

import { useEffect, useState } from "react";
import Image from "@/components/AppImage";
import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./AuthShell.module.css";
import { useIsPwa } from "@/lib/pwa";

export const authInputClass = "w-full rounded-none border-0 border-b border-white/25 bg-transparent px-0 py-2.5 text-base text-[#f5f0de] outline-none transition placeholder:text-white/45 focus:border-[#ff7a1a] focus:ring-0";
export const authLabelClass = "block text-sm font-semibold text-[#f5f0de]";

export default function AuthShell({ mode, children }: { mode: "login" | "signup" | "forgot"; children: ReactNode }) {
  const isPwa = useIsPwa();
  const [loginPoster, setLoginPoster] = useState<{
    title: string;
    poster_url: string;
    mobile_posters: Array<{ title: string; poster_url: string }>;
  }>({
    title: "Dune: Part Three",
    poster_url: "https://image.tmdb.org/t/p/w1280/gknAq4pAuToh1Aq5CJfVkGQkExT.jpg",
    mobile_posters: [],
  });

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/login-poster", { cache: "no-store" })
      .then((response) => response.ok ? response.json() as Promise<{ title?: string; poster_url?: string; desktop_posters?: Array<{ title: string; poster_url: string }>; rotate_desktop?: boolean; mobile_posters?: Array<{ title: string; poster_url: string }> }> : null)
      .then((poster) => {
        if (!cancelled && poster?.poster_url?.startsWith("https://")) {
          const desktopPosters = poster.desktop_posters?.length ? poster.desktop_posters : [{ title: poster.title || "Featured film", poster_url: poster.poster_url }];
          let selectedDesktop = desktopPosters[0];
          if (poster.rotate_desktop && desktopPosters.length > 1) {
            try {
              const rotationKey = "canisterr-login-desktop-poster-index";
              const previousIndex = Number.parseInt(window.localStorage.getItem(rotationKey) || "0", 10);
              const index = Number.isSafeInteger(previousIndex) && previousIndex >= 0 ? previousIndex % desktopPosters.length : 0;
              selectedDesktop = desktopPosters[index];
              window.localStorage.setItem(rotationKey, String((index + 1) % desktopPosters.length));
            } catch { /* Use the first poster if browser storage is unavailable. */ }
          }
          setLoginPoster({ title: selectedDesktop.title, poster_url: selectedDesktop.poster_url, mobile_posters: poster.mobile_posters || [] });
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  return (
    <main className={`${styles.authPage} ${isPwa ? styles.pwaAuthPage : ""}`}>
      <div className={styles.authLayout}>
        <section className={styles.authShowcase} aria-label="Canisterr movie and television companion">
          <Image src={loginPoster.poster_url} alt={`${loginPoster.title} poster`} fill sizes="43vw" className={styles.desktopPoster} priority />
          <div className={styles.desktopPosterShade} />
          <Link href="/" className={styles.authWordmark} aria-label="Canisterr home">
            <Image src="/logo-ui.webp" alt="" width={48} height={48} priority />
            <span className={styles.authWordmarkText}>Caniste<span>rr</span></span>
          </Link>
          <div className={styles.posterStage} aria-label="Posters from TMDB and TVmaze">
            <div className={styles.posterOrbit} />
            <div className={styles.posterOrbitLower} />
            <div className={styles.posterFan}>
              {loginPoster.mobile_posters.map((poster, index) => (
                <div key={`${poster.title}-${index}`} className={`${styles.posterCard} ${index === loginPoster.mobile_posters.length - 1 ? styles.posterFeatured : styles[`poster${index + 1}`]}`}>
                  <Image src={poster.poster_url} alt={`${poster.title} poster`} fill sizes="(max-width: 760px) 22vw, 120px" priority={index < 3} />
                </div>
              ))}
            </div>
          </div>
          <div className={styles.showcaseCopy}>
            <h1>Your cinema identity</h1>
            <p>LOG <span>·</span> SHARE <span>·</span> EXPLORE</p>
          </div>
          <p className={styles.artworkCredit}>Movie and TV artwork from TMDB and TVmaze.</p>
        </section>

        <section className={styles.authFormPanel}>
          <div className={styles.formWordmark}>
            <Image src="/logo-ui.webp" alt="" width={76} height={76} className="h-[4.5rem] w-[4.5rem] object-contain" priority />
            <span>Canisterr</span>
          </div>
          <nav aria-label="Account" className={styles.accountTabs}>
            <Link href="/auth/login" aria-current={mode === "login" ? "page" : undefined} className={`rounded-full px-4 py-2.5 transition ${mode === "login" ? "bg-[#f5f0de] text-[#0b0b0b]" : "text-white/65 hover:text-white"}`}>
              Login
            </Link>
            <Link href="/auth/signup" aria-current={mode === "signup" ? "page" : undefined} className={`rounded-full px-4 py-2.5 transition ${mode === "signup" ? "bg-[#f5f0de] text-[#0b0b0b]" : "text-white/65 hover:text-white"}`}>
              Sign up
            </Link>
          </nav>
          <div className={styles.authForm}>{children}</div>
        </section>
      </div>
    </main>
  );
}
