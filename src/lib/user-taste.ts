import { createClient } from "@/lib/supabase/client";
import { UserTaste, UserTasteWithContent, Content, MovieReactionValue } from "@/types";
import { getMovieDetails } from "./tmdb";
import { getShowDetails } from "./tvmaze";

/**
 * Add movie/show to user's taste profile
 */
export async function addToUserTaste(
  userId: string,
  contentId: number,
  contentType: "movie" | "tv",
  reaction?: MovieReactionValue
): Promise<UserTaste> {
  const { data, error } = await createClient().from("user_tastes").insert({
    user_id: userId,
    content_id: contentId,
    content_type: contentType,
    ...(reaction === undefined ? {} : { reaction }),
  }).select("*").single();
  if (error) throw error;
  const newTaste = data as unknown as UserTaste;
  triggerTasteSignatureRefresh(userId);
  return newTaste;
}

/**
 * Refresh the cached Movie Matcher taste signature after a taste pick
 * changes. Fire-and-forget (dynamic import breaks the user-taste.ts <->
 * taste-signature.ts cycle) so it never blocks the caller's UI update.
 */
function triggerTasteSignatureRefresh(userId: string): void {
  import("./taste-signature")
    .then(({ recomputeTasteSignature }) => recomputeTasteSignature(userId))
    .catch((error) => console.error("Failed to refresh taste signature:", userId, error));
}

/**
 * Get user's taste profile (all movies in their taste)
 */
export async function getUserTasteProfile(userId: string): Promise<UserTasteWithContent[]> {
  try {
    console.log("getUserTasteProfile: Fetching tastes for user:", userId);
    const { data, error } = await createClient().from("user_tastes").select("*").eq("user_id", userId).order("added_at", { ascending: false });
    if (error) throw error;
    const userTastes = (data || []) as unknown as UserTaste[];
    console.log("getUserTasteProfile: Found", userTastes.length, "tastes for user");

    // Enrich with content details
    const enrichedTastes: UserTasteWithContent[] = await Promise.all(
      userTastes.map(async (taste) => {
        try {
          console.log("getUserTasteProfile: Enriching", taste.content_type, taste.content_id);
          let content: any;
          if (taste.content_type === "tv") {
            const show = await getShowDetails(taste.content_id);
            content = show || ({} as Content);
            if (!show) {
              console.warn("getUserTasteProfile: Failed to fetch show", taste.content_id);
            }
          } else {
            const movie = await getMovieDetails(taste.content_id);
            content = movie || ({} as Content);
            if (!movie) {
              console.warn("getUserTasteProfile: Failed to fetch movie", taste.content_id);
            }
          }

          return {
            ...taste,
            content,
          };
        } catch (error) {
          console.error(`getUserTasteProfile: Error fetching content for taste ${taste.id}:`, error);
          return {
            ...taste,
            content: {} as Content,
          };
        }
      })
    );

    const filtered = enrichedTastes
      .filter((taste) => taste.content && Object.keys(taste.content).length > 0)
      .sort((a, b) => new Date(b.added_at).getTime() - new Date(a.added_at).getTime());
    
    console.log("getUserTasteProfile: Returning", filtered.length, "enriched tastes");
    return filtered;
  } catch (error) {
    console.error("getUserTasteProfile: Error fetching user taste profile:", error);
    throw error;
  }
}

/**
 * Remove movie/show from user's taste profile
 */
export async function removeFromUserTaste(tasteId: string): Promise<void> {
  const supabase = createClient();
  const { data } = await supabase.from("user_tastes").select("user_id").eq("id", tasteId).maybeSingle();
  const { error } = await supabase.from("user_tastes").delete().eq("id", tasteId);
  if (error) throw error;

  if (data?.user_id) {
    triggerTasteSignatureRefresh(data.user_id);
  }
}

/**
 * Check if user has minimum taste profile (7 movies)
 */
export async function hasMinimumTaste(userId: string): Promise<boolean> {
  try {
    const tastes = await getUserTasteProfile(userId);
    return tastes.length >= 7;
  } catch (error) {
    console.error("Error checking minimum taste:", error);
    return false;
  }
}


export async function setUserTasteReaction(tasteId: string, reaction: MovieReactionValue): Promise<void> {
  const { data, error } = await createClient().from("user_tastes").update({ reaction }).eq("id", tasteId).select("user_id").maybeSingle();
  if (error) throw error;
  if (data?.user_id) triggerTasteSignatureRefresh(data.user_id);
}
