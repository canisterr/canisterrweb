"use client";
import FilmTitle from "@/components/FilmTitle";

import Image from "@/components/AppImage";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Film, Search } from "lucide-react";
import { useMovieSearch } from "@/hooks/useMovieSearch";
import MovieSearchSkeleton from "@/components/MovieSearchSkeleton";
import { getBlurDataUrl, getTmdbPosterUrl } from "@/lib/performance";
import { TMDBMovie } from "@/types";

type ScanMovie = {
  id: number;
  title: string;
  posterUrl: string | null;
  releaseYear: string;
};

function toScanMovie(movie: TMDBMovie): ScanMovie {
  return {
    id: movie.id,
    title: movie.title || "Untitled",
    posterUrl: movie.poster_path ? getTmdbPosterUrl(movie.poster_path, "w500") : null,
    releaseYear: movie.release_date ? movie.release_date.slice(0, 4) : "",
  };
}

function ScanPageInner() {
  const router = useRouter();
  const [query, setQuery] = useState("");

  // useMovieSearch handles debounce (300ms), localStorage cache, and stale results
  const { results: rawResults, loading } = useMovieSearch(query);
  const results = rawResults.slice(0, 8).map(toScanMovie);

  const handleSelectMovie = (movie: ScanMovie) => {
    router.push(`/movie/${movie.id}?log=1&from=scan`);
  };

  const hasQuery = query.trim().length >= 2;

  return (
    <div className="min-h-dvh bg-[#050505] px-4 py-5 text-[#f5f0de] sm:px-6 lg:px-8">
      <div className="mx-auto min-h-[calc(100dvh-2.5rem)] w-full max-w-5xl pb-28">
        <div className="border-b border-white/10 pb-4">
          <Link href="/dashboard" className="inline-flex items-center text-2xl font-black tracking-tight text-[#f5f0de]">
            Canisterr
          </Link>
        </div>

        <div className="pt-8 sm:pt-10">
          <h1 className="max-w-3xl text-4xl font-black leading-tight sm:text-6xl">Search a movie.</h1>
          <p className="mt-3 max-w-2xl text-sm leading-7 text-white/55 sm:text-base">
            Pick a title and we&apos;ll take you straight to the log page.
          </p>
        </div>

        <div className="mt-8 max-w-3xl">
          <div className="flex items-center gap-3 border-b border-white/10 pb-3">
            <Search className="h-5 w-5 text-[#ffb36b]" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search for a movie"
              autoFocus
              className="w-full bg-transparent text-xl font-semibold text-[#f5f0de] outline-none placeholder:text-white/20 sm:text-2xl"
            />
          </div>
        </div>

        <div className="mt-8 border-t border-white/10">
          {loading && results.length === 0 ? (
            // First load — show skeleton
            <MovieSearchSkeleton count={5} />
          ) : loading && results.length > 0 ? (
            // Subsequent load — show stale results with a subtle shimmer overlay
            <div className="relative">
              <div className="pointer-events-none absolute inset-0 z-10 animate-pulse rounded-xl bg-white/[0.02]" />
              <div className="max-h-[34rem] overflow-y-auto opacity-60">
                {results.map((movie) => (
                  <MovieRow key={movie.id} movie={movie} onSelect={handleSelectMovie} />
                ))}
              </div>
            </div>
          ) : results.length > 0 ? (
            <div className="max-h-[34rem] overflow-y-auto">
              {results.map((movie) => (
                <MovieRow key={movie.id} movie={movie} onSelect={handleSelectMovie} />
              ))}
            </div>
          ) : hasQuery ? (
            <div className="flex min-h-[14rem] flex-col items-start justify-center py-8">
              <Film className="h-10 w-10 text-white/20" />
              <p className="mt-4 text-base font-semibold text-[#f5f0de]">No results found</p>
              <p className="mt-1 text-sm text-white/40">Try a different title or year</p>
            </div>
          ) : (
            <div className="flex min-h-[18rem] flex-col items-start justify-center py-8 text-left">
              <Film className="h-10 w-10 text-white/20" />
              <p className="mt-4 text-base font-semibold text-[#f5f0de]">Search a movie to begin</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MovieRow({ movie, onSelect }: { movie: ScanMovie; onSelect: (m: ScanMovie) => void }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(movie)}
      className="flex w-full items-center gap-4 border-b border-white/10 py-4 text-left transition hover:bg-white/[0.02]"
    >
      {movie.posterUrl ? (
        <Image
          src={movie.posterUrl}
          alt={movie.title}
          width={72}
          height={108}
          className="h-20 w-14 shrink-0 rounded-xl object-cover"
          placeholder="blur"
          blurDataURL={getBlurDataUrl()}
        />
      ) : (
        <div className="flex h-20 w-14 shrink-0 items-center justify-center rounded-xl border border-white/10 text-[11px] uppercase tracking-[0.18em] text-white/35">
          No image
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-semibold text-[#f5f0de]"><FilmTitle title={movie.title} contentId={movie.id} mediaType={"movie"} /></p>
        <p className="mt-1 text-xs uppercase tracking-[0.18em] text-white/40">{movie.releaseYear || "Movie"}</p>
      </div>
      <ArrowRight className="h-4 w-4 shrink-0 text-[#ffb36b]" />
    </button>
  );
}

const ScanPage = dynamic(() => Promise.resolve(ScanPageInner), {
  ssr: false,
  loading: () => (
    <div className="min-h-dvh bg-[#050505] px-4 py-5 text-[#f5f0de] sm:px-6 lg:px-8">
      <div className="mx-auto min-h-[calc(100dvh-2.5rem)] w-full max-w-5xl pb-28">
        <div className="border-b border-white/10 pb-4">
          <div className="inline-flex items-center text-2xl font-black tracking-tight text-[#f5f0de]">Canisterr</div>
        </div>
      </div>
    </div>
  ),
});

export default ScanPage;
