import { cache } from "react";
import { unstable_cache } from "next/cache";
import { resolveMovieRouteParam } from "./content-slugs";

// Public catalogue data only. Slug resolution searches and hydrates candidate
// films; reuse that work across requests as well as within one React render.
const resolvePublicMovie = unstable_cache(async (param: string) => {
  const resolved = await resolveMovieRouteParam(param);
  // A temporary upstream failure must not become an hour-long cached 404.
  if (!resolved) throw new Error("Movie resolution unavailable");
  return resolved;
}, ["public-movie-route-v1"], { revalidate: 3600 });

export const getResolvedMoviePage = cache(async (param: string) => {
  try { return await resolvePublicMovie(param); } catch { return null; }
});
