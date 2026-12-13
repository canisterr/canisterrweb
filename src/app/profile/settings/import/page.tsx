"use client";
import FilmTitle from "@/components/FilmTitle";

import { useRef, useState, type ChangeEvent } from "react";
import { RotateCcw, Trash2, Upload, X } from "lucide-react";
import SettingsPageFrame from "@/components/SettingsPageFrame";
import LetterboxdMark from "@/components/LetterboxdMark";
import { useSettingsUser } from "../settings-shared";
import { SettingLine, SettingsGroup, SettingsMessage } from "../settings-ui";
import { createClient } from "@/lib/supabase/client";
import { createImportedMovieLogs } from "@/lib/logs";
import { scheduleHonoursRecalculation } from "@/lib/honours-client";
import { searchMoviesForImportBatch } from "@/lib/tmdb";
import { getTmdbPosterUrl } from "@/lib/performance";
import { getAuthorizedListData } from "@/lib/authorized-list-data";
import type { MovieLog, TMDBMovie } from "@/types";

function parseCsvLine(line: string): string[] {
  const values: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      values.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }

  values.push(current.trim());
  return values;
}

function parseRatingsCsv(csvText: string) {
  const lines = csvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length < 2) return [];

  const headers = parseCsvLine(lines[0]).map((header) => header.replace(/^\ufeff/, "").toLowerCase());
  const watchedDateIdx = headers.findIndex((h) => h === "watched date");
  const dateIdx = watchedDateIdx >= 0 ? watchedDateIdx : headers.findIndex((h) => h === "date");
  const nameIdx = headers.findIndex((h) => h === "name" || h.includes("title"));
  const yearIdx = headers.findIndex((h) => h === "year");
  const ratingIdx = headers.findIndex((h) => h === "rating");
  const rewatchIdx = headers.findIndex((h) => h === "rewatch");
  const isDiary = watchedDateIdx >= 0 || rewatchIdx >= 0;

  if (nameIdx === -1) throw new Error("CSV must include a Name column.");

  return lines.slice(1).map((line) => {
    const cols = parseCsvLine(line);
    return {
      date: dateIdx >= 0 ? cols[dateIdx] : "",
      name: cols[nameIdx] || "",
      year: yearIdx >= 0 ? cols[yearIdx] : "",
      rating: ratingIdx >= 0 ? cols[ratingIdx] || "" : "",
      isDiary,
    };
  });
}

function parseRatingValue(ratingText: string): number | null {
  if (!ratingText) return null;
  const cleaned = ratingText.replace(",", ".").replace(/[^\d.]/g, "").trim();
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  if (Number.isNaN(parsed) || parsed < 0 || parsed > 5) return null;
  return parsed;
}

function isValidDateString(dateText: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(dateText) && !Number.isNaN(new Date(dateText).getTime());
}

type RatingBounds = {
  badMax: number;
  averageMax: number;
  goodMax: number;
  masterpieceMin: number;
};

const DEFAULT_RATING_BOUNDS: RatingBounds = {
  badMax: 2.5,
  averageMax: 3.4,
  goodMax: 4.4,
  masterpieceMin: 4.5,
};

function getReactionFromRating(rating: number, bounds: RatingBounds): 0 | 1 | 1.5 | 2 {
  if (rating <= bounds.badMax) return 0;
  if (rating <= bounds.averageMax) return 1.5;
  if (rating >= bounds.masterpieceMin) return 2;
  return 1;
}

function parseRatingBounds(
  badMaxText: string,
  averageMaxText: string,
  goodMaxText: string,
  masterpieceMinText: string
): RatingBounds {
  const badMax = Number.parseFloat(badMaxText);
  const averageMax = Number.parseFloat(averageMaxText);
  const goodMax = Number.parseFloat(goodMaxText);
  const masterpieceMin = Number.parseFloat(masterpieceMinText);

  const safeBadMax = Number.isFinite(badMax) ? Math.min(Math.max(badMax, 0), 5) : DEFAULT_RATING_BOUNDS.badMax;
  const safeAverageMax = Number.isFinite(averageMax)
    ? Math.min(Math.max(averageMax, 0), 5)
    : DEFAULT_RATING_BOUNDS.averageMax;
  const safeGoodMax = Number.isFinite(goodMax)
    ? Math.min(Math.max(goodMax, 0), 5)
    : DEFAULT_RATING_BOUNDS.goodMax;
  const safeMasterpieceMin = Number.isFinite(masterpieceMin)
    ? Math.min(Math.max(masterpieceMin, 0), 5)
    : DEFAULT_RATING_BOUNDS.masterpieceMin;

  if (!(safeBadMax < safeAverageMax && safeAverageMax < safeGoodMax && safeGoodMax < safeMasterpieceMin)) {
    return DEFAULT_RATING_BOUNDS;
  }

  return {
    badMax: safeBadMax,
    averageMax: safeAverageMax,
    goodMax: safeGoodMax,
    masterpieceMin: safeMasterpieceMin,
  };
}

function normalizeTitle(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function getImportErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object") {
    const value = error as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown };
    const parts = [value.message, value.details, value.hint]
      .filter((part): part is string => typeof part === "string" && Boolean(part.trim()));
    if (parts.length) return parts.join(" ");
    if (typeof value.code === "string" && value.code) return `${fallback} (error ${value.code})`;
  }
  return fallback;
}

function downloadJsonFile(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

type PendingImportMatch = {
  id: string;
  title: string;
  year: string;
  watchedDate: string;
  reaction: MovieLog["reaction"] | null;
  options: TMDBMovie[];
  selectedId: number | null;
  searchText: string;
  ambiguous: boolean;
};

type ImportPreviewLog = {
  contentId: number;
  title: string;
  posterUrl: string | null;
  watchedDate: string;
};

type ImportSummary = {
  filename: string;
  matchedLogs: ImportPreviewLog[];
  importedCount: number;
  duplicateCount: number;
  skippedCount: number;
};

export default function SettingsImportPage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { user, loading, handleSignOut } = useSettingsUser();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pendingMatches, setPendingMatches] = useState<PendingImportMatch[]>([]);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [badMaxInput, setBadMaxInput] = useState(String(DEFAULT_RATING_BOUNDS.badMax));
  const [averageMaxInput, setAverageMaxInput] = useState(String(DEFAULT_RATING_BOUNDS.averageMax));
  const [goodMaxInput, setGoodMaxInput] = useState(String(DEFAULT_RATING_BOUNDS.goodMax));
  const [masterpieceMinInput, setMasterpieceMinInput] = useState(String(DEFAULT_RATING_BOUNDS.masterpieceMin));
  const previewBounds = parseRatingBounds(badMaxInput, averageMaxInput, goodMaxInput, masterpieceMinInput);

  const handleImport = async (file: File) => {
    if (!user) return;

    setBusy(true);
    setMessage(null);
    setError("");

    try {
      const ratingBounds = parseRatingBounds(
        badMaxInput,
        averageMaxInput,
        goodMaxInput,
        masterpieceMinInput
      );
      const rows = parseRatingsCsv(await file.text());
      let imported = 0;
      let skipped = 0;
      const reviewRows: PendingImportMatch[] = [];
      const matchedLogs: ImportPreviewLog[] = [];
      const resolvedEntries: Array<{
        contentId: number;
        watchedDate: string;
        reaction: MovieLog["reaction"];
        contentSummary: { title: string; poster_url: string | null };
      }> = [];
      const matchCache = new Map<string, TMDBMovie | null>();
      const candidateCache = new Map<string, TMDBMovie[]>();

      const searches = Array.from(new Map(rows.flatMap((row) => {
        const title = row.name?.trim();
        const rating = parseRatingValue(row.rating);
        if (!title || (rating === null && !row.isDiary)) return [];
        const rawYear = row.year?.trim() || "";
        const year = /^\d{4}$/.test(rawYear) ? Number(rawYear) : undefined;
        const query = title.replace(/\(\d{4}\)\s*$/, "").trim();
        return [[`${normalizeTitle(query)}-${year || ""}`, { query, year }] as const];
      })).values());
      const searchResults = await searchMoviesForImportBatch(searches);
      const searchResultsByKey = new Map(searches.map((search, index) => [
        `${normalizeTitle(search.query)}-${search.year || ""}`,
        searchResults[index],
      ]));
      const fallbackSearches = Array.from(new Map(searches.filter((search) => {
        if (!search.year) return false;
        const targetTitle = normalizeTitle(search.query);
        return !(searchResultsByKey.get(`${normalizeTitle(search.query)}-${search.year}`) || []).some((movie) =>
          normalizeTitle(movie.title || "") === targetTitle &&
          (movie.release_date?.slice(0, 4) === String(search.year) || !movie.release_date?.slice(0, 4))
        );
      }).map((search) => [normalizeTitle(search.query), { query: search.query }] as const)).values());
      const fallbackResults = await searchMoviesForImportBatch(fallbackSearches);
      const fallbackResultsByKey = new Map(fallbackSearches.map((search, index) => [normalizeTitle(search.query), fallbackResults[index]]));

      for (const [rowIndex, row] of rows.entries()) {
        const title = row.name?.trim();
        const ratingValue = parseRatingValue(row.rating);
        if (!title || (ratingValue === null && !row.isDiary)) {
          skipped += 1;
          continue;
        }

        const targetTitle = normalizeTitle(title.replace(/\(\d{4}\)\s*$/, "").trim());
        const rawYear = row.year?.trim() || "";
        const targetYear = /^\d{4}$/.test(rawYear) ? rawYear : "";
        const matchKey = `${targetTitle}-${targetYear}`;
        let match = matchCache.get(matchKey);
        let candidateResults: TMDBMovie[] = candidateCache.get(matchKey) || [];

        if (!matchCache.has(matchKey)) {
          const results = searchResultsByKey.get(`${normalizeTitle(title.replace(/\(\d{4}\)\s*$/, "").trim())}-${targetYear}`) || [];
          candidateResults = results;
          const exactYearMatch = results
            .map((movie) => {
              const movieTitle = normalizeTitle(movie.title || "");
              const movieYear = movie.release_date?.split("-")[0] || "";
              let score = 0;
              if (movieTitle === targetTitle) score += 100;
              else if (movieTitle.includes(targetTitle) || targetTitle.includes(movieTitle)) score += 50;
              if (targetYear) score = movieYear === targetYear ? score + 1000 : -1;
              return { movie, score };
            })
            .filter((entry) => entry.score >= 0)
            .sort((a, b) => b.score - a.score);
          const exactTitleMatches = exactYearMatch.filter((entry) => normalizeTitle(entry.movie.title || "") === targetTitle);
          const shouldReviewCollision = exactTitleMatches.length > 1;
          match = shouldReviewCollision ? null : exactYearMatch[0]?.movie || (!targetYear ? results[0] : null) || null;
          if (!match && targetYear && !shouldReviewCollision) {
            const fallback = fallbackResultsByKey.get(normalizeTitle(title.replace(/\(\d{4}\)\s*$/, "").trim())) || [];
            candidateResults = Array.from(new Map([...results, ...fallback].map((movie) => [movie.id, movie])).values());
            match = fallback.find((movie) => {
              const sameTitle = normalizeTitle(movie.title || "") === targetTitle;
              const movieYear = movie.release_date?.split("-")[0] || "";
              return sameTitle && (!movieYear || movieYear === targetYear);
            }) || null;
          }

          matchCache.set(matchKey, match);
          candidateCache.set(matchKey, candidateResults);
        }
        if (!match) {
          skipped += 1;
          const watchedDate = isValidDateString(row.date) ? row.date : new Date().toISOString().split("T")[0];
          reviewRows.push({
            id: `${rowIndex}-${matchKey}`,
            title,
            year: targetYear,
            watchedDate,
            reaction: ratingValue === null ? null : getReactionFromRating(ratingValue, ratingBounds),
            options: candidateResults.slice(0, 8),
            selectedId: null,
            searchText: title,
            ambiguous: candidateResults.length > 1,
          });
          continue;
        }

        const watchedDate = isValidDateString(row.date) ? row.date : new Date().toISOString().split("T")[0];
        resolvedEntries.push({
          contentId: match.id,
          watchedDate,
          reaction: ratingValue === null ? null : getReactionFromRating(ratingValue, ratingBounds),
          contentSummary: {
            title: match.title,
            poster_url: getTmdbPosterUrl(match.poster_path),
          },
        });
        matchedLogs.push({
          contentId: match.id,
          title: match.title,
          posterUrl: getTmdbPosterUrl(match.poster_path),
          watchedDate,
        });
        imported += 1;
      }

      const createdCount = await createImportedMovieLogs(user.id, resolvedEntries);
      setPendingMatches(reviewRows);
      setImportSummary({
        filename: file.name,
        matchedLogs,
        importedCount: createdCount,
        duplicateCount: imported - createdCount,
        skippedCount: skipped - reviewRows.length,
      });
      setImportModalOpen(true);
      const unreviewableSkipped = skipped - reviewRows.length;
      const duplicateCount = imported - createdCount;
      const parts = [`Found ${matchedLogs.length} matched watch${matchedLogs.length === 1 ? "" : "es"}.`];
      if (reviewRows.length) parts.push(`${reviewRows.length} watch${reviewRows.length === 1 ? " needs" : "es need"} a poster match in the review.`);
      if (duplicateCount) parts.push(`${duplicateCount} matched watch${duplicateCount === 1 ? " was" : "es were"} already imported.`);
      if (unreviewableSkipped) parts.push(`Skipped ${unreviewableSkipped} row${unreviewableSkipped === 1 ? "" : "s"} without a usable title or rating.`);
      setMessage(parts.join(" "));
    } catch (err) {
      setError(getImportErrorMessage(err, "Could not import this CSV. Check that it is a Letterboxd diary.csv or ratings.csv file and try again."));
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const importReviewedMatches = async () => {
    if (!user) return;
    const selectedRows = pendingMatches.filter((row) => row.selectedId !== null);
    if (!selectedRows.length) return;
    setBusy(true);
    setError("");
    try {
      const entries = selectedRows.flatMap((row) => {
        const movie = row.options.find((option) => option.id === row.selectedId);
        if (!movie) return [];
        return [{
          contentId: movie.id,
          watchedDate: row.watchedDate,
          reaction: row.reaction,
          contentSummary: { title: movie.title, poster_url: getTmdbPosterUrl(movie.poster_path) },
        }];
      });
      const createdCount = await createImportedMovieLogs(user.id, entries);
      const chosenLogs: ImportPreviewLog[] = selectedRows.flatMap((row) => {
        const movie = row.options.find((option) => option.id === row.selectedId);
        return movie ? [{ contentId: movie.id, title: movie.title, posterUrl: getTmdbPosterUrl(movie.poster_path), watchedDate: row.watchedDate }] : [];
      });
      setImportSummary((current) => current ? {
        ...current,
        matchedLogs: [...current.matchedLogs, ...chosenLogs],
        importedCount: current.importedCount + createdCount,
        duplicateCount: current.duplicateCount + Math.max(0, entries.length - createdCount),
      } : current);
      setPendingMatches((current) => current.filter((row) => row.selectedId === null));
      setMessage(`Imported ${createdCount} reviewed watch${createdCount === 1 ? "" : "es"}.${createdCount < entries.length ? ` ${entries.length - createdCount} were already imported.` : ""}`);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Could not import the reviewed titles.");
    } finally {
      setBusy(false);
    }
  };

  const searchReviewCandidates = async (rowId: string) => {
    const row = pendingMatches.find((item) => item.id === rowId);
    if (!row || !row.searchText.trim()) return;
    setBusy(true);
    setError("");
    try {
      const [results = []] = await searchMoviesForImportBatch([{ query: row.searchText.trim() }]);
      setPendingMatches((current) => current.map((item) => item.id === rowId
        ? { ...item, options: results.slice(0, 8), selectedId: null }
        : item));
      if (!results.length) setError(`No movie results found for “${row.searchText.trim()}”.`);
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : "Could not search for that movie.");
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    if (!user) return;
    setBusy(true);
    setError("");
    setMessage(null);

    try {
      const db = createClient();
      const [profileResult, logsResult, listData, followsResult, notificationsResult, sharesResult] = await Promise.all([
        db.from("users").select("*").eq("id", user.id).maybeSingle(),
        db.from("movie_logs").select("*").eq("user_id", user.id),
        getAuthorizedListData(),
        db.from("follows").select("*").or(`follower_id.eq.${user.id},following_id.eq.${user.id}`),
        db.from("notifications").select("*").eq("user_id", user.id),
        db.from("shares").select("*").or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`),
      ]);
      for (const result of [profileResult, logsResult, followsResult, notificationsResult, sharesResult]) if (result.error) throw result.error;

      const payload = {
        exportedAt: new Date().toISOString(),
        profile: profileResult.data || null,
        settings: profileResult.data?.settings || null,
        logs: logsResult.data || [],
        lists: Object.entries(listData.lists).filter(([, list]) => list.owner_id === user.id).map(([id, list]) => ({ ...list, id })),
        follows: followsResult.data || [],
        notifications: notificationsResult.data || [],
        shares: sharesResult.data || [],
      };

      downloadJsonFile(`cineparte-${user.username}-export.json`, payload);
      setMessage("Your JSON export is ready.");
    } catch (err) {
      setError("We could not export your data right now.");
    } finally {
      setBusy(false);
    }
  };

  const handleClearImports = async () => {
    if (!user) return;
    const confirmed = window.confirm("Remove all logs imported from CSV?");
    if (!confirmed) return;

    setBusy(true);
    setMessage(null);
    setError("");

    try {
      const db = createClient();
      const { data: logs, error: logsError } = await db.from("movie_logs").select("id,notes,imported_from_csv").eq("user_id", user.id);
      if (logsError) throw logsError;
      if (!logs?.length) {
        setMessage("No imported logs found.");
        return;
      }

      const importedIds = logs.filter((log) => log.imported_from_csv || log.notes === "Imported from ratings CSV").map((log) => log.id);
      let removed = 0;
      if (importedIds.length) {
        const { error } = await db.from("movie_logs").delete().eq("user_id", user.id).in("id", importedIds);
        if (error) throw error;
        removed = importedIds.length;
      }
      if (removed > 0) scheduleHonoursRecalculation(user.id);
      setMessage(`Removed ${removed} imported log${removed === 1 ? "" : "s"}.`);
    } catch {
      setError("Could not clear imported ratings.");
    } finally {
      setBusy(false);
    }
  };

  const groupedMatchedLogs = Array.from((importSummary?.matchedLogs || []).reduce((groups, log) => {
    const current = groups.get(log.contentId) || { ...log, dates: [] as string[] };
    current.dates.push(log.watchedDate);
    groups.set(log.contentId, current);
    return groups;
  }, new Map<number, ImportPreviewLog & { dates: string[] }>()).values());

  return (
    <SettingsPageFrame
      user={user}
      loading={loading}
      onSignOut={handleSignOut}
      title="Import"
      description="Move your Letterboxd ratings or download your data."
    >
      <div className="space-y-5">
        <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#111111]">
          <div className="p-4 sm:p-6">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-14 shrink-0 items-center justify-center rounded-full bg-white/[0.04]">
                <LetterboxdMark className="h-5 w-11" />
              </span>
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.22em] text-[#ff9b52]">Bring your diary over</p>
                <h2 className="mt-1 text-lg font-bold leading-tight text-[#f5f0de] sm:text-xl">Import from Letterboxd</h2>
              </div>
            </div>

            <ol className="mt-5 grid gap-4 sm:grid-cols-3 sm:gap-5">
              <li className="flex gap-3 border-l border-[#ff7a1a]/70 pl-3">
                <span className="text-xs font-black tabular-nums text-[#ff9b52]">01</span>
                <p className="text-xs leading-relaxed text-white/65">Open Letterboxd&apos;s <a href="https://letterboxd.com/user/exportdata/" target="_blank" rel="noreferrer" className="font-semibold text-[#ffb36b] underline decoration-[#ffb36b]/40 underline-offset-2 hover:text-[#ff7a1a]">data export</a>.</p>
              </li>
              <li className="flex gap-3 border-l border-[#ff7a1a]/70 pl-3">
                <span className="text-xs font-black tabular-nums text-[#ff9b52]">02</span>
                <p className="text-xs leading-relaxed text-white/65">Choose <strong className="text-[#f5f0de]">Export Data</strong>, then unzip the download.</p>
              </li>
              <li className="flex gap-3 border-l border-[#ff7a1a]/70 pl-3">
                <span className="text-xs font-black tabular-nums text-[#ff9b52]">03</span>
                <p className="text-xs leading-relaxed text-white/65">Pick <strong className="text-[#f5f0de]">diary.csv</strong> below to keep your watch dates.</p>
              </li>
            </ol>
            <p className="mt-4 border-t border-white/[0.08] pt-3 text-[11px] leading-relaxed text-white/45"><strong className="text-white/65">diary.csv</strong> imports every watch using its watched date, including repeat watches. <strong className="text-white/65">ratings.csv</strong> imports rated movie rows using the date you rated them.</p>
            <p className="mt-2 text-[11px] leading-relaxed text-white/45">Some Netflix titles may not be available in our movie catalogue, so they may not match during import. You can search for a title or choose the correct poster when matches are unclear.</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 px-4 py-4 sm:px-6">
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy} className="inline-flex h-10 items-center gap-2 rounded-full bg-[#ff7a1a] px-5 text-sm font-bold text-[#101010] transition hover:bg-[#ff9142] disabled:opacity-50">
              <Upload className="h-4 w-4" /> Choose CSV
            </button>
            <button type="button" onClick={handleClearImports} disabled={busy} className="inline-flex h-10 items-center gap-2 rounded-full px-4 text-xs font-semibold text-white/50 transition hover:bg-white/[0.05] hover:text-[#f5f0de] disabled:opacity-50">
              <Trash2 className="h-3.5 w-3.5" /> Clear imported logs
            </button>
            {busy && <span className="ml-auto text-xs text-white/45">Working…</span>}
          </div>

          <details className="border-t border-white/10 px-4 py-4 sm:px-6">
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-sm font-semibold text-[#f5f0de] marker:hidden">
              <span>Rating conversion</span>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-white/40"><span>Bad ≤ {previewBounds.badMax.toFixed(1)} · Average ≤ {previewBounds.averageMax.toFixed(1)} · Good ≤ {previewBounds.goodMax.toFixed(1)} · Masterpiece ≥ {previewBounds.masterpieceMin.toFixed(1)}</span><span className="font-bold text-[#ff9b52]">Adjust ↓</span></span>
            </summary>
            <div className="mt-4 flex items-center justify-between gap-3">
              <p className="text-xs text-white/45">Adjust how your Letterboxd stars map to Canisterr verdicts.</p>
              <button type="button" onClick={() => {
                setBadMaxInput(String(DEFAULT_RATING_BOUNDS.badMax));
                setAverageMaxInput(String(DEFAULT_RATING_BOUNDS.averageMax));
                setGoodMaxInput(String(DEFAULT_RATING_BOUNDS.goodMax));
                setMasterpieceMinInput(String(DEFAULT_RATING_BOUNDS.masterpieceMin));
              }} disabled={busy} className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-1 text-xs font-semibold text-[#ffb36b] hover:bg-white/[0.05] disabled:opacity-50">
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-white/50">Bad up to</span>
                  <input
                    type="number"
                    min="0"
                    max="5"
                    step="0.1"
                    value={badMaxInput}
                    onChange={(event) => setBadMaxInput(event.target.value)}
                    disabled={busy}
                    className="w-full rounded-lg border border-white/10 bg-[#191919] px-3 py-2 text-sm text-[#f5f0de] outline-none transition placeholder:text-white/30 focus:border-[#ff7a1a] disabled:opacity-50"
                  />
                </label>

                <label className="space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-white/50">Average up to</span>
                  <input
                    type="number"
                    min="0"
                    max="5"
                    step="0.1"
                    value={averageMaxInput}
                    onChange={(event) => setAverageMaxInput(event.target.value)}
                    disabled={busy}
                    className="w-full rounded-lg border border-white/10 bg-[#191919] px-3 py-2 text-sm text-[#f5f0de] outline-none transition placeholder:text-white/30 focus:border-[#ff7a1a] disabled:opacity-50"
                  />
                </label>

                <label className="space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-white/50">Good up to</span>
                  <input
                    type="number"
                    min="0"
                    max="5"
                    step="0.1"
                    value={goodMaxInput}
                    onChange={(event) => setGoodMaxInput(event.target.value)}
                    disabled={busy}
                    className="w-full rounded-lg border border-white/10 bg-[#191919] px-3 py-2 text-sm text-[#f5f0de] outline-none transition placeholder:text-white/30 focus:border-[#ff7a1a] disabled:opacity-50"
                  />
                </label>

                <label className="space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-white/50">Masterpiece from</span>
                  <input
                    type="number"
                    min="0"
                    max="5"
                    step="0.1"
                    value={masterpieceMinInput}
                    onChange={(event) => setMasterpieceMinInput(event.target.value)}
                    disabled={busy}
                    className="w-full rounded-lg border border-white/10 bg-[#191919] px-3 py-2 text-sm text-[#f5f0de] outline-none transition placeholder:text-white/30 focus:border-[#ff7a1a] disabled:opacity-50"
                  />
                </label>
              </div>

              <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-white/40">
                <span>
                  0.0 - {previewBounds.badMax.toFixed(1)} = Bad
                </span>
                <span>
                  {(previewBounds.badMax + 0.1).toFixed(1)} - {previewBounds.averageMax.toFixed(1)} = Average
                </span>
                <span>
                  {(previewBounds.averageMax + 0.1).toFixed(1)} - {previewBounds.goodMax.toFixed(1)} = Good
                </span>
                <span>
                  {previewBounds.masterpieceMin.toFixed(1)}+ = Masterpiece
                </span>
              </div>
          </details>
        </section>

        {importSummary ? (
          <button type="button" onClick={() => setImportModalOpen(true)} className="text-xs font-semibold text-[#ffb36b] underline underline-offset-4 hover:text-[#ff7a1a]">
            Review last import
          </button>
        ) : null}

        {importModalOpen && importSummary ? (
          <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setImportModalOpen(false); }}>
            <section role="dialog" aria-modal="true" aria-labelledby="letterboxd-review-title" className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-white/10 bg-[#111111] shadow-2xl sm:rounded-2xl">
              <header className="flex items-start justify-between gap-4 border-b border-white/10 px-4 py-4 sm:px-6">
                <div className="min-w-0">
                  <h2 id="letterboxd-review-title" className="text-lg font-bold text-[#f5f0de]">Import review</h2>
                  <p className="mt-1 truncate text-xs text-white/45">{importSummary.filename} · {importSummary.importedCount} imported · {pendingMatches.length} to match</p>
                </div>
                <button type="button" aria-label="Close import review" onClick={() => setImportModalOpen(false)} className="rounded-full p-2 text-white/55 hover:bg-white/10 hover:text-white"><X className="h-5 w-5" /></button>
              </header>

              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
                {pendingMatches.length ? (
                  <section>
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#f5f0de]">Choose a poster</h3>
                      <span className="text-[11px] text-white/40">{pendingMatches.length} left</span>
                    </div>
                    <div className="divide-y divide-white/[0.08]">
                      {pendingMatches.map((row) => (
                        <div key={row.id} className="py-3 first:pt-1">
                          <div className="flex min-w-0 items-baseline justify-between gap-2">
                            <p className="min-w-0 truncate text-sm font-semibold text-[#f5f0de]">{row.title}{row.year ? <span className="ml-1.5 text-xs font-normal text-white/40">({row.year})</span> : null}</p>
                            <span className="shrink-0 text-[10px] text-white/40">{new Date(`${row.watchedDate}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</span>
                          </div>
                          {row.options.length ? <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                            {row.options.map((movie) => {
                              const selected = row.selectedId === movie.id;
                              const posterUrl = getTmdbPosterUrl(movie.poster_path);
                              return <button key={movie.id} type="button" aria-pressed={selected} onClick={() => setPendingMatches((current) => current.map((item) => item.id === row.id ? { ...item, selectedId: selected ? null : movie.id } : item))} className={`flex min-w-0 items-center gap-2 rounded-lg border p-1.5 text-left transition ${selected ? "border-[#ff7a1a] bg-[#ff7a1a]/10" : "border-white/10 hover:border-white/30"}`}>
                                <div className="h-16 w-11 shrink-0 overflow-hidden rounded bg-white/[0.04]">{posterUrl ? <img src={posterUrl} alt={`Poster for ${movie.title}`} loading="lazy" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center px-1 text-center text-[9px] text-white/35">No poster</div>}</div>
                                <div className="min-w-0 py-1"><span className="block line-clamp-2 text-xs font-semibold leading-snug text-[#f5f0de]"><FilmTitle title={movie.title} contentId={movie.id} mediaType={"movie"} /></span><span className="mt-1 block text-[10px] text-white/45">{movie.release_date?.slice(0, 4) || "Year unknown"}{selected ? " · Selected" : ""}</span></div>
                              </button>;
                            })}
                          </div> : null}
                          <form className="mt-2 flex gap-2" onSubmit={(event) => { event.preventDefault(); void searchReviewCandidates(row.id); }}>
                            <input value={row.searchText} onChange={(event) => setPendingMatches((current) => current.map((item) => item.id === row.id ? { ...item, searchText: event.target.value } : item))} aria-label={`Search for ${row.title}`} placeholder="Search another title" className="h-9 min-w-0 flex-1 rounded-lg border border-white/10 bg-black/20 px-3 text-xs text-[#f5f0de] outline-none placeholder:text-white/35 focus:border-[#ff7a1a]" />
                            <button type="submit" disabled={busy || !row.searchText.trim()} className="h-9 rounded-lg border border-white/15 px-3 text-xs font-semibold text-[#f5f0de] hover:border-[#ff7a1a]/60 disabled:opacity-40">Find</button>
                          </form>
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}

                <section>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold text-[#f5f0de]">Matched watches</h3>
                    <span className="text-[11px] text-white/40">{importSummary.matchedLogs.length} log rows</span>
                  </div>
                  {groupedMatchedLogs.length ? (
                    <div className="space-y-2">
                      {groupedMatchedLogs.map((log) => (
                        <div key={log.contentId} className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-3">
                          <div className="h-16 w-11 shrink-0 overflow-hidden rounded bg-white/[0.05]">
                            {log.posterUrl ? <img src={log.posterUrl} alt={`Poster for ${log.title}`} className="h-full w-full object-cover" /> : null}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-[#f5f0de]"><FilmTitle title={log.title} contentId={log.contentId} mediaType={"movie"} /></p>
                            <p className="mt-1 text-xs text-[#ffb36b]">{log.dates.length} {log.dates.length === 1 ? "watch" : "watches"}</p>
                            <p className="mt-1 line-clamp-2 text-[11px] text-white/40">{log.dates.join(" · ")}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : <p className="rounded-xl border border-white/[0.08] p-4 text-xs text-white/45">No titles have been matched yet.</p>}
                  {importSummary.duplicateCount ? <p className="mt-2 text-[11px] text-white/40">{importSummary.duplicateCount} existing watch{importSummary.duplicateCount === 1 ? "" : "es"} were already in your diary.</p> : null}
                  {importSummary.skippedCount ? <p className="mt-1 text-[11px] text-white/40">{importSummary.skippedCount} row{importSummary.skippedCount === 1 ? "" : "s"} skipped because the title was missing or the ratings CSV had no rating.</p> : null}
                </section>

              </div>

              <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-4 py-4 sm:px-6">
                {pendingMatches.length ? <button type="button" onClick={() => void importReviewedMatches()} disabled={busy || !pendingMatches.some((row) => row.selectedId !== null)} className="inline-flex h-10 items-center rounded-full bg-[#ff7a1a] px-5 text-sm font-bold text-[#101010] hover:bg-[#ff9142] disabled:cursor-not-allowed disabled:opacity-40">Import selected ({pendingMatches.filter((row) => row.selectedId !== null).length})</button> : <span className="text-xs text-white/45">Import review complete</span>}
                <button type="button" onClick={() => { setPendingMatches([]); setImportModalOpen(false); }} disabled={busy} className="h-10 rounded-full border border-white/15 px-5 text-sm font-semibold text-white/70 hover:text-white disabled:opacity-50">{pendingMatches.length ? "Skip unmatched" : "Done"}</button>
              </footer>
            </section>
          </div>
        ) : null}

        <SettingsGroup title="Export">
          <SettingLine title="Export data" description="Download your data as JSON." stacked>
            <button
              onClick={handleExport}
              disabled={busy}
              className=" rounded-md bg-[#ff7a1a] px-3 py-1.5 text-xs font-semibold text-black transition hover:bg-[#ff8d3b] disabled:opacity-50"
            >
              Download export
            </button>
          </SettingLine>
        </SettingsGroup>

        {message ? <SettingsMessage tone="success">{message}</SettingsMessage> : null}
        {error ? <SettingsMessage tone="error">{error}</SettingsMessage> : null}

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(event: ChangeEvent<HTMLInputElement>) => {
            const file = event.target.files?.[0];
            if (file) {
              void handleImport(file);
            }
          }}
        />
      </div>
    </SettingsPageFrame>
  );
}
