import { fetchTmdb } from "@/lib/tmdb-transport";

type TmdbRegionalRelease = {
  release_date?: string;
  type?: number;
};

type TmdbCountryReleases = {
  iso_3166_1?: string;
  release_dates?: TmdbRegionalRelease[];
};

const RELEASE_TYPE_PRIORITY = [3, 2, 1, 4, 5, 6];

export function selectRegionalReleaseDate(
  countries: TmdbCountryReleases[] | null | undefined,
  countryCode: string
): string | null {
  const releases = countries?.find((country) => country.iso_3166_1 === countryCode.toUpperCase())?.release_dates || [];
  for (const type of RELEASE_TYPE_PRIORITY) {
    const dates = releases
      .filter((release) => release.type === type && typeof release.release_date === "string" && /^\d{4}-\d{2}-\d{2}/.test(release.release_date))
      .map((release) => release.release_date!.slice(0, 10))
      .sort();
    if (dates.length) return dates[0];
  }
  return null;
}

export async function getMovieReleaseDateForRegion(movieId: number, countryCode: string): Promise<string | null> {
  if (!Number.isInteger(movieId) || movieId <= 0) return null;

  if (!countryCode) {
    const response = await fetchTmdb(`movie/${movieId}`);
    if (!response.ok) throw new Error(`TMDB movie lookup failed (${response.status})`);
    const payload = await response.json() as { release_date?: string };
    return payload.release_date && /^\d{4}-\d{2}-\d{2}$/.test(payload.release_date) ? payload.release_date : null;
  }

  if (!/^[A-Z]{2}$/.test(countryCode)) return null;

  const response = await fetchTmdb(`movie/${movieId}/release_dates`);
  if (!response.ok) throw new Error(`TMDB regional release lookup failed (${response.status})`);
  const payload = await response.json() as { results?: TmdbCountryReleases[] };
  return selectRegionalReleaseDate(payload.results, countryCode);
}
