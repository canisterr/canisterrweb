import { createClient } from "npm:@supabase/supabase-js@2";
import {
  calculateAge,
  clampAttemptLimit,
  createEventFingerprint,
  getAnniversaryYears,
  getIstDate,
  isValidIsoDate,
  isFreeOpenRouterModel,
  stripMarkup,
  validateEditorialSelection,
  type DailyCutContent,
  type DailyCutEvent,
  type DailyCutStory,
} from "../_shared/daily-cut-core.ts";

const MODEL = "openai/gpt-oss-20b";
const FREE_ROUTER_MODEL = "openrouter/free";
const INPUT_LIMIT = 6_000;
const COMPLETION_LIMIT = 3_000;
const DEFAULT_DAILY_LIMIT = 3;
const DEFAULT_MONTHLY_LIMIT = 93;
const LANGUAGES = ["hi", "ta", "te", "ml", "en"] as const;
const LANGUAGE_NAMES: Record<string, string> = { hi: "Hindi", ta: "Tamil", te: "Telugu", ml: "Malayalam", en: "English" };
const SYSTEM_PROMPT = `You are the editorial intelligence behind The Daily Cut, Canisterr's daily cinema magazine. You receive only verified records. Pick the strongest factual record for the hero and order record IDs for the edition. Do not write claims or prose. Return only valid JSON matching the schema. Select IDs only from the supplied records; choose null for no hero or hidden gem.`;

type WikidataBinding = Record<string, { value?: string }>;
type Candidate = {
  category: "on_this_day" | "born_today" | "release_anniversary" | "hidden_gem";
  title: string;
  description: string;
  date: string;
  sources: string[];
  evidence: Record<string, unknown>;
  personId?: number;
  wikidataId?: string;
  movieId?: number;
  language?: string;
  image?: string;
  indian?: boolean;
};
type TmdbMovie = {
  id: number;
  title: string;
  original_title?: string;
  poster_path?: string | null;
  overview?: string;
  release_date?: string;
  original_language?: string;
  runtime?: number;
  vote_average?: number;
  vote_count?: number;
  genres?: Array<{ name: string }>;
};

function getEnv(name: string): string {
  return (Deno.env.get(name) || "").trim();
}

function constantTimeEqual(left: string, right: string): boolean {
  if (!left || !right || left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return mismatch === 0;
}

function getAdminKey(): string {
  try {
    const keys = JSON.parse(getEnv("SUPABASE_SECRET_KEYS")) as Record<string, string>;
    if (keys.default) return keys.default;
  } catch { /* use legacy injected variable */ }
  return getEnv("SUPABASE_SERVICE_ROLE_KEY");
}

function safeSourceUrls(values: string[]): string[] {
  return [...new Set(values.filter((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && url.hostname.length > 2 && !url.username && !url.password;
    } catch { return false; }
  }))].slice(0, 8);
}

async function fetchJson(url: string, init: RequestInit, timeoutMs = 8_000): Promise<any> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`upstream_${response.status}`);
  const text = await response.text();
  if (text.length > 1_000_000) throw new Error("upstream_response_too_large");
  return JSON.parse(text);
}

async function queryWikidata(query: string): Promise<WikidataBinding[]> {
  const url = `https://query.wikidata.org/sparql?query=${encodeURIComponent(query)}&format=json`;
  const data = await fetchJson(url, {
    headers: { Accept: "application/sparql-results+json", "User-Agent": "CanisterrDailyCut/1.0 (support@canisterr.com)" },
  }, 7_500);
  return Array.isArray(data?.results?.bindings) ? data.results.bindings : [];
}

function isoDate(value: string | undefined): string | null {
  if (!value) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  return isValidIsoDate(date) ? date : null;
}

function groupedSources(value: string | undefined): string[] {
  return safeSourceUrls((value || "").split("|"));
}

function safeWikimediaImage(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "upload.wikimedia.org" ? url.toString() : undefined;
  } catch { return undefined; }
}

async function getWikidataCandidates(date: string): Promise<Candidate[]> {
  const [, month, day] = date.split("-").map(Number);
  const birthdaysQuery = `
    SELECT ?person ?personLabel ?personDescription ?dob ?dod ?image ?sitelinks ?indian ?tmdbPersonId
      (GROUP_CONCAT(DISTINCT STR(?source); separator="|") AS ?sources)
      (GROUP_CONCAT(DISTINCT STR(?occupationLabel); separator=" · ") AS ?occupations)
    WHERE {
      ?person wdt:P569 ?dob; wdt:P106 ?occupation; wikibase:sitelinks ?sitelinks.
      VALUES ?occupation { wd:Q33999 wd:Q2526255 wd:Q28389 wd:Q36834 wd:Q3282637 wd:Q947873 wd:Q674426 }
      FILTER(MONTH(?dob) = ${month} && DAY(?dob) = ${day})
      ?person p:P569 ?birthStatement.
      ?birthStatement ps:P569 ?dob; prov:wasDerivedFrom/pr:P854 ?source.
      BIND(EXISTS { ?person wdt:P27 wd:Q668 } AS ?indian)
      OPTIONAL { ?person wdt:P570 ?dod. }
      OPTIONAL { ?person wdt:P18 ?image. }
      OPTIONAL { ?person wdt:P4985 ?tmdbPersonId. }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en,hi,ta,te,ml". }
    }
    GROUP BY ?person ?personLabel ?personDescription ?dob ?dod ?image ?sitelinks ?indian ?tmdbPersonId
    ORDER BY DESC(?indian) DESC(?sitelinks)
    LIMIT 40`;
  const eventsQuery = `
    SELECT ?event ?eventLabel ?eventDescription ?date ?milestoneLabel
      (GROUP_CONCAT(DISTINCT STR(?source); separator="|") AS ?sources)
    WHERE {
      ?event wdt:P585 ?date; wdt:P793 ?milestone.
      FILTER(MONTH(?date) = ${month} && DAY(?date) = ${day})
      ?event p:P585 ?dateStatement.
      ?dateStatement ps:P585 ?date; prov:wasDerivedFrom/pr:P854 ?source.
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en,hi,ta,te,ml". }
      FILTER(REGEX(CONCAT(STR(?eventLabel), " ", STR(?eventDescription), " ", STR(?milestoneLabel)), "film|cinema|movie|actor|director|award|festival|premiere|studio", "i"))
    }
    GROUP BY ?event ?eventLabel ?eventDescription ?date ?milestoneLabel
    ORDER BY DESC(?date)
    LIMIT 12`;
  const releaseQuery = `
    SELECT ?film ?filmLabel ?filmDescription ?date ?tmdbId ?languageLabel
      (GROUP_CONCAT(DISTINCT STR(?source); separator="|") AS ?sources)
    WHERE {
      ?film wdt:P31/wdt:P279* wd:Q11424; wdt:P577 ?date; wdt:P4947 ?tmdbId.
      FILTER(MONTH(?date) = ${month} && DAY(?date) = ${day})
      ?film p:P577 ?releaseStatement.
      ?releaseStatement ps:P577 ?date; prov:wasDerivedFrom/pr:P854 ?source.
      OPTIONAL { ?film wdt:P407 ?language. }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en,hi,ta,te,ml". }
    }
    GROUP BY ?film ?filmLabel ?filmDescription ?date ?tmdbId ?languageLabel
    ORDER BY DESC(?date)
    LIMIT 16`;

  const [birthdays, events, releases] = await Promise.allSettled([
    queryWikidata(birthdaysQuery), queryWikidata(eventsQuery), queryWikidata(releaseQuery),
  ]);
  const candidates: Candidate[] = [];
  if (birthdays.status === "fulfilled") {
    const raw = birthdays.value.map((binding) => ({ binding, date: isoDate(binding.dob?.value) })).filter((entry) => entry.date);
    const selected = [
      ...raw.filter((entry) => entry.binding.indian?.value === "true").slice(0, 3),
      ...raw.filter((entry) => entry.binding.indian?.value !== "true").slice(0, 2),
    ];
    for (const { binding, date: birthDate } of selected) {
      const personUri = binding.person?.value || "";
      const wikidataId = personUri.split("/").pop() || "";
      const tmdbPersonId = Number(binding.tmdbPersonId?.value);
      const sources = groupedSources(binding.sources?.value);
      const title = stripMarkup(binding.personLabel?.value || "");
      if (!title || !/^Q\d+$/.test(wikidataId) || !sources.length) continue;
      candidates.push({
        category: "born_today", title, description: stripMarkup(binding.personDescription?.value || "Cinema professional"),
        date: birthDate!, sources, personId: Number.isSafeInteger(tmdbPersonId) && tmdbPersonId > 0 ? tmdbPersonId : undefined, wikidataId, image: safeWikimediaImage(binding.image?.value),
        indian: binding.indian?.value === "true",
        evidence: { birth_date: birthDate, death_date: isoDate(binding.dod?.value), professions: stripMarkup(binding.occupations?.value || "Film professional"), wikidata_id: wikidataId, image_url: safeWikimediaImage(binding.image?.value) || null },
      });
    }
  }
  if (events.status === "fulfilled") for (const binding of events.value) {
    const eventDate = isoDate(binding.date?.value);
    const sources = groupedSources(binding.sources?.value);
    const title = stripMarkup(binding.eventLabel?.value || "");
    if (!eventDate || !title || !sources.length) continue;
    candidates.push({
      category: "on_this_day", title,
      description: stripMarkup(binding.eventDescription?.value || binding.milestoneLabel?.value || "Cinema history milestone"),
      date: eventDate, sources,
      evidence: { event_date: eventDate, milestone: stripMarkup(binding.milestoneLabel?.value || ""), wikidata_id: binding.event?.value?.split("/").pop() },
    });
  }
  if (releases.status === "fulfilled") for (const binding of releases.value) {
    const releaseDate = isoDate(binding.date?.value);
    const sources = groupedSources(binding.sources?.value);
    const movieId = Number(binding.tmdbId?.value);
    const title = stripMarkup(binding.filmLabel?.value || "");
    if (!releaseDate || !title || !sources.length || !Number.isSafeInteger(movieId)) continue;
    candidates.push({ category: "release_anniversary", title, description: stripMarkup(binding.filmDescription?.value || ""), date: releaseDate, sources, movieId, language: stripMarkup(binding.languageLabel?.value || "") || undefined, evidence: { wikidata_release_date: releaseDate, tmdb_id: movieId } });
  }
  return candidates;
}

function tmdbHeaders(): HeadersInit {
  const token = getEnv("TMDB_READ_ACCESS_TOKEN") || getEnv("TMDB_BEARER_TOKEN");
  return token ? { Authorization: `Bearer ${token}`, Accept: "application/json" } : { Accept: "application/json" };
}

async function getTmdbMovie(movieId: number): Promise<TmdbMovie | null> {
  const token = getEnv("TMDB_READ_ACCESS_TOKEN") || getEnv("TMDB_BEARER_TOKEN");
  if (!token || !Number.isSafeInteger(movieId) || movieId <= 0) return null;
  try {
    return await fetchJson(`https://api.themoviedb.org/3/movie/${movieId}`, { headers: tmdbHeaders() }, 6_000) as TmdbMovie;
  } catch { return null; }
}

async function getHiddenGemCandidates(date: string, db: ReturnType<typeof createClient>): Promise<TmdbMovie[]> {
  const token = getEnv("TMDB_READ_ACCESS_TOKEN") || getEnv("TMDB_BEARER_TOKEN");
  if (!token) return [];
  const cutoff = new Date(`${date}T00:00:00+05:30`);
  cutoff.setUTCDate(cutoff.getUTCDate() - 365);
  const cutoffDate = getIstDate(cutoff);
  const { data: recent, error } = await db.from("daily_cut_hidden_gems").select("tmdb_movie_id").gte("recommendation_date", cutoffDate).lte("recommendation_date", date);
  if (error) throw new Error("hidden_gem_history_unavailable");
  const recentGemRows = (recent || []) as Array<{ tmdb_movie_id: string | number }>;
  const excludeIds = recentGemRows.map((row) => Number(row.tmdb_movie_id)).filter(Number.isSafeInteger);
  const params = new URLSearchParams({
    language: "en-US",
    page: "1",
    sort_by: "vote_average.desc",
    "vote_average.gte": "7.2",
    "vote_count.gte": "60",
    "vote_count.lte": "3000",
    "with_runtime.gte": "75",
    "with_original_language": LANGUAGES.join("|"),
    "primary_release_date.lte": date,
    include_adult: "false",
  });
  try {
    const result = await fetchJson(`https://api.themoviedb.org/3/discover/movie?${params}`, { headers: tmdbHeaders() }, 6_000) as { results?: TmdbMovie[] };
    return (result.results || []).filter((movie) => !excludeIds.includes(movie.id)).slice(0, 20);
  } catch { return []; }
}

function languageRotationIndex(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  const ordinal = Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
  return ((ordinal % LANGUAGES.length) + LANGUAGES.length) % LANGUAGES.length;
}

function chooseHiddenGem(movies: TmdbMovie[], date: string): TmdbMovie | null {
  const start = languageRotationIndex(date);
  for (let offset = 0; offset < LANGUAGES.length; offset += 1) {
    const language = LANGUAGES[(start + offset) % LANGUAGES.length];
    const match = movies.find((movie) => movie.original_language === language && movie.poster_path && movie.overview && movie.release_date);
    if (match) return match;
  }
  return null;
}

function makeEvent(candidate: Candidate, date: string, tmdb?: TmdbMovie | null): Omit<DailyCutEvent, "id"> {
  const eventDate = candidate.date;
  const sourceUrls = safeSourceUrls([...candidate.sources, ...(candidate.movieId ? [`https://www.themoviedb.org/movie/${candidate.movieId}`] : [])]);
  const originalLanguage = tmdb?.original_language || candidate.language || null;
  const description = tmdb
    ? stripMarkup(tmdb.overview || candidate.description || "")
    : stripMarkup(candidate.description || "Cinema history milestone");
  return {
    category: candidate.category,
    title: stripMarkup(tmdb?.title || candidate.title),
    description,
    event_year: Number(eventDate.slice(0, 4)),
    event_month: Number(eventDate.slice(5, 7)),
    event_day: Number(eventDate.slice(8, 10)),
    original_language: originalLanguage,
    tmdb_movie_id: candidate.movieId || null,
    tmdb_person_id: candidate.personId || null,
    source_urls: sourceUrls,
    evidence: { ...candidate.evidence, ...(tmdb ? { tmdb_release_date: tmdb.release_date, runtime: tmdb.runtime, vote_average: tmdb.vote_average, vote_count: tmdb.vote_count, genres: tmdb.genres?.map((genre) => genre.name) || [], poster_path: tmdb.poster_path } : {}) },
    verification_status: sourceUrls.length > 0 && (candidate.category !== "release_anniversary" || (tmdb?.release_date?.slice(5) === eventDate.slice(5))) ? "verified" : "pending",
    contains_spoilers: false,
    fingerprint: createEventFingerprint({ category: candidate.category, title: tmdb?.title || candidate.title, eventDate, movieId: candidate.movieId, personId: candidate.personId }),
  };
}

function eventStory(event: DailyCutEvent, editionDate: string): DailyCutStory {
  const evidence = event.evidence || {};
  const year = event.event_year || undefined;
  if (event.category === "born_today") {
    const birthDate = typeof evidence.birth_date === "string" ? evidence.birth_date : "";
    const deathDate = typeof evidence.death_date === "string" ? evidence.death_date : null;
    const profession = typeof evidence.professions === "string" ? evidence.professions : "Film professional";
    const intro = deathDate ? `Born ${year || ""} · ${profession} · birth anniversary` : `Born ${year || ""} · ${profession} · age ${calculateAge(birthDate, editionDate) ?? "unavailable"}`;
    return { recordId: event.id, title: event.title, description: event.description || intro, sourceUrls: event.source_urls, evidence, personId: event.tmdb_person_id || undefined, posterUrl: typeof evidence.image_url === "string" ? evidence.image_url : undefined, year, age: deathDate ? null : calculateAge(birthDate, editionDate), deceased: Boolean(deathDate), profession };
  }
  if (event.category === "hidden_gem") {
    const languageCode = event.original_language || "en";
    const genres = Array.isArray(evidence.genres) ? evidence.genres.join(" · ") : "";
    const ratingReason = typeof evidence.vote_average === "number" && typeof evidence.vote_count === "number"
      ? `Why it deserves a look: ${evidence.vote_average.toFixed(1)}/10 from ${evidence.vote_count.toLocaleString()} TMDB votes, while still under-seen.`
      : "Why it deserves a look: a less-seen title selected for rediscovery.";
    return { recordId: event.id, title: event.title, description: typeof evidence.overview === "string" ? evidence.overview : event.description, notableContribution: ratingReason, sourceUrls: event.source_urls, evidence, movieId: event.tmdb_movie_id || undefined, posterUrl: typeof evidence.poster_path === "string" ? `https://image.tmdb.org/t/p/w500${evidence.poster_path}` : undefined, language: LANGUAGE_NAMES[languageCode] || languageCode, year, runtime: typeof evidence.runtime === "number" ? evidence.runtime : undefined, genre: genres };
  }
  if (event.category === "release_anniversary") {
    const releaseDate = typeof evidence.tmdb_release_date === "string" ? evidence.tmdb_release_date : typeof evidence.wikidata_release_date === "string" ? evidence.wikidata_release_date : "";
    const years = getAnniversaryYears(releaseDate, editionDate) || (year ? Number(editionDate.slice(0, 4)) - year : undefined);
    const language = event.original_language ? (LANGUAGE_NAMES[event.original_language] || event.original_language) : undefined;
    const genres = Array.isArray(evidence.genres) ? evidence.genres.join(" · ") : "";
    return { recordId: event.id, title: event.title, description: event.description || `Released on this calendar date ${years || ""} years ago.`, sourceUrls: event.source_urls, evidence, movieId: event.tmdb_movie_id || undefined, posterUrl: typeof evidence.poster_path === "string" ? `https://image.tmdb.org/t/p/w500${evidence.poster_path}` : undefined, language, year, anniversaryYears: years, runtime: typeof evidence.runtime === "number" ? evidence.runtime : undefined, genre: genres };
  }
  return { recordId: event.id, title: event.title, description: event.description, sourceUrls: event.source_urls, evidence, year };
}

async function loadVerifiedRecords(db: ReturnType<typeof createClient>, date: string): Promise<DailyCutEvent[]> {
  let candidates: Candidate[] = [];
  try { candidates = await getWikidataCandidates(date); } catch { /* Publish from whatever verified records remain. */ }
  const releases = candidates.filter((candidate) => candidate.category === "release_anniversary").slice(0, 5);
  const releaseDetails = await Promise.all(releases.map(async (candidate) => ({ candidate, tmdb: await getTmdbMovie(candidate.movieId!) })));
  const candidatesWithMovies: Array<Omit<DailyCutEvent, "id">> = candidates
    .filter((candidate) => candidate.category !== "release_anniversary")
    .map((candidate) => makeEvent(candidate, date));
  for (const item of releaseDetails) {
    if (!item.tmdb || item.tmdb.release_date?.slice(5) !== item.candidate.date.slice(5)) continue;
    candidatesWithMovies.push(makeEvent(item.candidate, date, item.tmdb));
  }

  let gemCandidates: TmdbMovie[] = [];
  try { gemCandidates = await getHiddenGemCandidates(date, db); } catch { /* A missing history read disables gems for this edition. */ }
  const gem = chooseHiddenGem(gemCandidates, date);
  if (gem) {
    const language = gem.original_language || "en";
    const reason = `A well-rated ${LANGUAGE_NAMES[language] || language} film (${Number(gem.vote_average || 0).toFixed(1)}/10 from ${Number(gem.vote_count || 0).toLocaleString()} TMDB votes) with fewer than 3,000 votes.`;
    const gemCandidate: Candidate = {
      category: "hidden_gem", title: gem.title, description: reason, date, sources: [`https://www.themoviedb.org/movie/${gem.id}`], movieId: gem.id, language,
      evidence: { release_date: gem.release_date, original_language: language, runtime: gem.runtime, vote_average: gem.vote_average, vote_count: gem.vote_count, genres: gem.genres?.map((genre) => genre.name) || [], poster_path: gem.poster_path, overview: stripMarkup((gem.overview || "").split(/(?<=[.!?])\s/)[0] || "") },
    };
    candidatesWithMovies.push(makeEvent(gemCandidate, date, gem));
  }

  const rows = candidatesWithMovies;
  const uniqueRows = [...new Map(rows.map((row) => [row.fingerprint, row])).values()];
  if (!uniqueRows.length) return [];
  const { error: upsertError } = await db.from("daily_cut_events").upsert(uniqueRows, { onConflict: "fingerprint", ignoreDuplicates: true });
  if (upsertError) throw new Error("daily_cut_events_write_failed");
  const fingerprints = uniqueRows.map((row) => row.fingerprint);
  const { data, error } = await db.from("daily_cut_events").select("*").in("fingerprint", fingerprints).eq("verification_status", "verified");
  if (error) throw new Error("daily_cut_events_read_failed");
  return (data || []) as DailyCutEvent[];
}

function makeContent(events: DailyCutEvent[], date: string): DailyCutContent {
  const verified = events.filter((event) => event.verification_status === "verified");
  const sections: DailyCutContent = { heroRecordId: null, onThisDay: [], insideTheMovie: [], bornToday: [], releaseAnniversaries: [], didYouKnow: [], hiddenGem: null };
  for (const event of verified) {
    const story = eventStory(event, date);
    switch (event.category) {
      case "on_this_day": sections.onThisDay.push(story); break;
      case "born_today": sections.bornToday.push(story); break;
      case "release_anniversary": sections.releaseAnniversaries.push(story); break;
      case "hidden_gem": sections.hiddenGem = story; break;
      // Fictional dates and trivia remain empty unless separately verified.
      default: break;
    }
  }
  sections.onThisDay = sections.onThisDay.slice(0, 3);
  sections.bornToday = sections.bornToday.slice(0, 5);
  sections.releaseAnniversaries = sections.releaseAnniversaries.slice(0, 5);
  sections.heroRecordId = sections.onThisDay[0]?.recordId || sections.releaseAnniversaries[0]?.recordId || sections.bornToday[0]?.recordId || sections.hiddenGem?.recordId || null;
  return sections;
}

function unwrapContent(response: any): string {
  const raw = response?.choices?.[0]?.message?.content;
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) return raw.map((part) => typeof part?.text === "string" ? part.text : "").join("");
  return "";
}

async function callEditorialProvider(provider: "groq" | "openrouter", apiKey: string, payload: string): Promise<any> {
  const endpoint = provider === "openrouter"
    ? "https://openrouter.ai/api/v1/chat/completions"
    : "https://api.groq.com/openai/v1/chat/completions";
  const model = provider === "openrouter" ? FREE_ROUTER_MODEL : MODEL;
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: payload },
    ],
    temperature: 0.1,
    stream: false,
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "daily_cut_editorial_selection",
        strict: true,
        schema: {
          type: "object",
          properties: {
            heroRecordId: { anyOf: [{ type: "string" }, { type: "null" }] },
            orderedRecordIds: { type: "array", items: { type: "string" } },
            hiddenGemMovieId: { anyOf: [{ type: "integer" }, { type: "null" }] },
          },
          required: ["heroRecordId", "orderedRecordIds", "hiddenGemMovieId"],
          additionalProperties: false,
        },
      },
    },
  };
  if (provider === "openrouter") {
    body.max_tokens = COMPLETION_LIMIT;
    // The only model requested is OpenRouter's free-only router. Do not supply
    // model fallback arrays or any paid model IDs.
    body.provider = { allow_fallbacks: false };
  } else {
    body.max_completion_tokens = COMPLETION_LIMIT;
    body.reasoning_effort = "low";
  }

  const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
  if (provider === "openrouter") {
    headers["HTTP-Referer"] = "https://canisterr.com";
    headers["X-Title"] = "Canisterr Daily Cut";
  }
  const response = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  const text = await response.text();
  if (text.length > 65_536) throw new Error("provider_response_too_large");
  let result: any = null;
  try { result = JSON.parse(text); } catch { throw new Error("provider_invalid_json"); }
  if (!response.ok) throw new Error(response.status === 429 ? "provider_429" : `provider_${response.status}`);
  if (provider === "openrouter" && !isFreeOpenRouterModel(result.model)) {
    throw new Error("openrouter_non_free_model_returned");
  }
  if (provider === "openrouter" && result.usage?.cost !== undefined) {
    const reportedCost = Number(result.usage.cost);
    if (!Number.isFinite(reportedCost) || reportedCost !== 0) throw new Error("openrouter_nonzero_cost_reported");
  }
  return result;
}

async function createEditorialSelection(
  db: ReturnType<typeof createClient>,
  token: string,
  date: string,
  events: DailyCutEvent[],
  content: DailyCutContent
): Promise<{ content: DailyCutContent; model: string | null; attemptNumber: number; tokenUsage: { input: number; output: number; total: number }; errorCode: string | null }> {
  const empty = { content, model: null, attemptNumber: 0, tokenUsage: { input: 0, output: 0, total: 0 }, errorCode: null as string | null };
  if (getEnv("DAILY_CUT_AI_ENABLED").toLowerCase() !== "true") return empty;
  if (!events.some((event) => event.verification_status === "verified")) return { ...empty, errorCode: "no_verified_records" };
  if (getEnv("DAILY_CUT_WEB_SEARCH_ENABLED").toLowerCase() === "true") return { ...empty, errorCode: "web_search_requires_explicit_provider_review" };

  const provider = (getEnv("DAILY_CUT_AI_PROVIDER") || "openrouter").toLowerCase();
  if (provider !== "openrouter" && provider !== "groq") return { ...empty, errorCode: "unsupported_ai_provider" };
  const apiKey = provider === "openrouter" ? getEnv("OPENROUTER_API_KEY") : getEnv("GROQ_API_KEY");
  if (!apiKey) return { ...empty, errorCode: "provider_key_missing" };
  const allowedGemMovieIds = new Set(content.hiddenGem?.movieId ? [content.hiddenGem.movieId] : []);
  const verifiedEvents = events.filter((event) => event.verification_status === "verified");
  const boundedEvents = [
    ...verifiedEvents.filter((event) => event.category === "on_this_day").slice(0, 3),
    ...verifiedEvents.filter((event) => event.category === "born_today").slice(0, 4),
    ...verifiedEvents.filter((event) => event.category === "release_anniversary").slice(0, 4),
    ...verifiedEvents.filter((event) => event.category === "hidden_gem").slice(0, 1),
  ];
  const sourcePayload = boundedEvents.map((event) => ({
    id: event.id, category: event.category, title: event.title.slice(0, 100), date: event.event_year ? `${event.event_year}-${event.event_month}-${event.event_day}` : null,
    description: event.description.slice(0, 120), sourceUrl: event.source_urls[0] || "", tmdbMovieId: event.tmdb_movie_id,
  }));
  const verifiedRecordIds = new Set(boundedEvents.map((event) => event.id));
  const payload = JSON.stringify({ editionDate: date, records: sourcePayload });
  // Count UTF-8 bytes as a conservative token ceiling for the compact ASCII/JSON
  // selection prompt; if the budget cannot be established, skip inference.
  const estimatedInputTokens = new TextEncoder().encode(payload).length + new TextEncoder().encode(SYSTEM_PROMPT).length;
  if (estimatedInputTokens > INPUT_LIMIT) return { ...empty, errorCode: "input_token_limit" };

  try {
    const reservation = await db.rpc("daily_cut_reserve_ai_attempt", {
      p_edition_date: date,
      p_token: token,
      p_max_daily: clampAttemptLimit(getEnv("DAILY_CUT_MAX_DAILY_REQUESTS") || DEFAULT_DAILY_LIMIT, DEFAULT_DAILY_LIMIT, DEFAULT_DAILY_LIMIT),
      p_max_monthly: clampAttemptLimit(getEnv("DAILY_CUT_MAX_MONTHLY_REQUESTS") || DEFAULT_MONTHLY_LIMIT, DEFAULT_MONTHLY_LIMIT, DEFAULT_MONTHLY_LIMIT),
    });
    if (reservation.error || !reservation.data || reservation.data.allowed !== true) {
      return { ...empty, errorCode: reservation.error ? "usage_counter_unavailable" : `usage_${reservation.data?.reason || "denied"}` };
    }
    const attemptNumber = Number(reservation.data.daily || 1);
    const log = await db.from("daily_cut_generation_logs").insert({ edition_date: date, attempt_number: attemptNumber, status: "started", model: provider === "openrouter" ? FREE_ROUTER_MODEL : MODEL }).select("id").single();
    if (log.error) return { ...empty, errorCode: "generation_log_write_failed" };

    const started = Date.now();
    let providerError: string | null = null;
    let result: any = null;
    try {
      result = await callEditorialProvider(provider, apiKey, payload);
    } catch (error) {
      providerError = error instanceof Error ? error.message.slice(0, 80) : "provider_error";
    }
    const usage = result?.usage || {};
    const inputRaw = Number(usage.prompt_tokens || usage.input_tokens || 0);
    const outputRaw = Number(usage.completion_tokens || usage.output_tokens || 0);
    const totalRaw = Number(usage.total_tokens || inputRaw + outputRaw);
    const input = Number.isFinite(inputRaw) ? Math.max(0, Math.floor(inputRaw)) : 0;
    const output = Number.isFinite(outputRaw) ? Math.max(0, Math.floor(outputRaw)) : 0;
    const total = Number.isFinite(totalRaw) ? Math.max(0, Math.floor(totalRaw)) : input + output;
    const tokenRecord = await db.rpc("daily_cut_record_tokens", { p_token: token, p_tokens: total });
    let validationError: string | null = null;
    if (tokenRecord.error) validationError = "token_usage_record_failed";
    if (input > INPUT_LIMIT) validationError = "input_token_limit_exceeded";
    if (output > COMPLETION_LIMIT) validationError = "completion_token_limit_exceeded";
    if (!providerError) {
      try {
        const parsed = JSON.parse(unwrapContent(result));
        const allowedIds = new Set(content.hiddenGem?.movieId ? [content.hiddenGem.movieId] : []);
        const selection = validateEditorialSelection(parsed, verifiedRecordIds, allowedIds);
        if (!selection) validationError = "editorial_selection_invalid";
        else {
          content.heroRecordId = selection.heroRecordId || content.heroRecordId;
          const byId = new Map(events.map((event) => [event.id, event]));
          const ordered = selection.orderedRecordIds.map((id) => byId.get(id)).filter((event): event is DailyCutEvent => Boolean(event));
          const reorder = (stories: DailyCutStory[]) => {
            const indices = new Map(ordered.map((event, index) => [event.id, index]));
            return stories.slice().sort((a, b) => (indices.get(a.recordId) ?? 999) - (indices.get(b.recordId) ?? 999));
          };
          content.onThisDay = reorder(content.onThisDay);
          content.bornToday = reorder(content.bornToday);
          content.releaseAnniversaries = reorder(content.releaseAnniversaries);
        }
      } catch { validationError = "editorial_json_invalid"; }
    }
    const errorCode = providerError || validationError;
    const { error: finishError } = await db.from("daily_cut_generation_logs").update({
      status: errorCode ? "failed" : "succeeded", input_tokens: input, output_tokens: output,
      total_tokens: total, duration_ms: Date.now() - started, error_code: errorCode,
      completed_at: new Date().toISOString(),
    }).eq("id", log.data.id);
    if (finishError) return { content, model: null, attemptNumber, tokenUsage: { input, output, total }, errorCode: "generation_log_finish_failed" };
    return { content, model: provider === "openrouter" ? FREE_ROUTER_MODEL : MODEL, attemptNumber, tokenUsage: { input, output, total }, errorCode };
  } catch {
    return { ...empty, errorCode: "usage_counter_unavailable" };
  }
}

async function handle(request: Request): Promise<Response> {
  if (request.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
  const expectedSecret = getEnv("CRON_SECRET");
  const suppliedSecret = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (!expectedSecret || !constantTimeEqual(suppliedSecret, expectedSecret)) return Response.json({ error: "unauthorized" }, { status: 401 });

  // Local preview and automated checks use a clearly labelled fixture and do not
  // touch the database or call any external provider.
  if (getEnv("DAILY_CUT_USE_MOCKS").toLowerCase() === "true" && getEnv("ENVIRONMENT") === "development") {
    return Response.json({ ok: true, mock: true, aiEnabled: false, editionDate: getIstDate() });
  }

  const supabaseUrl = getEnv("SUPABASE_URL");
  const adminKey = getAdminKey();
  if (!supabaseUrl || !adminKey) return Response.json({ error: "supabase_not_configured" }, { status: 503 });
  const db = createClient(supabaseUrl, adminKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const date = getIstDate();
  const existing = await db.from("daily_cut_editions").select("id,status").eq("edition_date", date).maybeSingle();
  if (existing.error) return Response.json({ error: "edition_check_failed" }, { status: 503 });
  if (existing.data && ["published", "partial"].includes(existing.data.status)) return Response.json({ ok: true, skipped: "already_published", editionId: existing.data.id });

  const leaseToken = crypto.randomUUID();
  const lease = await db.rpc("daily_cut_acquire_lease", { p_token: leaseToken, p_lease_seconds: 240 });
  if (lease.error) return Response.json({ error: "lease_check_failed" }, { status: 503 });
  if (lease.data !== true) return Response.json({ ok: true, skipped: "generation_in_progress" }, { status: 202 });

  const started = Date.now();
  let runLogId: string | null = null;
  try {
    const runLog = await db.from("daily_cut_generation_logs").insert({ edition_date: date, attempt_number: 0, status: "started" }).select("id").single();
    if (runLog.error || !runLog.data) throw new Error("generation_log_start_failed");
    runLogId = runLog.data.id;
    const latest = await db.from("daily_cut_editions").select("edition_number").not("status", "eq", "failed").order("edition_number", { ascending: false }).limit(1).maybeSingle();
    if (latest.error) throw new Error("edition_number_lookup_failed");
    const editionNumber = Number(latest.data?.edition_number || 0) + 1;
    const records = await loadVerifiedRecords(db, date);
    let content = makeContent(records, date);
    const editorial = await createEditorialSelection(db, leaseToken, date, records, content);
    content = editorial.content;
    const publishedAt = new Date().toISOString();
    const status = content.onThisDay.length && content.bornToday.length && content.releaseAnniversaries.length && content.hiddenGem ? "published" : "partial";
    const heroStory = [...content.onThisDay, ...content.releaseAnniversaries, ...content.bornToday].find((story) => story.recordId === content.heroRecordId);
    const headline = heroStory ? `${heroStory.title}: cinema on this day` : `Cinema, on ${date}`;
    const introduction = "A date-led selection of cinema history, people and films, drawn from cited records.";
    const hiddenGemEvent = records.find((event) => event.category === "hidden_gem" && event.tmdb_movie_id === content.hiddenGem?.movieId);
    const hiddenGemReason = content.hiddenGem?.description || "";
    const publish = await db.rpc("daily_cut_publish_edition", {
      p_edition: {
        edition_date: date, edition_number: editionNumber, headline, introduction,
        content, status, model: editorial.model, generated_at: publishedAt, published_at: publishedAt,
      },
      p_lease_token: leaseToken,
      p_hidden_gem: hiddenGemEvent ? {
        tmdb_movie_id: hiddenGemEvent.tmdb_movie_id, recommendation_date: date,
        original_language: hiddenGemEvent.original_language, editorial_reason: hiddenGemReason,
        source_record_id: hiddenGemEvent.id,
      } : null,
    });
    if (publish.error) throw new Error("edition_publish_failed");

    const attemptLog = await db.from("daily_cut_generation_logs").update({
      status: "succeeded", model: editorial.model,
      input_tokens: editorial.tokenUsage.input, output_tokens: editorial.tokenUsage.output,
      total_tokens: editorial.tokenUsage.total, duration_ms: Date.now() - started,
      error_code: editorial.errorCode, completed_at: new Date().toISOString(),
    }).eq("id", runLogId);
    if (attemptLog.error) console.warn("Daily Cut completion log could not be stored");
    return Response.json({ ok: true, editionId: publish.data, editionDate: date, status, aiEnabled: getEnv("DAILY_CUT_AI_ENABLED").toLowerCase() === "true", aiProvider: editorial.model ? getEnv("DAILY_CUT_AI_PROVIDER") || "openrouter" : null, aiError: editorial.errorCode });
  } catch (error) {
    console.error("Daily Cut generation failed:", error instanceof Error ? error.message : "unknown_error");
    if (runLogId) await db.from("daily_cut_generation_logs").update({ status: "failed", error_code: error instanceof Error ? error.message.slice(0, 80) : "generation_failed", duration_ms: Date.now() - started, completed_at: new Date().toISOString() }).eq("id", runLogId);
    return Response.json({ error: error instanceof Error ? error.message : "generation_failed" }, { status: 500 });
  } finally {
    await db.rpc("daily_cut_release_lease", { p_token: leaseToken });
  }
}

Deno.serve(handle);
