import { createClient } from "@/lib/supabase/client";
import { List, ListItem, ListCollaborator, ListSection, ListWithItems, ListItemWithContent, ListCollaboratorWithUser, User, Content } from "@/types";
import { getMovieDetails } from "./tmdb";
import { getShowDetails } from "./tvmaze";
import { normalizeListIdParam } from "./list-ids";
import { createFallbackUser, getUsersByIds } from "./users";
export type AuthorizedListData = { lists: Record<string, List>; items: Record<string, ListItem>; collaborators: Record<string, ListCollaborator> };

/**
 * Create a new list
 */
export async function createList(
  ownerId: string,
  name: string,
  description: string | null = null,
  privacy: "private" | "public" = "private",
  isRanked: boolean = false
): Promise<List> {
  const currentUserId = ownerId;
  const listId = crypto.randomUUID();
  const supabase = createClient();

  const newList: List = {
    id: listId,
    name,
    description,
    owner_id: currentUserId,
    privacy,
    is_ranked: isRanked,
    view_type: "grid",
    show_unwatched_first: false,
    cover_type: "grid",
    cover_image_url: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const { error: listError } = await supabase.from("lists").insert(newList);
  if (listError) throw listError;
  const { error: collaboratorError } = await supabase.from("list_collaborators").upsert({
    list_id: listId,
    user_id: currentUserId,
    role: "owner",
    joined_at: new Date().toISOString(),
  }, { onConflict: "list_id,user_id" });
  if (collaboratorError) throw collaboratorError;

  return newList;
}

export async function syncListCollaboratorIds(listId: string, collaboratorIds: string[]): Promise<void> {
  const supabase = createClient();
  const { data: existing, error: readError } = await supabase.from("list_collaborators").select("user_id").eq("list_id", listId);
  if (readError) throw readError;
  const wanted = new Set(collaboratorIds.filter(Boolean));
  const current = new Set((existing || []).map((row) => row.user_id));
  const toAdd = [...wanted].filter((id) => !current.has(id));
  const toRemove = [...current].filter((id) => !wanted.has(id));
  if (toAdd.length) {
    const { error } = await supabase.from("list_collaborators").upsert(toAdd.map((user_id) => ({ list_id: listId, user_id, role: "collaborator" })), { onConflict: "list_id,user_id" });
    if (error) throw error;
  }
  if (toRemove.length) {
    const { error } = await supabase.from("list_collaborators").delete().eq("list_id", listId).in("user_id", toRemove);
    if (error) throw error;
  }
}

/**
 * Get user's own lists (owned) + collaborative lists
 */
export async function getUserLists(userId: string, suppliedData?: AuthorizedListData): Promise<List[]> {
  try {
    const supabase = createClient();
    const viewerId = (await supabase.auth.getUser()).data.user?.id;
    if (!viewerId) return [];
    let ownedLists: List[];
    if (suppliedData) {
      ownedLists = Object.values(suppliedData.lists).filter((list) => list.owner_id === userId);
    } else {
      const { data, error } = await supabase.from("lists").select("*").eq("owner_id", userId).order("updated_at", { ascending: false });
      if (error) throw error;
      ownedLists = (data || []) as unknown as List[];
    }

    // Another person's profile can show their public lists, not their private collaborations.
    if (viewerId !== userId) {
      return ownedLists
        .filter((list) => list.privacy === "public")
        .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    }

    // Get lists where user is a collaborator
    let collaboratorListIds: string[];
    if (suppliedData) {
      collaboratorListIds = Object.values(suppliedData.collaborators)
        .filter((collaborator) => collaborator.user_id === userId && collaborator.status !== "pending")
        .map((collaborator) => collaborator.list_id);
    } else {
      const { data, error } = await supabase.from("list_collaborators").select("list_id").eq("user_id", userId).eq("status", "accepted");
      if (error) throw error;
      collaboratorListIds = (data || []).map((row) => row.list_id);
    }
    const listIds = collaboratorListIds.filter((id) => !ownedLists.some((list) => list.id === id));
    let collaborativeLists: List[] = [];
    if (listIds.length) {
      if (suppliedData) {
        collaborativeLists = listIds.flatMap((id) => suppliedData.lists[id] ? [suppliedData.lists[id]] : []);
      } else {
        const { data, error } = await supabase.from("lists").select("*").in("id", listIds);
        if (error) throw error;
        collaborativeLists = (data || []) as unknown as List[];
      }
    }

    // Combine and sort
    const userLists = [...ownedLists, ...collaborativeLists];
    return userLists.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
  } catch (error) {
    console.error("Error fetching user lists:", error);
    return [];
  }
}

/**
 * Get public lists (for discovery)
 */
export async function getPublicLists(limit: number = 20): Promise<List[]> {
  try {
    const { data, error } = await createClient().from("lists").select("*").eq("privacy", "public").order("updated_at", { ascending: false }).limit(limit);
    if (error) throw error;
    return (data || []) as unknown as List[];
  } catch (error) {
    console.error("Error fetching public lists:", error);
    return [];
  }
}

/**
 * Get list details with items and collaborators
 */
export async function getListWithDetails(listId: string, allUsers?: Record<string, User>): Promise<ListWithItems | null> {
  try {
    const safeListId = normalizeListIdParam(listId);
    if (!safeListId) return null;
    const supabase = createClient();
    const [listResult, itemsResult, collaboratorsResult, sectionsResult, authResult] = await Promise.all([
      supabase.from("lists").select("*").eq("id", safeListId).maybeSingle(),
      supabase.from("list_items").select("*").eq("list_id", safeListId).order("position"),
      supabase.from("list_collaborators").select("*").eq("list_id", safeListId),
      supabase.from("list_sections").select("*").eq("list_id", safeListId).order("position"),
      supabase.auth.getUser(),
    ]);
    if (listResult.error) throw listResult.error;
    if (itemsResult.error) throw itemsResult.error;
    if (collaboratorsResult.error) throw collaboratorsResult.error;
    // Existing databases may not have the optional sections migration yet.
    const sectionRows = sectionsResult.error ? [] : sectionsResult.data || [];
    const list = listResult.data as unknown as List | null;
    if (!list) return null;

    // A private link is only usable by the owner or someone on the collaborator list.
    const allCollaborators = (collaboratorsResult.data || []) as unknown as ListCollaborator[];
    const viewerId = authResult.data.user?.id;
    if (!viewerId) return null;
    const listCollaborators = allCollaborators.filter((collaborator) =>
      collaborator.status !== "pending" || list.owner_id === viewerId
    );
    if (list.privacy !== "public" && list.owner_id !== viewerId &&
        !listCollaborators.some((collab) => collab.user_id === viewerId)) {
      return null;
    }

    // Fetch items
    const listItems = ((itemsResult.data || []) as unknown as ListItem[])
      .sort((a, b) => (a.position || 0) - (b.position || 0));

    const requiredUserIds = Array.from(
      new Set([
        ...listItems.map((item) => item.added_by_user_id),
        ...listCollaborators.map((collab) => collab.user_id),
      ])
    );
    const usersData: Record<string, User> = {
      ...(allUsers && Object.keys(allUsers).length > 0 ? allUsers : await getUsersByIds(requiredUserIds)),
      canisterr: {
        id: "canisterr", username: "canisterr", name: "Canisterr", avatar_url: "/logo.png",
        created_at: new Date(0).toISOString(),
      },
    };

    // Enrich items with content and user info
    const enrichedItems: ListItemWithContent[] = await Promise.all(
      listItems.map(async (item) => {
        let content: Content;
        if (item.content_summary?.title) {
          const base = {
            id: item.content_id,
            title: item.content_summary.title,
            poster_url: item.content_summary.poster_url || item.poster_url_snapshot || null,
            genres: [],
            release_date: item.content_summary.release_year ? `${item.content_summary.release_year}-01-01` : null,
            overview: null,
            runtime: null,
            rating: null,
            created_at: item.added_at,
          };
          content = (item.content_type === "tv"
            ? { ...base, name: base.title, status: null, type: "tv" }
            : { ...base, platforms: [], director: null, type: "movie" }) as Content;
        } else if (item.content_type === "tv") {
          const show = await getShowDetails(item.content_id);
          content = show as unknown as Content;
        } else {
          const movie = await getMovieDetails(item.content_id);
          content = movie as unknown as Content;
        }

        return {
          ...item,
          content,
          added_by_user: usersData[item.added_by_user_id] || createFallbackUser(item.added_by_user_id),
        };
      })
    );

    // Enrich collaborators with user info
    const enrichedCollaborators: ListCollaboratorWithUser[] = listCollaborators.map((collab) => ({
      ...collab,
      user: usersData[collab.user_id] || createFallbackUser(collab.user_id),
    }));

    return {
      ...list,
      sections: (sectionRows as unknown as ListSection[]).sort((a, b) => a.position - b.position),
      items: enrichedItems,
      collaborators: enrichedCollaborators,
      item_count: enrichedItems.length,
      collaborator_count: enrichedCollaborators.length,
    };
  } catch (error) {
    console.error("Error fetching list details:", error);
    return null;
  }
}

/**
 * Add item to list
 */
export async function addItemToList(
  listId: string,
  contentId: number,
  contentType: "movie" | "tv",
  userId: string,
  sectionId?: string | null
): Promise<ListItem> {
  const currentUserId = userId;
  const supabase = createClient();
  const [{ count, error: countError }, { data: listRow, error: listError }] = await Promise.all([
    supabase.from("list_items").select("id", { count: "exact", head: true }).eq("list_id", listId),
    supabase.from("lists").select("cover_type").eq("id", listId).maybeSingle(),
  ]);
  if (countError) throw countError;
  if (listError) throw listError;
  if (!listRow) throw new Error("List not found");
  if (sectionId) {
    const { data: section, error: sectionError } = await supabase.from("list_sections").select("id").eq("id", sectionId).eq("list_id", listId).maybeSingle();
    if (sectionError) throw sectionError;
    if (!section) throw new Error("Section not found in this list");
  }
  const itemId = crypto.randomUUID();
  const position = count || 0;

  const newItem: ListItem = {
    id: itemId,
    list_id: listId,
    content_id: contentId,
    content_type: contentType,
    added_by_user_id: currentUserId,
    position,
    section_id: sectionId || null,
    added_at: new Date().toISOString(),
    watched_by: [],
  };

  const { error } = await supabase.from("list_items").insert(newItem);
  if (error) throw error;
  const { error: updateError } = await supabase.from("lists").update({ updated_at: new Date().toISOString() }).eq("id", listId);
  if (updateError) throw updateError;

  return newItem;
}

export async function createListSection(listId: string, userId: string, title: string, description: string | null, position: number): Promise<ListSection> {
  const { data, error } = await createClient().from("list_sections").insert({
    list_id: listId,
    created_by_user_id: userId,
    title: title.trim(),
    description: description?.trim() || null,
    position,
  }).select("*").single();
  if (error) throw error;
  return data as unknown as ListSection;
}

export async function updateListSection(sectionId: string, listId: string, title: string, description: string | null): Promise<void> {
  const { error } = await createClient().from("list_sections").update({
    title: title.trim(),
    description: description?.trim() || null,
  }).eq("id", sectionId).eq("list_id", listId);
  if (error) throw error;
}

export async function deleteListSection(sectionId: string, listId: string): Promise<void> {
  const { error } = await createClient().from("list_sections").delete().eq("id", sectionId).eq("list_id", listId);
  if (error) throw error;
}

export async function moveListItemToSection(itemId: string, listId: string, sectionId: string | null): Promise<void> {
  const supabase = createClient();
  if (sectionId) {
    const { data: section, error: sectionError } = await supabase.from("list_sections").select("id").eq("id", sectionId).eq("list_id", listId).maybeSingle();
    if (sectionError) throw sectionError;
    if (!section) throw new Error("Section not found in this list");
  }
  const { error } = await supabase.from("list_items").update({ section_id: sectionId }).eq("id", itemId).eq("list_id", listId);
  if (error) throw error;
}

export async function reorderListSections(listId: string, sectionPositions: Array<{ id: string; position: number }>): Promise<void> {
  const supabase = createClient();
  for (const { id, position } of sectionPositions) {
    const { error } = await supabase.from("list_sections").update({ position }).eq("id", id).eq("list_id", listId);
    if (error) throw error;
  }
}

/**
 * Remove item from list
 */
export async function removeItemFromList(listId: string, itemId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("list_items").delete().eq("id", itemId).eq("list_id", listId);
  if (error) throw error;
  const { error: updateError } = await supabase.from("lists").update({ updated_at: new Date().toISOString() }).eq("id", listId);
  if (updateError) throw updateError;
}

/**
 * Add collaborator to list
 */
export async function addCollaborator(
  listId: string,
  userId: string,
  role: "owner" | "collaborator" = "collaborator"
): Promise<ListCollaborator> {
  const supabase = createClient();
  const { data: existing, error: readError } = await supabase.from("list_collaborators").select("id").eq("list_id", listId).eq("user_id", userId).maybeSingle();
  if (readError) throw readError;
  if (existing) throw new Error("User is already a collaborator on this list");
  const collabId = crypto.randomUUID();

  const newCollaborator: ListCollaborator = {
    id: collabId,
    list_id: listId,
    user_id: userId,
    role,
    status: role === "owner" ? "accepted" : "pending",
    joined_at: new Date().toISOString(),
  };

  const { error } = await supabase.from("list_collaborators").insert(newCollaborator);
  if (error) throw error;

  return newCollaborator;
}

/**
 * Remove collaborator from list
 */
export async function removeCollaborator(collaboratorId: string, listId: string): Promise<void> {
  const { error } = await createClient().rpc("remove_list_collaborator", {
    p_list_id: listId,
    p_collaborator_id: collaboratorId,
  });
  if (error) throw error;
}

export async function respondToListInvitation(listId: string, accept: boolean): Promise<void> {
  const { error } = await createClient().rpc("respond_to_list_invitation", {
    p_list_id: listId,
    p_accept: accept,
  });
  if (error) throw error;
}

export async function leaveSharedList(listId: string): Promise<void> {
  const { error } = await createClient().rpc("leave_shared_list", { p_list_id: listId });
  if (error) throw error;
}

/**
 * Update list metadata
 */
export async function updateList(
  listId: string,
  updates: Partial<List>
): Promise<void> {
  const supabase = createClient();
  const { data: current, error: readError } = await supabase.from("lists").select("*").eq("id", listId).maybeSingle();
  if (readError) throw readError;
  if (!current) throw new Error("List not found");
  const { data: authData } = await supabase.auth.getUser();
  if (current.owner_id !== authData.user?.id) throw new Error("Only the list owner can edit list details");
  const { error } = await supabase.from("lists").update({ ...updates, updated_at: new Date().toISOString() }).eq("id", listId);
  if (error) throw error;
}

/**
 * Delete list (soft delete by checking ownership)
 */
export async function deleteList(listId: string, userId: string): Promise<void> {
  const currentUserId = userId;
  const supabase = createClient();
  const { data: list, error: readError } = await supabase.from("lists").select("owner_id").eq("id", listId).maybeSingle();
  if (readError) throw readError;
  if (!list) throw new Error("List not found");
  if (list.owner_id !== currentUserId) throw new Error("Only list owner can delete the list");
  const { error } = await supabase.from("lists").delete().eq("id", listId);
  if (error) throw error;
}

/**
 * Get cover images for list (first 4 items)
 */
export async function getListCoverImages(listId: string): Promise<string[]> {
  try {
    const { data, error } = await createClient().from("list_items").select("*").eq("list_id", listId).order("position").limit(4);
    if (error) throw error;
    const listItems = ((data || []) as unknown as ListItem[])
      .slice(0, 4) as ListItem[];

    const images = await Promise.all(
      listItems.map(async (item) => {
        try {
          if (item.content_type === "tv") {
            const show = await getShowDetails(item.content_id);
            return show?.poster_url || "";
          } else {
            const movie = await getMovieDetails(item.content_id);
            return movie?.poster_url || "";
          }
        } catch {
          return "";
        }
      })
    );

    return images.filter((img) => img);
  } catch (error) {
    console.error("Error fetching cover images:", error);
    return [];
  }
}

/**
 * Check if user is collaborator
 */
export async function isUserCollaborator(listId: string, userId: string): Promise<boolean> {
  try {
    const { data, error } = await createClient().from("list_collaborators").select("id").eq("list_id", listId).eq("user_id", userId).maybeSingle();
    if (error) throw error;
    return Boolean(data);
  } catch (error) {
    console.error("Error checking collaborator status:", error);
    return false;
  }
}

/**
 * Check if item already in list
 */
export async function isItemInList(listId: string, contentId: number, contentType: "movie" | "tv"): Promise<boolean> {
  try {
    const { data, error } = await createClient().from("list_items").select("id").eq("list_id", listId).eq("content_id", contentId).eq("content_type", contentType).maybeSingle();
    if (error) throw error;
    return Boolean(data);
  } catch (error) {
    console.error("Error checking if item in list:", error);
    return false;
  }
}

/**
 * Mark an item as watched by a user
 */
export async function markItemAsWatched(itemId: string, userId: string): Promise<void> {
  try {
    const supabase = createClient();
    const { data: item, error: readError } = await supabase.from("list_items").select("watched_by").eq("id", itemId).single();
    if (readError) throw readError;
    const watchedBy = Array.from(new Set([...(item.watched_by || []), userId]));
    const { error } = await supabase.from("list_items").update({ watched_by: watchedBy }).eq("id", itemId);
    if (error) throw error;
  } catch (error) {
    console.error("Error marking item as watched:", error);
    throw error;
  }
}

/**
 * Unmark an item as watched by a user
 */
export async function unmarkItemAsWatched(itemId: string, userId: string): Promise<void> {
  try {
    const supabase = createClient();
    const { data: item, error: readError } = await supabase.from("list_items").select("watched_by").eq("id", itemId).single();
    if (readError) throw readError;
    const filteredWatched = (item.watched_by || []).filter((id: string) => id !== userId);
    const { error } = await supabase.from("list_items").update({ watched_by: filteredWatched }).eq("id", itemId);
    if (error) throw error;
  } catch (error) {
    console.error("Error unmarking item as watched:", error);
    throw error;
  }
}

/**
 * Update item position in list
 */
export async function updateItemPosition(itemId: string, newPosition: number, listId: string): Promise<void> {
  try {
    const supabase = createClient();
    const { error } = await supabase.from("list_items").update({ position: newPosition }).eq("id", itemId).eq("list_id", listId);
    if (error) throw error;
    const { error: touchError } = await supabase.from("lists").update({ updated_at: new Date().toISOString() }).eq("id", listId);
    if (touchError) throw touchError;
  } catch (error) {
    console.error("Error updating item position:", error);
    throw error;
  }
}

/**
 * Reorder items in batch (for drag and drop)
 */
export async function reorderListItems(listId: string, itemPositions: Array<{ id: string; position: number }>): Promise<void> {
  try {
    const supabase = createClient();
    for (const { id, position } of itemPositions) {
      const { error } = await supabase.from("list_items").update({ position }).eq("id", id).eq("list_id", listId);
      if (error) throw error;
    }
    const { error } = await supabase.from("lists").update({ updated_at: new Date().toISOString() }).eq("id", listId);
    if (error) throw error;
  } catch (error) {
    console.error("Error reordering items:", error);
    throw error;
  }
}

/**
 * Update list view preferences
 */
export async function updateListViewPreferences(
  listId: string,
  viewType: "grid" | "list",
  showUnwatchedFirst: boolean
): Promise<void> {
  try {
    const { error } = await createClient().from("lists").update({
      view_type: viewType,
      show_unwatched_first: showUnwatchedFirst,
      updated_at: new Date().toISOString(),
    }).eq("id", listId);
    if (error) throw error;
  } catch (error) {
    console.error("Error updating list view preferences:", error);
    throw error;
  }
}
