import { cache } from "react";
import { resolveTvRouteParam } from "./content-slugs";

// Metadata, schema and initial public props share the same resolution.
export const getResolvedTvPage = cache(resolveTvRouteParam);
