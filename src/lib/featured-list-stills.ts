import { getMovieDetails } from "@/lib/tmdb";
import { getShowDetails } from "@/lib/tvmaze";
import type { FeaturedTitle } from "./featured-lists";

export async function getFeaturedStillOptions(item: Pick<FeaturedTitle, "media_id" | "media_type">): Promise<string[]> {
  const details = item.media_type === "tv"
    ? await getShowDetails(item.media_id)
    : await getMovieDetails(item.media_id);
  return [...new Set([...(details?.backdrop_gallery_urls || []), details?.backdrop_url]
    .filter((url): url is string => Boolean(url)))];
}
