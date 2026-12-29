import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMovieDetails } from "@/lib/tmdb";
import { getShowDetails } from "@/lib/tvmaze";
import type { FeaturedList, FeaturedTitle } from "@/lib/featured-lists";

/** Resolve the original list so privacy, deletions and edits take effect on Home. */
export async function resolveFeaturedListSource(featured: FeaturedList): Promise<FeaturedList | null> {
  if (!featured.source_list_id) return featured;
  const db = createAdminClient();
  const { data: source, error } = await db.from("lists")
    .select("name,description,privacy,expires_at,list_items(content_id,content_type,content_summary,poster_url_snapshot)")
    .eq("id", featured.source_list_id).eq("privacy", "public")
    .order("position", { referencedTable: "list_items" })
    .order("added_at", { referencedTable: "list_items" })
    .limit(3, { referencedTable: "list_items" }).maybeSingle();
  if (error) throw error;
  if (!source || (source.expires_at && Date.parse(source.expires_at) < Date.now())) return null;
  const rows = source.list_items;
  if (!rows?.length) return null;
  const items = await Promise.all(rows.map(async (row): Promise<FeaturedTitle> => {
    const summary = row.content_summary as { title?: string; name?: string; poster_url?: string } | null;
    let title = summary?.title || summary?.name;
    let poster = summary?.poster_url || row.poster_url_snapshot;
    if (!title || !poster) {
      const content = row.content_type === "movie" ? await getMovieDetails(row.content_id) : await getShowDetails(row.content_id);
      title ||= content?.title;
      poster ||= content?.poster_url;
    }
    return {
      title: title || "Untitled", poster_url: poster || "",
      href: `/${row.content_type}/${row.content_id}`,
      media_type: row.content_type, media_id: row.content_id, show_in_preview: true,
    };
  }));
  return { ...featured, title: source.name, description: source.description || "", items };
}
