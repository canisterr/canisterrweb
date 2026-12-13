// TMDB identities, rather than title matching, keep the 1984 film, television
// adaptations and similarly named titles out of Villeneuve's typography.
const DUNE_PARTS: Readonly<Record<number, 1 | 2 | 3>> = {
  438631: 1,
  693134: 2,
  1170608: 3,
};

export function getDunePart(contentId: number | string | null | undefined, mediaType?: string | null): 1 | 2 | 3 | null {
  if (mediaType && mediaType !== "movie") return null;
  if (contentId == null) return null;
  const raw = String(contentId).replace(/^movie[_-]/, "");
  if (!/^\d+$/.test(raw)) return null;
  return DUNE_PARTS[Number(raw)] || null;
}
