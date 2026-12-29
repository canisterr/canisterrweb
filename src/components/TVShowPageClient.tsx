"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Bookmark, Check, Plus, Share2 } from "lucide-react";
import RouteQueryObserver from "@/components/RouteQueryObserver";
import PageLayout from "@/components/PageLayout";
import { useCurrentUser } from "@/components/CurrentUserProvider";
import TopActionBanner from "@/components/TopActionBanner";
import dynamic from "next/dynamic";
import MountOnFirstOpen from "@/components/MountOnFirstOpen";
import { TMDB_TV_ID_OFFSET, type ShowDetails } from "@/lib/tvmaze";
import { buildLogUrl } from "@/lib/log-url";
import { setPendingLoadingTitle } from "@/lib/loading-title";
import { addToWatchlist, getLogsForUser, getTvEpisodeLabel, getVisibleLogNotes, setWatchlistCountdown } from "@/lib/logs";
import { signOut as authSignOut } from "@/lib/auth";
import { fetchContentActivity, type ContentActivityLog } from "@/lib/content-activity";
import DivideScoreDisplay from "@/components/DivideScoreDisplay";
import WatchProviders from "@/components/WatchProviders";
import { getLogEngagementBatch, type LogEngagementSnapshot } from "@/lib/log-engagement";
import LogFeedCard from "@/components/LogFeedCard";
import { buildCrewPath } from "@/lib/crew";
import { resolveTvRouteParam } from "@/lib/content-slugs";
import { User, Content, MovieLog, MovieLogWithContent } from "@/types";

const AddToListModal = dynamic(() => import("@/components/AddToListModal"), { ssr: false });
const LogMovieModal = dynamic(() => import("@/components/LogMovieModal"), { ssr: false });

function formatReleaseYear(releaseDate: string | null | undefined): string {
  if (!releaseDate) return "";
  const year = new Date(releaseDate).getFullYear();
  return Number.isNaN(year) ? releaseDate : String(year);
}

function formatRuntime(runtime: number | null | undefined): string {
  if (!runtime) return "";
  const hours = Math.floor(runtime / 60);
  const minutes = runtime % 60;
  if (hours === 0) return `${minutes}m`;
  return `${hours}h ${minutes}m`;
}

function formatReleaseDate(releaseDate: string | null | undefined): string | null {
  if (!releaseDate) return null;
  const date = new Date(`${releaseDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return releaseDate;
  return date.toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

function formatLogDate(dateString: string | null | undefined): string {
  if (!dateString) return "Date unavailable";
  const date = new Date(`${dateString.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? dateString
    : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatLanguage(language: string | null | undefined): string | null {
  if (!language) return null;
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(language) || language;
  } catch {
    return language;
  }
}

type TVDetailTab = "cast" | "crew" | "details" | "reviews";

function getReactionLabelFromLogReaction(reaction: 0 | 1 | 1.5 | 2 | null | undefined): "Unrated" | "Bad" | "Average" | "Good" | "Masterpiece" {
  if (reaction == null) return "Unrated";
  if (reaction === 2) return "Masterpiece";
  if (reaction === 1.5) return "Average";
  if (reaction === 1) return "Good";
  return "Bad";
}

type TVCreditPerson = {
  id: number;
  name: string;
  profile_url: string | null;
  job?: string | null;
  character?: string | null;
  department?: string | null;
};

function getCrewBucketLabel(job: string | null | undefined): string {
  if (!job) return "Crew";
  return job;
}

function getSeasonLabel(log: Pick<MovieLog, "content_type" | "season" | "episode" | "episode_title">): string {
  return getTvEpisodeLabel(log);
}

type ResolvedShow = NonNullable<Awaited<ReturnType<typeof resolveTvRouteParam>>>;

function TVShowPageBody({ initialResolved, queryParams }: { initialResolved?: ResolvedShow | null; queryParams: URLSearchParams }) {
  const { user, loading: authLoading } = useCurrentUser();
  const router = useRouter();
  const params = useParams();
  const pathname = usePathname();
  const searchParams = queryParams;
  const showRouteParam = Array.isArray(params.id) ? params.id[0] : String(params.id || "");
  const searchParamsString = searchParams.toString();
  const currentUrl = searchParamsString ? `${pathname}?${searchParamsString}` : pathname;

  const [show, setShow] = useState<ShowDetails | null>(initialResolved?.show || null);
  const [loading, setLoading] = useState(!initialResolved);
  const [reviews, setReviews] = useState<MovieLogWithContent[]>([]);
  const [reviewsEngagement, setReviewsEngagement] = useState<Record<string, LogEngagementSnapshot>>({});
  const [showAddToListModal, setShowAddToListModal] = useState(false);
  const [showLogMovieModal, setShowLogMovieModal] = useState(false);
  const [watchlistState, setWatchlistState] = useState<"idle" | "saving" | "saved">("idle");
  const [watchlistLogId, setWatchlistLogId] = useState<string | null>(null);
  const [countdownState, setCountdownState] = useState<"idle" | "saving" | "shown">("idle");
  const [reactionBreakdown, setReactionBreakdown] = useState({ bad: 0, average: 0, good: 0, masterpiece: 0, total: 0 });
  const [userLogHistory, setUserLogHistory] = useState<MovieLog[]>([]);
  const [friendLogs, setFriendLogs] = useState<MovieLogWithContent[]>([]);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [activeDetailTab, setActiveDetailTab] = useState<TVDetailTab>("cast");
  const [showOverviewExpanded, setShowOverviewExpanded] = useState(false);
  const [showUserHistory, setShowUserHistory] = useState(true);
  const [showStats, setShowStats] = useState({ totalLogs: 0, totalWatched: 0 });
  const [resolvedShowPath, setResolvedShowPath] = useState<string | null>(initialResolved?.canonicalPath || null);

  useEffect(() => {
    if (!show?.id || !user?.id) return;
    let cancelled = false;
    void getLogsForUser(user.id).then((logs) => {
      if (cancelled) return;
      const existing = logs.find((log) => log.content_type === "tv" && log.content_id === show.id && log.watch_later);
      setWatchlistLogId(existing?.id || null);
      setCountdownState(existing?.countdown_date ? "shown" : "idle");
      setWatchlistState(existing ? "saved" : "idle");
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [show?.id, user?.id]);

  const applyActivityPayload = (
    activity: {
      logs: ContentActivityLog[];
      stats: {
        bad: number;
        average: number;
        good: number;
        masterpiece: number;
        total: number;
        totalLogs: number;
        totalWatched: number;
      };
    },
    currentUserId: string,
    showContent?: ShowDetails | null,
    currentUsername?: string
  ) => {
    setReactionBreakdown({
      bad: activity.stats.bad,
      average: activity.stats.average,
      good: activity.stats.good,
      masterpiece: activity.stats.masterpiece,
      total: activity.stats.total,
    });
    setShowStats({ totalLogs: activity.stats.totalLogs, totalWatched: activity.stats.totalWatched });

    const logsWithContent = activity.logs.map((log) => ({
      ...log,
      notes: getVisibleLogNotes(log),
      content:
        (showContent
          ? ({ ...showContent, created_at: new Date().toISOString() } as Content)
          : ({
              id: log.content_id,
              title: "Unknown Show",
              name: "Unknown Show",
              poster_url: null,
              genres: [],
              actors: [],
              language: null,
              status: null,
              release_date: null,
              overview: null,
              runtime: null,
              rating: null,
              created_at: new Date().toISOString(),
              type: "tv",
            } as Content)),
    })) as MovieLogWithContent[];

    const isOwnLog = (log: MovieLogWithContent) =>
      log.user_id === currentUserId ||
      Boolean(currentUsername && log.user?.username?.toLowerCase() === currentUsername.toLowerCase());
    const history = logsWithContent
      .filter(isOwnLog)
      .sort((a, b) => {
        const watchedDiff = new Date(b.watched_date).getTime() - new Date(a.watched_date).getTime();
        if (watchedDiff !== 0) return watchedDiff;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
    setUserLogHistory(history.map((log) => ({ ...log, notes: getVisibleLogNotes(log) })));

    const latestLogByUser = new Map<string, MovieLogWithContent>();
    logsWithContent.forEach((log) => {
      if (
        !latestLogByUser.has(log.user_id) ||
        new Date(log.created_at) > new Date(latestLogByUser.get(log.user_id)!.created_at)
      ) {
        latestLogByUser.set(log.user_id, log);
      }
    });

    const dedupedLogs = Array.from(latestLogByUser.values());
    setFriendLogs(dedupedLogs.filter((log) => !isOwnLog(log)));
  };

  const loadShowLogData = async (
    showContentId: number,
    currentUserId: string,
    showContent?: ShowDetails | null,
    currentUsername?: string,
    options: { fresh?: boolean; isCurrent?: () => boolean } = {}
  ) => {
    if (!showContentId || Number.isNaN(showContentId)) {
      setReactionBreakdown({ bad: 0, average: 0, good: 0, masterpiece: 0, total: 0 });
      setShowStats({ totalLogs: 0, totalWatched: 0 });
      setUserLogHistory([]);
      setReviews([]);
      setReviewsEngagement({});
      setFriendLogs([]);
      return;
    }
    const activity = await fetchContentActivity(showContentId, "tv", options).catch(() => ({
      logs: [] as ContentActivityLog[],
      stats: { bad: 0, average: 0, good: 0, masterpiece: 0, total: 0, totalLogs: 0, totalWatched: 0 },
    }));
    if (options.isCurrent?.() === false) return;
    applyActivityPayload(activity, currentUserId, showContent, currentUsername);

    const contentLogs = activity.logs.map((log) => ({
      ...log,
      notes: getVisibleLogNotes(log),
      content: showContent as Content,
    })) as MovieLogWithContent[];

    if (currentUserId !== "__guest__" && !contentLogs.some((log) =>
      log.user_id === currentUserId ||
      Boolean(currentUsername && log.user?.username?.toLowerCase() === currentUsername.toLowerCase())
    )) {
      const matchingShowIds = new Set([
        showContentId,
        showContent?.tmdb_id,
        showContent?.tmdb_id ? TMDB_TV_ID_OFFSET + showContent.tmdb_id : null,
        showContent?.tvmaze_id,
      ].filter((id): id is number => typeof id === "number"));
      const ownLogs = (await getLogsForUser(currentUserId))
        .filter((log) => log.content_type === "tv" && matchingShowIds.has(Number(log.content_id)) && !log.watch_later && Boolean(log.watched_date))
        .sort((a, b) => new Date(b.watched_date).getTime() - new Date(a.watched_date).getTime());
      if (options.isCurrent?.() === false) return;
      setUserLogHistory(ownLogs.map((log) => ({ ...log, notes: getVisibleLogNotes(log) })));
    }

    const reviewLogs = contentLogs.filter((log) => getVisibleLogNotes(log).trim().length > 0);
    setReviews(reviewLogs);

    const engagement = await getLogEngagementBatch(
      reviewLogs.slice(0, 5).map((log) => log.id),
      currentUserId
    );
    if (options.isCurrent?.() !== false) setReviewsEngagement(engagement);
  };

  useEffect(() => {
    if (!bannerMessage) return;

    const timer = window.setTimeout(() => {
      setBannerMessage(null);
    }, 2800);

    return () => window.clearTimeout(timer);
  }, [bannerMessage]);

  useEffect(() => {
    let cancelled = false;

    const loadShowPage = async () => {
      try {
        setLoading(true);
        if (!initialResolved || initialResolved.show.id !== show?.id) {
          setReviews([]);
          setReviewsEngagement({});
          setFriendLogs([]);
          setUserLogHistory([]);
          setReactionBreakdown({ bad: 0, average: 0, good: 0, masterpiece: 0, total: 0 });
          setShowStats({ totalLogs: 0, totalWatched: 0 });
        }
        const initialMatches = initialResolved && (
          showRouteParam === String(initialResolved.show.id) || pathname === initialResolved.canonicalPath
        );
        const resolved = initialMatches ? initialResolved : await resolveTvRouteParam(showRouteParam);

        if (cancelled) return;

        if (!resolved) {
          setShow(null);
          setResolvedShowPath(null);
          setReactionBreakdown({ bad: 0, average: 0, good: 0, masterpiece: 0, total: 0 });
          setUserLogHistory([]);
          setReviews([]);
          setFriendLogs([]);
          setLoading(false);
          return;
        }

        setShow(resolved.show);
        setResolvedShowPath(resolved.canonicalPath);

        if (pathname !== resolved.canonicalPath) {
          const nextUrl = searchParamsString
            ? `${resolved.canonicalPath}?${searchParamsString}`
            : resolved.canonicalPath;
          router.replace(nextUrl);
        }

        if (!cancelled) {
          setLoading(false);
        }
      } catch (error) {
        console.error("Error fetching TV show details:", error);
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadShowPage();

    return () => {
      cancelled = true;
    };
  }, [initialResolved, pathname, router, searchParamsString, showRouteParam]);

  useEffect(() => {
    if (!show || authLoading || pathname !== resolvedShowPath) return;

    setReviews([]);
    setReviewsEngagement({});
    setFriendLogs([]);
    setUserLogHistory([]);
    let cancelled = false;

    const timer = window.setTimeout(() => {
      void loadShowLogData(show.id, user?.id || "__guest__", show, user?.username, { isCurrent: () => !cancelled }).catch((error) => {
        if (!cancelled) {
          console.error("Error fetching TV activity:", error);
        }
      });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [show?.id, user?.id, authLoading, pathname, resolvedShowPath]);

  const handleSignOut = async () => {
    try {
      await authSignOut();
      router.push("/auth/login");
    } catch (error) {
      console.error("Sign out error:", error);
    }
  };

  const requireLoginForAction = () => {
    router.push(`/auth/login?redirect=${encodeURIComponent(currentUrl)}`);
  };

  const handleOpenLogModal = () => {
    if (!user) {
      requireLoginForAction();
      return;
    }

    setShowLogMovieModal(true);
  };

  const handleOpenAddToListModal = () => {
    if (!user) {
      requireLoginForAction();
      return;
    }

    setShowAddToListModal(true);
  };

  const handleTrackShow = async () => {
    if (!user || !show) {
      requireLoginForAction();
      return;
    }
    if (watchlistState !== "idle") return;
    setWatchlistState("saving");
    try {
      const trackedLog = await addToWatchlist(user.id, show.id, "tv", {
        title: show.title || show.name,
        poster_url: show.poster_url || null,
        release_date: show.release_date || show.premiered || null,
      });
      setWatchlistLogId(trackedLog.id);
      setCountdownState(trackedLog.countdown_date ? "shown" : "idle");
      setWatchlistState("saved");
    } catch (error) {
      console.error("Could not add show to watchlist:", error);
      setWatchlistState("idle");
      setBannerMessage("Could not save this show. Try again.");
    }
  };

  const handleToggleCountdown = async () => {
    const releaseDate = show?.release_date || show?.premiered || "";
    if (!watchlistLogId || !releaseDate) return;
    const nextState = countdownState === "shown" ? "idle" : "shown";
    setCountdownState("saving");
    try {
      await setWatchlistCountdown(watchlistLogId, nextState === "shown" ? releaseDate : null);
      setCountdownState(nextState);
    } catch (error) {
      console.error("Could not update countdown:", error);
      setCountdownState(countdownState === "shown" ? "shown" : "idle");
      setBannerMessage("Could not update the countdown. Try again.");
    }
  };

  const handleShareShow = () => {
    if (!user || !show) {
      requireLoginForAction();
      return;
    }

    router.push(`/share?show_id=${show.id}`);
  };

  const castPeople = useMemo(() => show?.cast_details || [], [show]);
  const crewPeople = useMemo(() => show?.crew_details || [], [show]);
  const featuredCrew = useMemo(() => {
    const credits = crewPeople.filter((person) => /creator|director/i.test(person.job || ""));
    return [...new Map(credits.map((person) => [person.name.toLocaleLowerCase(), person])).values()];
  }, [crewPeople]);
  const featuredCrewLabel = featuredCrew.some((person) => /creator/i.test(person.job || "")) ? "Created by" : "Dir.";
  const showTitle = show?.title || show?.name || "Untitled";
  const showBackdrops = show?.backdrop_gallery_urls || [];
  const showBackdropUrl = show?.backdrop_url || showBackdrops[0] || show?.poster_url || null;
  const showReleaseDate = show?.release_date || show?.premiered || null;
  const isUpcomingShow = Boolean(showReleaseDate && showReleaseDate > new Date().toISOString().slice(0, 10));
  const ratingCategories = [
    { label: "Bad", key: "bad", count: reactionBreakdown.bad, color: "#595959", text: "text-[#777]" },
    { label: "Average", key: "average", count: reactionBreakdown.average, color: "#918a7c", text: "text-[#a49d90]" },
    { label: "Good", key: "good", count: reactionBreakdown.good, color: "#f5f0de", text: "text-[#f5f0de]" },
    { label: "Masterpiece", key: "masterpiece", count: reactionBreakdown.masterpiece, color: "#ff7a1a", text: "text-[#ff7a1a]" },
  ];
  const ratedCount = ratingCategories.reduce((total, category) => total + category.count, 0);
  const ratingSegmentCount = 40;
  const ratingSegments = ratingCategories.map((category) => ({
    ...category,
    segments: ratedCount ? Math.floor((category.count / ratedCount) * ratingSegmentCount) : 0,
    percentage: ratedCount ? Math.round((category.count / ratedCount) * 100) : 0,
  }));
  if (ratedCount > 0) {
    const remainingSegments = ratingSegmentCount - ratingSegments.reduce((total, category) => total + category.segments, 0);
    const byRemainder = ratingCategories.map((category, index) => ({
      index,
      remainder: ((category.count / ratedCount) * ratingSegmentCount) % 1,
    })).sort((a, b) => b.remainder - a.remainder);
    for (let index = 0; index < remainingSegments; index += 1) {
      ratingSegments[byRemainder[index % byRemainder.length].index].segments += 1;
    }
  }
  const showFacts = [
    { label: "First aired", value: formatReleaseDate(show?.release_date || show?.premiered) },
    { label: "Episode", value: formatRuntime(show?.runtime) },
    { label: "Language", value: formatLanguage(show?.language) },
    { label: "Status", value: show?.status },
    { label: "Network", value: show?.network?.name },
    { label: "Seasons", value: show?.season_count ? String(show.season_count) : null },
    { label: "Episodes", value: show?.episode_count ? String(show.episode_count) : null },
    { label: "Origin", value: show?.origin_countries?.join(", ") },
  ].filter((item): item is { label: string; value: string } => Boolean(item.value));
  const showSeasonsHref = show
    ? `${resolvedShowPath || `/tv/${show.id}`}/seasons`
    : "/dashboard";

  const renderCastRow = (person: TVCreditPerson) => (
    <Link
      key={person.id}
      href={buildCrewPath({ id: person.id, name: person.name })}
      className="flex min-w-0 items-center gap-3 py-2 text-left transition-opacity hover:opacity-75"
    >
      <div className="h-16 w-12 flex-shrink-0 overflow-hidden bg-white/10">
        {person.profile_url ? (
          <img loading="lazy" src={person.profile_url} alt={person.name} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-base font-black text-white/35">
            {person.name.charAt(0).toUpperCase()}
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-[#f5f0de] sm:text-base">{person.name}</p>
        <p className="mt-1 line-clamp-2 text-xs leading-5 text-white/55 sm:text-sm">
          {person.character || "Character unavailable"}
        </p>
      </div>
    </Link>
  );

  const renderCrewRow = (person: TVCreditPerson) => (
    <Link
      key={`${person.id}-${person.job || person.department || "crew"}`}
      href={buildCrewPath({ id: person.id, name: person.name })}
      className="flex min-w-0 items-center gap-3 py-2 text-left transition-opacity hover:opacity-75"
    >
      <div className="h-16 w-12 flex-shrink-0 overflow-hidden bg-white/10">
        {person.profile_url ? (
          <img loading="lazy" src={person.profile_url} alt={person.name} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-base font-black text-white/35">
            {person.name.charAt(0).toUpperCase()}
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-[#f5f0de] sm:text-base">{person.name}</p>
        <p className="mt-1 line-clamp-2 text-xs leading-5 text-white/55 sm:text-sm">
          {getCrewBucketLabel(person.job || person.department)}
        </p>
      </div>
    </Link>
  );

  if (loading) {
    return null;
  }

  if (!show) {
    return (
      <PageLayout user={user} onSignOut={handleSignOut}>
        <div className="p-8 text-center">
          <p className="text-gray-600 text-lg">TV Show not found</p>
          <Link href="/dashboard" className="mt-4 inline-block text-[#f5f0de]">
            Back to Home
          </Link>
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout user={user} onSignOut={handleSignOut} fullWidth>
      <TopActionBanner message={bannerMessage} />
      <div className="min-h-screen bg-black text-white">
        <section className="bg-[#0b0b0b]">
          <div className="relative mx-auto max-w-6xl px-4 pb-8 pt-7 sm:px-6 sm:pb-10 sm:pt-8 lg:px-8">
            <button
              onClick={() => router.back()}
              aria-label="Back"
              className="absolute left-4 top-0 inline-flex h-9 w-9 items-center justify-center text-white/70 transition-colors hover:text-white sm:left-6"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>

            <p className="text-center text-xs font-medium normal-case tracking-normal text-white/55 sm:text-sm">
              {[
                show.season_count ? `${show.season_count} ${show.season_count === 1 ? "season" : "seasons"}` : null,
                show.language?.toUpperCase(),
                show.network?.name,
              ].filter(Boolean).join("  ·  ") || "CANISTERR SERIES FILE"}
            </p>
            <h1
              className={`mx-auto mt-1 max-w-5xl text-center font-black uppercase text-[#f5f0de] ${showTitle.length > 32 ? "line-clamp-2 text-[clamp(1.25rem,5vw,3rem)] leading-[0.96] tracking-[-0.035em]" : "text-[clamp(2.15rem,8vw,5.5rem)] leading-[0.9] tracking-[-0.055em]"}`}
              style={{ fontFamily: 'var(--font-playfair), "Playfair Display", serif' }}
            >
              {showTitle}
            </h1>

            <div className="relative mx-auto mt-6 h-[clamp(13rem,54vw,30rem)] w-screen max-w-none sm:mt-8 sm:h-[clamp(18rem,42vw,32rem)] max-[768px]:left-1/2 max-[768px]:-translate-x-1/2 min-[769px]:w-full min-[769px]:max-w-3xl">
              {showBackdropUrl ? (
                <div className="absolute inset-x-0 inset-y-[5%] overflow-hidden bg-[#171717] shadow-[0_24px_70px_rgba(0,0,0,0.45)]">
                  <img src={showBackdropUrl} alt={`${show.title || show.name} selected frame`} className="h-full w-full object-cover object-center" loading="eager" />
                </div>
              ) : (
                <div className="absolute inset-x-0 inset-y-[5%] flex items-center justify-center bg-[#171717] text-sm text-white/35">No stills available</div>
              )}
            </div>

            <div className="mx-auto mt-6 max-w-4xl text-center sm:mt-8">
              {showReleaseDate && (
                <span className="inline-flex rounded-full border border-[#ff7a1a] px-5 py-2 text-sm font-bold tracking-wide text-[#ff9b52] sm:px-7 sm:py-2.5 sm:text-lg">
                  {formatReleaseYear(showReleaseDate)}
                </span>
              )}
              {featuredCrew.length > 0 && (
                <p className="mt-5 text-base text-[#f5f0de]/85 sm:text-xl">
                  <span className="text-white/45">{featuredCrewLabel}</span> {featuredCrew.map((person) => person.name).join(", ")}
                </p>
              )}
              {show.overview && (
                <button
                  type="button"
                  onClick={() => setShowOverviewExpanded((expanded) => !expanded)}
                  disabled={show.overview.length <= 180}
                  aria-expanded={showOverviewExpanded}
                  aria-label={showOverviewExpanded ? "Collapse show overview" : "Expand show overview"}
                  className="mx-auto mt-5 block w-full max-w-4xl text-justify text-sm leading-6 text-white/60 transition hover:text-white/80 disabled:cursor-default sm:text-base"
                >
                  <span className={showOverviewExpanded ? "block" : "line-clamp-2"}>{show.overview}</span>
                </button>
              )}
              {show.genres && show.genres.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs font-bold uppercase tracking-[0.18em] text-[#ff9b52] sm:text-sm">
                  {show.genres.slice(0, 4).join("  ·  ")}
                </div>
              )}
            </div>

            <div className="mx-auto mt-7 grid w-full max-w-2xl grid-cols-6 gap-2">
                  <button
                    onClick={handleOpenLogModal}
                    className="col-span-2 inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg bg-[#ff7a1a] px-2 text-sm font-semibold text-black transition-colors hover:bg-[#ff9847]"
                  >
                    Log
                  </button>
                  <button
                    onClick={handleShareShow}
                    className="col-span-2 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#171717] px-2 text-sm font-medium text-[#f5f0de] transition-colors hover:border-white/30 hover:bg-[#222]"
                  >
                    <Share2 className="h-4 w-4" strokeWidth={1.8} />
                    Share
                  </button>
                  <button
                    onClick={handleOpenAddToListModal}
                    className="col-span-2 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#171717] px-2 text-sm font-medium text-[#f5f0de] transition-colors hover:border-white/30 hover:bg-[#222]"
                  >
                    <Plus className="h-4 w-4" strokeWidth={1.8} />
                    Add to List
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTrackShow()}
                    disabled={watchlistState !== "idle"}
                    className="col-span-2 col-start-2 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#171717] px-2 text-sm font-medium text-[#f5f0de] transition-colors hover:border-white/30 hover:bg-[#222] disabled:opacity-50"
                  >
                    {watchlistState === "saved" ? <><Check className="h-4 w-4" strokeWidth={1.8} /> {isUpcomingShow ? "Tracking" : "Saved"}</> : <><Bookmark className="h-4 w-4" strokeWidth={1.8} /> {watchlistState === "saving" ? "Saving" : isUpcomingShow ? "Track" : "Watchlist"}</>}
                  </button>
                  <Link
                    href={showSeasonsHref}
                    className="col-span-2 col-start-4 inline-flex min-h-11 items-center justify-center rounded-lg border border-white/15 bg-[#171717] px-2 text-sm font-medium text-[#f5f0de] transition-colors hover:border-white/30 hover:bg-[#222]"
                  >
                    Seasons
                  </Link>
            </div>
          </div>

          <div className="relative z-10 bg-black">
            <div className="mx-auto max-w-5xl px-4 pb-5 sm:px-6 sm:pb-7 lg:px-8">
              <div className="max-w-4xl">
                {isUpcomingShow && watchlistState === "saved" && watchlistLogId ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border border-white/10 bg-white/[0.03] px-3 py-2.5">
                    <p className="text-xs text-white/65">{countdownState === "shown" ? "Countdown is on your home screen." : "Show a countdown on your home screen?"}</p>
                    <button type="button" onClick={() => void handleToggleCountdown()} disabled={countdownState === "saving"} className="text-xs font-bold text-[#ff9b52] transition hover:text-[#ffc18f] disabled:opacity-50">
                      {countdownState === "saving" ? "Saving…" : countdownState === "shown" ? "Remove countdown" : "Show countdown"}
                    </button>
                  </div>
                ) : null}

                <div className="mt-7 w-full max-w-3xl text-center">
                  <div className="mb-2 flex items-center justify-between gap-3 text-[10px] uppercase tracking-[0.16em] text-white/45 sm:text-[11px]">
                    <span>Rating distribution</span>
                    <span>{ratedCount} rating{ratedCount === 1 ? "" : "s"}</span>
                  </div>
                  <div className="grid gap-1.5 sm:gap-2" style={{ gridTemplateColumns: `repeat(${ratingSegmentCount}, minmax(0, 1fr))` }} role="img" aria-label={`Rating distribution across ${ratedCount} ratings`}>
                    {ratedCount > 0
                      ? ratingSegments.flatMap((category) => Array.from({ length: category.segments }, (_, index) => <span key={`${category.key}-${index}`} className="h-8 rounded-[2px] sm:h-10" style={{ backgroundColor: category.color }} />))
                      : Array.from({ length: ratingSegmentCount }, (_, index) => <span key={index} className="h-8 rounded-[2px] bg-white/10 sm:h-10" />)}
                  </div>
                  <div className="mt-5 grid grid-cols-4 gap-2 text-center sm:mt-6 sm:gap-4">
                    {ratingSegments.map((category) => (
                      <button key={category.key} type="button" onClick={() => setBannerMessage(`${category.count} ${category.label.toLowerCase()} rating${category.count === 1 ? "" : "s"}`)} className="min-w-0 text-center focus-visible:outline-2 focus-visible:outline-[#ff7a1a]">
                        <span className={`block text-base font-black tabular-nums sm:text-2xl ${category.text}`}>{category.percentage}%</span>
                        <span className="mt-1 block truncate text-[10px] text-white/55 sm:mt-2 sm:text-xs">{category.label}</span>
                      </button>
                    ))}
                  </div>
                  <DivideScoreDisplay counts={reactionBreakdown} />
                  {userLogHistory.length > 0 && (
                    <div className="mt-5 border-t border-white/10 pt-4">
                      <button
                        className="flex w-full items-center justify-between text-left text-xs font-bold text-white/65 transition hover:text-[#f5f0de]"
                        onClick={() => setShowUserHistory((open) => !open)}
                        aria-expanded={showUserHistory}
                      >
                        <span>Watched by <span className="ml-1 text-white/35">{userLogHistory.length}</span></span>
                        <span className="text-[#ff9b52]">{showUserHistory ? "Hide" : "See all logs"} {showUserHistory ? "−" : "+"}</span>
                      </button>
                      {showUserHistory && (
                        <div className="mt-3 space-y-2 border-t border-white/[0.08] pt-3">
                          {userLogHistory.map((log, index) => {
                            const label = getReactionLabelFromLogReaction(log.reaction);
                            return (
                              <Link key={log.id} href={`/logs/${log.id}`} className={`grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-lg border px-3 py-3 text-left transition hover:border-[#ff7a1a]/45 sm:gap-4 ${index === 0 ? "border-[#ff7a1a] bg-[#ff7a1a]" : "border-white/[0.07] bg-white/[0.02]"}`}>
                                <span className={`justify-self-start text-left text-[10px] font-bold uppercase tracking-wide ${index === 0 ? "text-black/60" : "text-white/35"}`}>{index === 0 ? "Your log" : `#${userLogHistory.length - index}`}</span>
                                <span className={`justify-self-center rounded-full border px-3 py-1 text-[11px] font-black ${index === 0 ? "border-black/40 text-black" : "border-white/10 text-white/65"}`}>{label}</span>
                                <div className="min-w-0 text-right">
                                  <p className={`text-xs font-semibold sm:text-sm ${index === 0 ? "text-black" : "text-[#f5f0de]"}`}>{formatLogDate(log.watched_date)}</p>
                                  {log.notes?.trim() && <p className={`mt-1 line-clamp-2 text-xs leading-5 ${index === 0 ? "text-black/70" : "text-white/55"}`}>{log.notes}</p>}
                                </div>
                              </Link>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="mt-6 grid grid-cols-3 gap-2 text-center">
                    <div className="flex min-w-0 flex-col items-center rounded-xl border border-[#ff7a1a] bg-[#ff7a1a] px-2 py-3 text-center">
                      <span className="text-xs text-black/65">Reviews</span>
                      <span className="mt-1 text-lg font-black text-black">{reviews.length}</span>
                    </div>
                    <div className="flex min-w-0 flex-col items-center rounded-xl border border-[#ff7a1a] bg-[#ff7a1a] px-2 py-3 text-center">
                      <span className="text-xs text-black/65">Logs</span>
                      <span className="mt-1 text-lg font-black text-black">{showStats.totalLogs}</span>
                    </div>
                    <div className="flex min-w-0 flex-col items-center rounded-xl border border-[#ff7a1a] bg-[#ff7a1a] px-2 py-3 text-center">
                      <span className="text-xs text-black/65">Viewers</span>
                      <span className="mt-1 text-lg font-black text-black">{showStats.totalWatched}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div className="bg-black">
          <div className="mx-auto max-w-7xl space-y-6 px-4 py-5 sm:px-6 lg:px-8">
            {friendLogs.length > 0 && (
              <section>
                <div className="flex items-baseline justify-between gap-4">
                  <h2 className="text-base font-semibold text-[#f5f0de]">Seen by your circle</h2>
                  <span className="text-xs text-white/40">{friendLogs.length} watched</span>
                </div>
                <div className="mt-3 grid gap-x-8 sm:grid-cols-2">
                  {friendLogs.slice(0, 10).map((log) => (
                    <button
                      key={log.id}
                      type="button"
                      className="group flex min-w-0 items-center gap-3 py-3 text-left transition hover:bg-white/[0.025]"
                      onClick={() => {
                        setPendingLoadingTitle(show?.title || show?.name || log.content?.title);
                        router.push(buildLogUrl(log));
                      }}
                      title={`View ${log.user.name}'s log`}
                    >
                      <span className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#f5f0de] text-sm font-black text-[#0a0a0a]">
                        {log.user.avatar_url ? <img loading="lazy" src={log.user.avatar_url} alt="" className="h-full w-full object-cover" /> : log.user.name.charAt(0).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-[#f5f0de] group-hover:text-[#ffb36b]">{log.user.name}</span>
                        <span className="block truncate text-xs text-white/40">{getSeasonLabel(log) || `@${log.user.username}`}</span>
                      </span>
                      <span className="shrink-0 text-xs font-medium text-[#ffb36b]">{getReactionLabelFromLogReaction(log.reaction)}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <WatchProviders regions={show.watch_providers} />

            <div className="mt-4">
              <div className="flex flex-wrap items-center justify-center gap-4 text-sm font-black uppercase tracking-[0.16em] text-white/55 sm:text-base sm:tracking-[0.2em]">
                {(["cast", "crew", "details", "reviews"] as TVDetailTab[]).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveDetailTab(tab)}
                    className={`border-b-2 px-2 py-2 capitalize transition-colors ${
                      activeDetailTab === tab
                        ? "border-[#ff8a1e] text-[#ffb36b]"
                        : "border-transparent text-white/45 hover:border-white/20 hover:text-white/70"
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>

              <div className="mt-6">
                {activeDetailTab === "cast" && (
                  <section className="space-y-5">
                    <h2 className="text-2xl font-bold">Cast</h2>
                    {castPeople.length > 0 ? (
                      <div className="grid gap-x-8 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
                        {castPeople.map(renderCastRow)}
                      </div>
                    ) : (
                      <p className="text-sm text-white/60">No cast data available.</p>
                    )}
                  </section>
                )}

                {activeDetailTab === "crew" && (
                  <section className="space-y-5">
                    <h2 className="text-2xl font-bold">Crew</h2>
                    {crewPeople.length > 0 ? (
                      <div className="grid gap-x-8 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
                        {crewPeople.map(renderCrewRow)}
                      </div>
                    ) : (
                      <p className="text-sm text-white/60">No crew credits available.</p>
                    )}
                  </section>
                )}

                {activeDetailTab === "details" && (
                  <section className="space-y-8">
                    <h2 className="text-2xl font-bold text-[#f5f0de]">Show details</h2>
                    <div className="grid gap-x-12 gap-y-8 lg:grid-cols-2">
                      <dl className="grid grid-cols-2 gap-x-6 gap-y-5">
                        {showFacts.map((fact) => (
                          <div key={fact.label}>
                            <dt className="text-xs text-white/45">{fact.label}</dt>
                            <dd className="mt-1 text-sm font-semibold text-[#f5f0de]">{fact.value}</dd>
                          </div>
                        ))}
                      </dl>
                      <div>
                        {(show.genres?.length || 0) > 0 && (
                          <div>
                            <h3 className="text-xs uppercase tracking-[0.2em] text-white/45">Genres</h3>
                            <p className="mt-2 text-sm leading-6 text-[#f5f0de]">{(show.genres || []).join(" · ")}</p>
                          </div>
                        )}
                        <Link href={showSeasonsHref} className="mt-5 inline-block text-sm font-semibold text-[#ffb36b] hover:text-[#ffcf9b]">
                          Explore seasons →
                        </Link>
                      </div>
                    </div>
                    {show.backdrop_gallery_urls && show.backdrop_gallery_urls.length > 0 && (
                      <div>
                        <h3 className="mb-3 text-xs uppercase tracking-[0.2em] text-white/45">Stills</h3>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                          {show.backdrop_gallery_urls.slice(0, 6).map((url) => (
                            <img loading="lazy" key={url} src={url} alt={`${show.title || show.name} still`} className="aspect-video w-full object-cover" />
                          ))}
                        </div>
                      </div>
                    )}
                  </section>
                )}

                {activeDetailTab === "reviews" && (
                  <section className="space-y-5">
                    <h2 className="text-2xl font-bold">Reviews</h2>
                    {reviews.length > 0 ? (
                      <div className="grid gap-4">
                        {reviews.slice(0, 5).map((review) => (
                          <LogFeedCard
                            key={review.id}
                            log={review}
                            currentUser={user}
                            engagement={reviewsEngagement[review.id]}
                            onEngagementChange={(logId, patch) =>
                              setReviewsEngagement((current) => ({
                                ...current,
                                [logId]: { ...current[logId], ...patch } as LogEngagementSnapshot,
                              }))
                            }
                            onDeleted={(logId) => setReviews((current) => current.filter((log) => log.id !== logId))}
                            onUpdated={(updated) =>
                              setReviews((current) => current.map((log) => (log.id === updated.id ? updated : log)))
                            }
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-white/10 bg-white/5 p-8 text-center text-white/60">
                        No reviews yet. Be the first to review.
                      </div>
                    )}
                  </section>
                )}

              </div>
            </div>
          </div>
        </div>
      </div>

      <MountOnFirstOpen open={showAddToListModal}>
      <AddToListModal
        isOpen={showAddToListModal}
        onClose={() => setShowAddToListModal(false)}
        content={show as Content}
        user={user}
      />
      </MountOnFirstOpen>

      <MountOnFirstOpen open={showLogMovieModal}>
      <LogMovieModal
        isOpen={showLogMovieModal}
        onClose={() => setShowLogMovieModal(false)}
        content={show as Content}
        user={user}
        onLogCreated={(message) => {
          setBannerMessage(message);
          if (user && show) {
            void loadShowLogData(show.id, user.id, show, user.username, { fresh: true });
          }
        }}
      />
      </MountOnFirstOpen>
    </PageLayout>
  );
}


export default function TVShowPageClient(props: { initialResolved?: ResolvedShow | null }) {
  const [queryParams, setQueryParams] = useState(() => new URLSearchParams());
  return <>
    <Suspense><RouteQueryObserver onChange={setQueryParams} /></Suspense>
    <TVShowPageBody {...props} queryParams={queryParams} />
  </>;
}
