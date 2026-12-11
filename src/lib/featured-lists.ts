export type FeaturedTitle = {
  title: string;
  href: string;
  poster_url: string;
  media_type: "movie" | "tv";
  media_id: number;
  show_in_preview?: boolean;
  frame_url?: string;
  release_year?: string;
  note?: string;
};

export type FeaturedList = {
  id: string;
  title: string;
  description: string;
  active: boolean;
  source_list_id?: string;
  expires_at?: string;
  items: FeaturedTitle[];
  created_at: string;
  updated_at: string;
};

export function featuredListSlug(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "collection";
}

export function featuredListPath(list: Pick<FeaturedList, "id" | "title" | "source_list_id">): string {
  if (list.source_list_id) return `/lists/${list.source_list_id}`;
  return `/lists/canisterr_${featuredListSlug(list.title)}-${list.id.slice(0, 8)}`;
}
