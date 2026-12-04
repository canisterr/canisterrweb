export const DAILY_CUT_TIME_ZONE = "Asia/Kolkata";
export const DAILY_CUT_CATEGORIES = [
  "on_this_day",
  "inside_the_movie",
  "born_today",
  "release_anniversary",
  "did_you_know",
  "hidden_gem",
] as const;

export type DailyCutCategory = (typeof DAILY_CUT_CATEGORIES)[number];
export type DailyCutStatus = "draft" | "published" | "partial" | "failed";
export type VerificationStatus = "verified" | "pending" | "rejected";

export type DailyCutEvent = {
  id: string;
  category: DailyCutCategory;
  title: string;
  description: string;
  event_year: number | null;
  event_month: number | null;
  event_day: number | null;
  original_language: string | null;
  tmdb_movie_id: number | null;
  tmdb_person_id: number | null;
  source_urls: string[];
  evidence: Record<string, unknown>;
  verification_status: VerificationStatus;
  contains_spoilers: boolean;
  fingerprint: string;
};

export type DailyCutStory = {
  recordId: string;
  title: string;
  description: string;
  sourceUrls: string[];
  evidence: Record<string, unknown>;
  year?: number;
  movieId?: number;
  personId?: number;
  posterUrl?: string;
  language?: string;
  runtime?: number;
  genre?: string;
  age?: number | null;
  deceased?: boolean;
  profession?: string;
  notableContribution?: string;
  anniversaryYears?: number;
  containsSpoilers?: boolean;
};

export type DailyCutContent = {
  heroRecordId: string | null;
  onThisDay: DailyCutStory[];
  insideTheMovie: DailyCutStory[];
  bornToday: DailyCutStory[];
  releaseAnniversaries: DailyCutStory[];
  didYouKnow: DailyCutStory[];
  hiddenGem: DailyCutStory | null;
  mock?: boolean;
};

export type DailyCutEdition = {
  id: string;
  edition_date: string;
  edition_number?: number | null;
  headline: string;
  introduction: string;
  content: DailyCutContent;
  status: DailyCutStatus;
  model: string | null;
  generated_at: string | null;
  published_at: string | null;
  updated_at: string;
};

export type EditorialSelection = {
  heroRecordId: string | null;
  orderedRecordIds: string[];
  hiddenGemMovieId: number | null;
};

export function getIstDate(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DAILY_CUT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

export function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function isFreeOpenRouterModel(model: unknown): boolean {
  return typeof model === "string" && (model === "openrouter/free" || model.endsWith(":free"));
}

export function clampAttemptLimit(value: unknown, maximum: number, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(maximum, Math.floor(parsed))) : fallback;
}

export function getAnniversaryYears(releaseDate: string, editionDate: string): number | null {
  if (!isValidIsoDate(releaseDate) || !isValidIsoDate(editionDate)) return null;
  const [releaseYear, releaseMonth, releaseDay] = releaseDate.split("-").map(Number);
  const [editionYear, editionMonth, editionDay] = editionDate.split("-").map(Number);
  if (releaseYear >= editionYear || releaseMonth !== editionMonth || releaseDay !== editionDay) return null;
  return editionYear - releaseYear;
}

export function calculateAge(birthDate: string, editionDate: string, deathDate?: string | null): number | null {
  if (!isValidIsoDate(birthDate) || !isValidIsoDate(editionDate)) return null;
  const [birthYear, birthMonth, birthDay] = birthDate.split("-").map(Number);
  const [year, month, day] = editionDate.split("-").map(Number);
  if (birthDate > editionDate || (deathDate && isValidIsoDate(deathDate) && deathDate < editionDate)) return null;
  return year - birthYear - (month < birthMonth || (month === birthMonth && day < birthDay) ? 1 : 0);
}

export function createEventFingerprint(input: {
  category: DailyCutCategory;
  title: string;
  eventDate?: string | null;
  movieId?: number | null;
  personId?: number | null;
}): string {
  const title = input.title.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return [input.category, input.eventDate || "", input.movieId || "", input.personId || "", title].join(":");
}

export function validateEditorialSelection(
  value: unknown,
  verifiedRecordIds: ReadonlySet<string>,
  allowedGemMovieIds: ReadonlySet<number>
): EditorialSelection | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  const heroRecordId = candidate.heroRecordId;
  const orderedRecordIds = candidate.orderedRecordIds;
  const hiddenGemMovieId = candidate.hiddenGemMovieId;
  if (heroRecordId !== null && (typeof heroRecordId !== "string" || !verifiedRecordIds.has(heroRecordId))) return null;
  if (!Array.isArray(orderedRecordIds) || orderedRecordIds.some((id) => typeof id !== "string" || !verifiedRecordIds.has(id))) return null;
  if (new Set(orderedRecordIds).size !== orderedRecordIds.length) return null;
  if (hiddenGemMovieId !== null && (typeof hiddenGemMovieId !== "number" || !allowedGemMovieIds.has(hiddenGemMovieId))) return null;
  return { heroRecordId: heroRecordId as string | null, orderedRecordIds: orderedRecordIds as string[], hiddenGemMovieId: hiddenGemMovieId as number | null };
}

export function validateDailyCutContent(
  value: unknown,
  verifiedRecordIds: ReadonlySet<string>,
  allowedMovieIds: ReadonlySet<number>,
  allowedPersonIds: ReadonlySet<number>
): value is DailyCutContent {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const content = value as Record<string, unknown>;
  const arraySections = ["onThisDay", "insideTheMovie", "bornToday", "releaseAnniversaries", "didYouKnow"];
  for (const section of arraySections) {
    if (!Array.isArray(content[section])) return false;
    for (const item of content[section] as unknown[]) {
      if (!item || typeof item !== "object") return false;
      const story = item as Record<string, unknown>;
      if (typeof story.recordId !== "string" || !verifiedRecordIds.has(story.recordId)) return false;
      if (typeof story.title !== "string" || typeof story.description !== "string") return false;
      if (Array.isArray(story.movieId) || (story.movieId !== undefined && (typeof story.movieId !== "number" || !allowedMovieIds.has(story.movieId)))) return false;
      if (story.personId !== undefined && (typeof story.personId !== "number" || !allowedPersonIds.has(story.personId))) return false;
      if (story.sourceUrls !== undefined && (!Array.isArray(story.sourceUrls) || story.sourceUrls.some((url) => typeof url !== "string" || !/^https:\/\//.test(url)))) return false;
    }
  }
  if (content.hiddenGem !== null) {
    if (!content.hiddenGem || typeof content.hiddenGem !== "object") return false;
    const gem = content.hiddenGem as Record<string, unknown>;
    if (typeof gem.recordId !== "string" || !verifiedRecordIds.has(gem.recordId)) return false;
    if (typeof gem.movieId !== "number" || !allowedMovieIds.has(gem.movieId)) return false;
    if (typeof gem.title !== "string" || typeof gem.description !== "string") return false;
  }
  if (content.heroRecordId !== null && (typeof content.heroRecordId !== "string" || !verifiedRecordIds.has(content.heroRecordId))) return false;
  return true;
}

export function stripMarkup(value: string): string {
  return value.replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 700);
}
