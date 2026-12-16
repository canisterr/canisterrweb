import { cache } from "react";
import { unstable_cache } from "next/cache";
import { resolveTvRouteParam } from "./content-slugs";

const resolvePublicShow = unstable_cache(async (param: string) => {
  const resolved = await resolveTvRouteParam(param);
  if (!resolved) throw new Error("TV resolution unavailable");
  return resolved;
}, ["public-tv-route-v1"], { revalidate: 3600 });

// Metadata, schema and initial props share public cached data, never a session.
export const getResolvedTvPage = cache(async (param: string) => {
  try { return await resolvePublicShow(param); } catch { return null; }
});
