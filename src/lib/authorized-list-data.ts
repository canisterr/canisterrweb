import { createClient } from "@/lib/supabase/client";
import type { List, ListCollaborator, ListItem } from "@/types";

export type AuthorizedListData = {
  lists: Record<string, List>;
  items: Record<string, ListItem & { poster_url_snapshot?: string | null }>;
  collaborators: Record<string, ListCollaborator>;
  followedUserIds: string[];
};

export async function getAuthorizedListData(): Promise<AuthorizedListData> {
  const supabase = createClient();
  const user = (await supabase.auth.getUser()).data.user;
  if (!user) throw new Error("Sign in to access lists");
  const [lists, items, collaborators, follows] = await Promise.all([
    supabase.from("lists").select("*"),
    supabase.from("list_items").select("*"),
    supabase.from("list_collaborators").select("*"),
    supabase.from("follows").select("following_id").eq("follower_id", user.id).eq("status", "accepted"),
  ]);
  if (lists.error) throw lists.error;
  if (items.error) throw items.error;
  if (collaborators.error) throw collaborators.error;
  if (follows.error) throw follows.error;
  return {
    lists: Object.fromEntries((lists.data || []).map((row) => [row.id, row as unknown as List])),
    items: Object.fromEntries((items.data || []).map((row) => [row.id, row as unknown as ListItem])),
    collaborators: Object.fromEntries((collaborators.data || []).map((row) => [row.id, row as unknown as ListCollaborator])),
    followedUserIds: (follows.data || []).map((row) => row.following_id),
  };
}
