// For Cinema Grid, require feature length and a narrative genre.
// Music can accompany a narrative genre (musicals qualify), but alone also covers concerts.
export function isGridFeature(runtime: number | null | undefined, genres: string[], video = false) {
  return !video && typeof runtime === "number" && runtime > 40
    && !genres.some((genre) => ["Documentary", "TV Movie"].includes(genre))
    && genres.some((genre) => Boolean(genre) && genre !== "Music");
}

export type FeatureDetails = {
  runtime?: number | null;
  video?: boolean;
  genres?: Array<{ name?: string }>;
};

export function isGridFeatureDetail(details: FeatureDetails) {
  return isGridFeature(details.runtime, (details.genres || []).map((genre) => genre.name || ""), details.video);
}
