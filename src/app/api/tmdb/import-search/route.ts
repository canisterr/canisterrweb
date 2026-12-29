import { fetchTmdb } from "@/lib/tmdb-transport";
import { validateTmdbProxyRequest } from "@/lib/tmdb-proxy-policy";
import { readRequestJson, RequestBodyTooLarge } from "@/lib/request-json";

type ImportSearch = { query: string; year?: number };

export async function POST(request: Request) {
  let body: { searches?: ImportSearch[] };
  try {
    body = await readRequestJson(request, 32 * 1024);
  } catch (error) {
    return Response.json({ error: error instanceof RequestBodyTooLarge ? error.message : "Invalid request body" }, { status: error instanceof RequestBodyTooLarge ? 413 : 400, headers: { "cache-control": "no-store" } });
  }

  const searches = body.searches;
  if (!Array.isArray(searches) || searches.length > 40) {
    return Response.json({ error: "Provide up to 40 movie searches" }, { status: 400 });
  }

  for (const search of searches) {
    if (!search || typeof search.query !== "string" || !search.query.trim() || search.query.length > 250) {
      return Response.json({ error: "Each search needs a title of 1–250 characters" }, { status: 400 });
    }
    if (search.year !== undefined && (!Number.isInteger(search.year) || search.year < 1870 || search.year > 2200)) {
      return Response.json({ error: "Invalid release year" }, { status: 400 });
    }
  }

  const results = await Promise.all(searches.map(async ({ query, year }) => {
    const params = new URLSearchParams({ query: query.trim(), page: "1" });
    if (year) params.set("year", String(year));
    const invalid = validateTmdbProxyRequest("search/movie", params);
    if (invalid) return { error: invalid, results: [] };

    const response = await fetchTmdb("search/movie", {
      query: query.trim(),
      page: 1,
      ...(year ? { year } : {}),
    });
    if (!response.ok) return { error: "Could not search movie titles for this import", results: [] };
    const data = await response.json();
    return { results: Array.isArray(data.results) ? data.results : [] };
  }));

  return Response.json({ results }, {
    headers: { "cache-control": "no-store" },
  });
}
