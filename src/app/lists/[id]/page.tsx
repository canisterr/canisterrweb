"use client";

import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { subscribeToSupabaseAuthChanges } from "@/lib/supabase/auth-listener";
import {
  ArrowLeft,
  Lock,
  Globe,
  Plus,
  Trash2,
  UserPlus,
  Loader2,
  Edit2,
  Grid3x3,
  List as ListIcon,
  Eye,
  MoreVertical,
  GripVertical,
  MoveRight,
  Copy,
  Share2,
  ChevronUp,
  ChevronDown,
  UserX,
} from "lucide-react";
import PageLayout from "@/components/PageLayout";
import { User, ListWithItems, ListSection, ListCollaboratorWithUser, ListItemWithContent } from "@/types";
import { getUserProfile, getUsersByIds } from "@/lib/users";
import { getUserFollowRecords } from "@/lib/profile";
import { signOut as authSignOut } from "@/lib/auth";
import { normalizeListIdParam } from "@/lib/list-ids";
import {
  getListWithDetails,
  removeItemFromList,
  addCollaborator,
  removeCollaborator,
  updateList,
  deleteList,
  updateListViewPreferences,
  reorderListItems,
  createListSection,
  updateListSection,
  deleteListSection,
  reorderListSections,
  moveListItemToSection,
  createList,
  addItemToList,
  syncListCollaboratorIds,
  leaveSharedList,
} from "@/lib/lists";
import { getUserWatchedMovies, upsertWatchedMovie, type WatchedMovie } from "@/lib/watched-movies";
import { canInviteCollaborators, getUserSettings, getUserSettingsByIds, isUsernameBlocked, mergeSettings } from "@/lib/settings";
import { createCollaborationRequestNotification } from "@/lib/notifications";
import ReportMenu from "@/components/ReportMenu";

function MenuButton({ onEdit, onAddItems, canEdit, isOwner, onDelete, onClone, onShare, cloneLoading, onToggleWatchedStatus, watchedStatusEnabled, viewType, onSetViewType, onToggleReorder, reorderMode, listId, listName }: {
  onEdit: () => void;
  onAddItems: () => void;
  canEdit: boolean;
  isOwner: boolean;
  onDelete?: () => void;
  onClone: () => void;
  onShare?: () => void;
  cloneLoading?: boolean;
  onToggleWatchedStatus?: () => void;
  watchedStatusEnabled?: boolean;
  viewType: "grid" | "list";
  onSetViewType: (viewType: "grid" | "list") => void;
  onToggleReorder?: () => void;
  reorderMode?: boolean;
  listId: string;
  listName: string;
  }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative z-50">
      <button
        type="button"
        aria-label="Open menu"
        aria-expanded={open}
        aria-haspopup="true"
        className="relative z-50 flex items-center justify-center p-1 text-[#ff7a1a] transition hover:text-[#ffb36b]"
        onClick={() => setOpen((v) => !v)}
      >
        <MoreVertical className="h-6 w-6" />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[min(17rem,calc(100vw-2rem))] rounded-xl border border-white/15 bg-[#101010] p-1.5 shadow-[0_18px_50px_rgba(0,0,0,0.6)]">
          <div className="grid grid-cols-2 gap-1 border-b border-white/10 pb-1.5">
            {(["grid", "list"] as const).map((mode) => {
              const Icon = mode === "grid" ? Grid3x3 : ListIcon;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={viewType === mode}
                  onClick={() => { setOpen(false); onSetViewType(mode); }}
                  className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition ${viewType === mode ? "bg-[#ff7a1a] text-black" : "text-white/55 hover:bg-white/[0.06] hover:text-[#f5f0de]"}`}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.8} />
                  {mode === "grid" ? "Grid" : "List"}
                </button>
              );
            })}
          </div>
          <div className="py-1">
            <button type="button" onClick={() => { setOpen(false); onClone(); }} className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium text-[#f5f0de] hover:bg-white/[0.06]">
              <Copy className="h-4 w-4 text-white/55" strokeWidth={1.8} />
              {cloneLoading ? "Cloning…" : "Clone list"}
            </button>
            {onShare && <button type="button" onClick={() => { setOpen(false); onShare(); }} className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium text-[#f5f0de] hover:bg-white/[0.06]">
              <Share2 className="h-4 w-4 text-white/55" strokeWidth={1.8} />
              Share list
            </button>}
            {!isOwner && <ReportMenu targetType="list" targetId={listId} targetLabel={listName} inlineAction onChooseReport={() => setOpen(false)} />}
            <button type="button" aria-pressed={Boolean(watchedStatusEnabled)} onClick={() => { setOpen(false); onToggleWatchedStatus?.(); }} className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium text-[#f5f0de] hover:bg-white/[0.06]">
              <Eye className="h-4 w-4 text-white/55" strokeWidth={1.8} />
              Watched status
              <span className={`ml-auto text-xs ${watchedStatusEnabled ? "text-[#ff9b52]" : "text-white/40"}`}>{watchedStatusEnabled ? "On" : "Off"}</span>
            </button>
            {canEdit && viewType === "list" && onToggleReorder && <button type="button" aria-pressed={Boolean(reorderMode)} onClick={() => { setOpen(false); onToggleReorder(); }} className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium text-[#f5f0de] hover:bg-white/[0.06]">
              <GripVertical className="h-4 w-4 text-white/55" strokeWidth={1.8} />
              Reorder items
              {reorderMode && <span className="ml-auto text-xs text-[#ff9b52]">On</span>}
            </button>}
          </div>
          {canEdit && <div className="border-t border-white/10 py-1">
            {isOwner && <button type="button" onClick={() => { setOpen(false); onEdit(); }} className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium text-[#f5f0de] hover:bg-white/[0.06]">
              <Edit2 className="h-4 w-4 text-white/55" strokeWidth={1.8} />
              Edit details
            </button>}
            <button type="button" onClick={() => { setOpen(false); onAddItems(); }} className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium text-[#f5f0de] hover:bg-white/[0.06]">
              <Plus className="h-4 w-4 text-white/55" strokeWidth={1.8} />
              Add movies
            </button>
          </div>}
          {isOwner && onDelete && <div className="border-t border-white/10 pt-1">
            <button type="button" onClick={() => { setOpen(false); onDelete(); }} className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-red-300 transition hover:bg-red-500/10">
              <Trash2 className="h-4 w-4" strokeWidth={1.8} />
              Delete list
            </button>
          </div>}
        </div>
      )}
    </div>
  );
}

export default function ListDetailPage() {
  const [user, setUser] = useState<User | null>(null);
  const [currentUserSettings, setCurrentUserSettings] = useState(() => mergeSettings(null));
  const [list, setList] = useState<ListWithItems | null>(null);
  useEffect(() => {
    if (!user || !list) return;

    let cancelled = false;
    (async () => {
      try {
        const records = await getUserWatchedMovies(user.id);
        if (cancelled) return;

        const map: Record<string, WatchedMovie> = {};
        for (const record of records) {
          map[`${record.content_type}-${record.content_id}`] = record;
        }
        setWatchedMovies(map);
      } catch (error) {
        console.error("Error loading watched movies:", error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, list]);

  // Watched status state (must be after user/list)
  const [watchedStatusEnabled, setWatchedStatusEnabled] = useState(false);
  const [markingWatched, setMarkingWatched] = useState<string | null>(null);
  const [watchedMovies, setWatchedMovies] = useState<Record<string, WatchedMovie>>({});
  const router = useRouter();
  const params = useParams();
  const listId = normalizeListIdParam(params.id as string);

  // ...existing state declarations continue...
  const [loading, setLoading] = useState(true);
  const [isCollaborator, setIsCollaborator] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editPrivacy, setEditPrivacy] = useState<"private" | "public">("private");
  const [showAddCollaborator, setShowAddCollaborator] = useState(false);
  const [collaboratorInput, setCollaboratorInput] = useState("");
  const [savingChanges, setSavingChanges] = useState(false);
  const [availableFriends, setAvailableFriends] = useState<User[]>([]);
  const [filteredFriends, setFilteredFriends] = useState<User[]>([]);
  const [selectedFriends, setSelectedFriends] = useState<User[]>([]);
  const [addingCollaborators, setAddingCollaborators] = useState(false);
  // (moved above)
  const [viewType, setViewType] = useState<"grid" | "list">("grid");
  const [reorderMode, setReorderMode] = useState(false);
  const [showUnwatchedFirst, setShowUnwatchedFirst] = useState(false);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [cloningList, setCloningList] = useState(false);
  const [showDeleteItem, setShowDeleteItem] = useState<{ id: string; name: string } | null>(null);
  const [showCollaboratorsModal, setShowCollaboratorsModal] = useState(false);
  const [showNewSectionForm, setShowNewSectionForm] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState("");
  const [newSectionDescription, setNewSectionDescription] = useState("");
  const [savingSection, setSavingSection] = useState(false);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [sectionTitleDraft, setSectionTitleDraft] = useState("");
  const [sectionDescriptionDraft, setSectionDescriptionDraft] = useState("");
  const [savingSectionEdit, setSavingSectionEdit] = useState(false);
  const [organizeSectionsMode, setOrganizeSectionsMode] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const loadPublicList = async () => {
      try {
        const response = await fetch(`/api/lists/${encodeURIComponent(listId)}`);
        if (!response.ok) {
          if (!cancelled) {
            setList(null);
            setUser(null);
            setCurrentUserSettings(mergeSettings(null));
            setLoading(false);
          }
          return;
        }

        const payload = await response.json();
        if (cancelled) return;

        const publicList = payload.list as ListWithItems;
        setUser(null);
        setCurrentUserSettings(mergeSettings(null));
        setList(publicList);
        setEditName(publicList.name);
        setEditDescription(publicList.description || "");
        setEditPrivacy(publicList.privacy);
        setViewType(publicList.view_type || "grid");
        setShowUnwatchedFirst(publicList.show_unwatched_first || false);
        setIsCollaborator(false);
        setLoading(false);
      } catch (error) {
        console.error("Error loading public list:", error);
        if (!cancelled) {
          setList(null);
          setUser(null);
          setCurrentUserSettings(mergeSettings(null));
          setLoading(false);
        }
      }
    };

    if (!listId) {
      setLoading(false);
      return;
    }

    const unsubscribe = subscribeToSupabaseAuthChanges(async (authUser) => {
      if (cancelled) return;

      if (!authUser) {
        await loadPublicList();
        return;
      }

      try {
        const [userData, userSettings] = await Promise.all([
          getUserProfile(authUser.id),
          getUserSettings(authUser.id),
        ]);

        const currentUser: User = {
          id: userData?.id || authUser.id,
          username: userData?.username || "user",
          name: userData?.name || authUser.user_metadata?.name || authUser.user_metadata?.full_name || "User",
          avatar_url: userData?.avatar_url || null,
          created_at: userData.created_at || new Date().toISOString(),
        };

        if (cancelled) return;

        setUser(currentUser);
        setCurrentUserSettings(userSettings);

        const listData = listId.startsWith("canisterr_")
          ? await fetch(`/api/lists/${encodeURIComponent(listId)}`, { cache: "no-store" })
              .then(async (response) => {
                if (!response.ok) return null;
                const payload = await response.json();
                return payload.list as ListWithItems;
              })
          : await getListWithDetails(listId);
        if (cancelled) return;

        if (listData) {
          setList(listData);
          setEditName(listData.name);
          setEditDescription(listData.description || "");
          setEditPrivacy(listData.privacy);
          setViewType(listData.view_type || "grid");
          setShowUnwatchedFirst(listData.show_unwatched_first || false);

          setIsCollaborator(
            listData.owner_id === currentUser.id ||
            listData.collaborators.some((collaborator) => collaborator.user_id === currentUser.id && collaborator.status !== "pending")
          );

          if (listData.owner_id === currentUser.id) {
            const collaboratorIds = [
              listData.owner_id,
              ...listData.collaborators.map((collab) => collab.user_id),
            ];
            if (!listData.collaborator_ids || Object.keys(listData.collaborator_ids).length === 0) {
              await syncListCollaboratorIds(listId, collaboratorIds);
            }
          }
        } else {
          router.push("/lists");
        }

        setLoading(false);
      } catch (error) {
        console.error("Error loading list:", error);
        if (!cancelled) {
          setLoading(false);
        }
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [listId, router]);

  const handleViewTypeChange = async (newViewType: "grid" | "list") => {
    if (!list || list.owner_id !== user?.id) {
      setViewType(newViewType);
      setReorderMode(false);
      return;
    }

    try {
      setSavingPreferences(true);
      setViewType(newViewType);
      if (newViewType !== "list") {
        setReorderMode(false);
      }
      await updateListViewPreferences(listId, newViewType, showUnwatchedFirst);
      if (list) {
        setList({ ...list, view_type: newViewType });
      }
    } catch (error) {
      console.error("Error changing view type:", error);
      setViewType(list?.view_type || "grid");
    } finally {
      setSavingPreferences(false);
    }
  };

  const handleUnwatchedFilterChange = async () => {
    if (!list || list.owner_id !== user?.id) {
      setShowUnwatchedFirst((current) => !current);
      return;
    }

    try {
      setSavingPreferences(true);
      const newValue = !showUnwatchedFirst;
      setShowUnwatchedFirst(newValue);
      await updateListViewPreferences(listId, viewType, newValue);
      if (list) {
        setList({ ...list, show_unwatched_first: newValue });
      }
    } catch (error) {
      console.error("Error changing unwatched filter:", error);
      setShowUnwatchedFirst(list?.show_unwatched_first || false);
    } finally {
      setSavingPreferences(false);
    }
  };

  const handleReorderItems = async (fromIdx: number, toIdx: number, groupItems?: ListItemWithContent[]) => {
    if (!list || fromIdx === toIdx) return;

    const previousItems = list.items;
    const itemsToReorder = [...(groupItems || list.items)].sort((a, b) => a.position - b.position);
    const [moved] = itemsToReorder.splice(fromIdx, 1);
    itemsToReorder.splice(toIdx, 0, moved);
    const reorderedIds = new Set(itemsToReorder.map((item) => item.id));
    const mergedItems: ListItemWithContent[] = [];
    let groupInserted = false;
    for (const item of [...list.items].sort((a, b) => a.position - b.position)) {
      if (!reorderedIds.has(item.id)) mergedItems.push(item);
      else if (!groupInserted) {
        mergedItems.push(...itemsToReorder);
        groupInserted = true;
      }
    }
    const normalizedItems = mergedItems.map((item, position) => ({ ...item, position }));
    setList({ ...list, items: normalizedItems });

    try {
      await reorderListItems(
        listId,
        normalizedItems.map((item) => ({ id: item.id, position: item.position }))
      );
    } catch (error) {
      console.error("Error reordering items:", error);
      setList({ ...list, items: previousItems });
    }
  };

  const handleCreateSection = async () => {
    if (!list || !user || !newSectionTitle.trim()) return;
    try {
      setSavingSection(true);
      const sections = list.sections || [];
      const section = await createListSection(listId, user.id, newSectionTitle, newSectionDescription, sections.length);
      setList({ ...list, sections: [...sections, section] });
      setNewSectionTitle("");
      setNewSectionDescription("");
      setShowNewSectionForm(false);
    } catch (error) {
      console.error("Error creating list section:", error);
      alert("Could not create this section. Please try again.");
    } finally {
      setSavingSection(false);
    }
  };

  const handleSaveSection = async (section: ListSection) => {
    if (!list || !sectionTitleDraft.trim()) return;
    try {
      setSavingSectionEdit(true);
      await updateListSection(section.id, listId, sectionTitleDraft, sectionDescriptionDraft);
      setList({ ...list, sections: list.sections.map((item) => item.id === section.id ? { ...item, title: sectionTitleDraft.trim(), description: sectionDescriptionDraft.trim() || null } : item) });
      setEditingSectionId(null);
    } catch (error) {
      console.error("Error updating list section:", error);
      alert("Could not update this section. Please try again.");
    } finally {
      setSavingSectionEdit(false);
    }
  };

  const handleDeleteSection = async (section: ListSection) => {
    if (!list || !window.confirm(`Delete “${section.title}”? Its titles will stay in the list.`)) return;
    try {
      await deleteListSection(section.id, listId);
      setList({
        ...list,
        sections: list.sections.filter((item) => item.id !== section.id),
        items: list.items.map((item) => item.section_id === section.id ? { ...item, section_id: null } : item),
      });
    } catch (error) {
      console.error("Error deleting list section:", error);
      alert("Could not delete this section. Please try again.");
    }
  };

  const handleMoveSection = async (section: ListSection, direction: -1 | 1) => {
    if (!list) return;
    const sections = [...list.sections].sort((a, b) => a.position - b.position);
    const index = sections.findIndex((item) => item.id === section.id);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= sections.length) return;
    [sections[index], sections[targetIndex]] = [sections[targetIndex], sections[index]];
    const normalized = sections.map((item, position) => ({ ...item, position }));
    const previousSections = list.sections;
    setList({ ...list, sections: normalized });
    try {
      await reorderListSections(listId, normalized.map(({ id, position }) => ({ id, position })));
    } catch (error) {
      console.error("Error reordering list sections:", error);
      setList({ ...list, sections: previousSections });
    }
  };

  const handleMoveItemToSection = async (item: ListItemWithContent, sectionId: string | null) => {
    if (!list || item.section_id === sectionId) return;
    const previousItems = list.items;
    setList({ ...list, items: list.items.map((entry) => entry.id === item.id ? { ...entry, section_id: sectionId } : entry) });
    try {
      await moveListItemToSection(item.id, listId, sectionId);
    } catch (error) {
      console.error("Error moving title to section:", error);
      setList({ ...list, items: previousItems });
      alert("Could not move this title. Please try again.");
    }
  };

  const handleSignOut = async () => {
    try {
      await authSignOut();
      router.push("/auth/login");
    } catch (error) {
      console.error("Sign out error:", error);
    }
  };

  const handleRemoveItem = async (itemId: string, itemTitle: string) => {
    setShowDeleteItem({ id: itemId, name: itemTitle });
  };

  const confirmDeleteItem = async () => {
    if (!showDeleteItem || !list) return;

    try {
      await removeItemFromList(listId, showDeleteItem.id);
      setList({
        ...list,
        items: list.items.filter((item) => item.id !== showDeleteItem.id),
        item_count: list.item_count - 1,
      });
      setShowDeleteItem(null);
    } catch (error) {
      console.error("Error removing item:", error);
      alert("Failed to remove item");
      setShowDeleteItem(null);
    }
  };

  const handleSaveChanges = async () => {
    if (!list || !user) return;
    const name = editName.trim();
    if (!name) return;

    try {
      setSavingChanges(true);
      await updateList(listId, {
        name,
        description: editDescription || null,
        privacy: list.owner_id === user.id ? editPrivacy : list.privacy,
      });

      setList({
        ...list,
        name,
        description: editDescription || null,
        privacy: list.owner_id === user.id ? editPrivacy : list.privacy,
      });

      setEditMode(false);
    } catch (error) {
      console.error("Error saving changes:", error);
      alert("Failed to save changes");
    } finally {
      setSavingChanges(false);
    }
  };

  const handleDeleteList = async () => {
    if (!user || !list) return;

    if (!confirm("Are you sure you want to delete this list? This action cannot be undone.")) {
      return;
    }

    try {
      await deleteList(listId, user.id);
      router.push("/lists");
    } catch (error) {
      console.error("Error deleting list:", error);
      alert("Failed to delete list");
    }
  };

  const handleCloneList = async () => {
    if (!user || !list) return;

    try {
      setCloningList(true);
      const clonedName = `Copy of ${list.name}`;
      const clonedList = await createList(
        user.id,
        clonedName,
        list.description || null,
        "private",
        list.is_ranked
      );

      await updateList(clonedList.id, {
        view_type: list.view_type,
        show_unwatched_first: list.show_unwatched_first || false,
        cover_type: list.cover_type,
        cover_image_url: list.cover_image_url,
        privacy: "private",
      });

      const sectionIdMap = new Map<string, string>();
      for (const section of [...(list.sections || [])].sort((a, b) => a.position - b.position)) {
        const clonedSection = await createListSection(clonedList.id, user.id, section.title, section.description, section.position);
        sectionIdMap.set(section.id, clonedSection.id);
      }
      const itemsInOrder = [...list.items].sort((a, b) => a.position - b.position);
      for (const item of itemsInOrder) {
        await addItemToList(clonedList.id, item.content_id, item.content_type, user.id, item.section_id ? sectionIdMap.get(item.section_id) : null);
      }

      router.push(`/lists/${clonedList.id}`);
    } catch (error) {
      console.error("Error cloning list:", error);
      alert("Failed to clone list");
    } finally {
      setCloningList(false);
    }
  };

  const handleRemoveCollaborator = async (collaboratorId: string) => {
    if (!list || !user || list.owner_id !== user.id) return;

    try {
      await removeCollaborator(collaboratorId, listId);
      setList({
        ...list,
        collaborators: list.collaborators.filter((c) => c.id !== collaboratorId),
        collaborator_count: list.collaborator_count - 1,
      });
    } catch (error) {
      console.error("Error removing collaborator:", error);
      alert("Failed to remove collaborator");
    }
  };

  const handleOpenAddCollaborator = async () => {
    if (!user || !list || list.owner_id !== user.id) return;
    if (!canInviteCollaborators(currentUserSettings)) {
      alert("Your collaboration invites are turned off in settings.");
      return;
    }

    try {
      const acceptedFollows = (await getUserFollowRecords(user.id)).filter((follow) => follow.status === "accepted");
      const friendIds = new Set(acceptedFollows.map((follow) => follow.follower_id === user.id ? follow.following_id : follow.follower_id));
      const existingCollabIds = new Set(list?.collaborators.map((c) => c.user_id) || []);
      const candidates = await getUsersByIds([...friendIds].filter((id) => !existingCollabIds.has(id)));
      const settingsById = await getUserSettingsByIds(Object.keys(candidates));
      const friends = Object.values(candidates).filter((friend) => {
        const friendSettings = settingsById[friend.id];
        return friendSettings?.account.status === "active" && friendSettings.social.allowCollaborations
          && !isUsernameBlocked(friendSettings, user.username)
          && !isUsernameBlocked(currentUserSettings, friend.username);
      });

      setAvailableFriends(friends);
      setFilteredFriends(friends);
      setSelectedFriends([]);
      setCollaboratorInput("");
      setShowAddCollaborator(true);
    } catch (error) {
      console.error("Error loading friends:", error);
      alert("Failed to load friends");
    }
  };

  const handleFilterFriends = (query: string) => {
    setCollaboratorInput(query);
    if (!query.trim()) {
      setFilteredFriends(availableFriends);
    } else {
      const lowerQuery = query.toLowerCase();
      setFilteredFriends(
        availableFriends.filter(
          (friend) =>
            friend.name.toLowerCase().includes(lowerQuery) ||
            friend.username.toLowerCase().includes(lowerQuery)
        )
      );
    }
  };

  const handleSelectFriend = (friend: User) => {
    setSelectedFriends((prev) => {
      if (prev.find((f) => f.id === friend.id)) {
        return prev.filter((f) => f.id !== friend.id);
      } else {
        return [...prev, friend];
      }
    });
  };

  const handleAddCollaborators = async () => {
    if (!list || !user || list.owner_id !== user.id || selectedFriends.length === 0) return;

    try {
      setAddingCollaborators(true);

      for (const friend of selectedFriends) {
        await addCollaborator(listId, friend.id);
        await createCollaborationRequestNotification(
          friend.id,
          listId,
          list?.name || "this list",
          user,
          new Date().toISOString()
        );
      }

      // Reload list to see new collaborators
      const updatedList = await getListWithDetails(listId);
      if (updatedList) {
        setList(updatedList);
      }

      setShowAddCollaborator(false);
      setSelectedFriends([]);
    } catch (error) {
      console.error("Error adding collaborators:", error);
      alert("Failed to add collaborators");
    } finally {
      setAddingCollaborators(false);
    }
  };

  const handleLeaveSharedList = async () => {
    if (!list || !user || list.owner_id === user.id) return;
    try {
      await leaveSharedList(list.id);
      setShowCollaboratorsModal(false);
      router.push("/lists");
    } catch (error) {
      console.error("Error leaving shared list:", error);
      alert("Could not leave this list. Please try again.");
    }
  };

  if (loading) {
    return null;
  }

  if (!list) {
    return (
      <PageLayout user={user} onSignOut={handleSignOut} theme="brutalist">
        <div className="mx-auto flex min-h-[60dvh] max-w-2xl flex-col items-center justify-center px-4 py-16 text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#ffb36b]">
            Shared Lists
          </p>
          <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-[#f5f0de] sm:text-4xl">
            This list is not available
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-white/60 sm:text-base">
            Sign in to view private lists, or open a different shared link if this one was copied incorrectly.
          </p>
          <Link
            href="/auth/login"
            className="mt-6 inline-flex items-center justify-center rounded-full bg-[#ff7a1a] px-5 py-3 text-sm font-semibold text-[#0a0a0a] transition hover:bg-[#ff8d3d]"
          >
            Sign in
          </Link>
        </div>
      </PageLayout>
    );
  }

  const viewerHasAuth = Boolean(user);
  const viewerId = user?.id ?? "";
  const isOwner = viewerId !== "" && list.owner_id === viewerId;
  const canEdit = viewerHasAuth && (isOwner || isCollaborator);
  const sortedItems = [...list.items].sort((a, b) => a.position - b.position);
  const visibleSortedItems = sortedItems.filter((item: any) => Boolean(item.content));
  const isRankedList = list.is_ranked;
  const orderedSections = [...(list.sections || [])].sort((a, b) => a.position - b.position);
  const sectionIds = new Set(orderedSections.map((section) => section.id));
  const unsectionedItems = visibleSortedItems.filter((item) => !item.section_id || !sectionIds.has(item.section_id));
  const sectionGroups: Array<{ section: ListSection | null; title?: string; items: ListItemWithContent[] }> = orderedSections.length
    ? [
        ...(unsectionedItems.length ? [{ section: null, title: "Other titles", items: unsectionedItems }] : []),
        ...orderedSections.map((section) => ({ section, items: visibleSortedItems.filter((item) => item.section_id === section.id) })),
      ]
    : [{ section: null, items: visibleSortedItems }];
  const displayRows: Array<
    | { type: "heading"; key: string; section: ListSection | null; title: string; items: ListItemWithContent[] }
    | { type: "item"; key: string; item: ListItemWithContent; items: ListItemWithContent[]; index: number }
  > = [];
  for (const group of sectionGroups) {
    if (group.section || group.title) {
      displayRows.push({ type: "heading", key: group.section?.id || group.title || "section-heading", section: group.section, title: group.section?.title || group.title || "", items: group.items });
    }
    group.items.forEach((item, index) => displayRows.push({ type: "item", key: item.id, item, items: group.items, index }));
  }

  const handleShareList = async () => {
    if (typeof window === "undefined") return;

    const shareUrl = new URL(`/lists/${list.id}`, window.location.origin).toString();
    try {
      if (navigator.share) {
        await navigator.share({
          title: list.name,
          text: `Take a look at ${list.name} on Canisterr.`,
          url: shareUrl,
        });
        return;
      }

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        return;
      }
    } catch (error) {
      console.error("Share list failed:", error);
    }

    window.prompt("Copy this link", shareUrl);
  };


  return (
    <PageLayout user={user} onSignOut={handleSignOut} theme="brutalist">
      <div className="px-2 py-4 sm:p-8">
        {!viewerHasAuth && (
          <div className="mb-5 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white/70">
            {list?.privacy === "private"
              ? "You’re viewing a private list featured on a public profile. Its titles are visible to people who can view that profile. Sign in to clone it or create your own lists."
              : "You’re viewing a public list. Sign in to clone it or create your own lists."}
          </div>
        )}
        {/* Header with Back and Title */}
        <div className="mb-5 sm:mb-8">
          <Link
            href="/lists"
            className="mb-4 inline-flex items-center gap-2 text-xs font-semibold text-[#ffb36b] hover:text-[#ff7a1a] sm:mb-4 sm:text-base"
          >
            <ArrowLeft className="h-4 w-4 sm:h-5 sm:w-5" />
            Back to Lists
          </Link>

          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="break-words text-3xl font-extrabold leading-tight tracking-tight text-[#f5f0de] sm:text-3xl sm:font-bold">
                {list.name}
              </h1>
              {list.description && !editMode && (
                <p className="mt-2 text-sm leading-relaxed text-white/55 sm:mt-2 sm:text-base">{list.description}</p>
              )}
              {!editMode && (isOwner ? (
                <button
                  type="button"
                  onClick={() => setEditMode(true)}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs font-medium text-white/65 transition hover:border-[#ff7a1a]/50 hover:text-[#f5f0de]"
                  aria-label="Change list privacy"
                >
                  {list.privacy === "public" ? <Globe className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                  {list.privacy === "public" ? "Public" : "Private"}
                </button>
              ) : (
                <span className="mt-3 inline-flex items-center gap-1.5 text-xs text-white/45">
                  {list.privacy === "public" ? <Globe className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                  {list.privacy === "public" ? "Public" : "Private"}
                </span>
              ))}
            </div>

            {viewerHasAuth && (
              <div className="flex items-center gap-1.5">
                <MenuButton
                  onEdit={() => {
                    setEditMode(true);
                  }}
                  onAddItems={() => {
                    window.location.href = `/lists/${listId}/add-items`;
                  }}
                  canEdit={Boolean(isOwner || isCollaborator)}
                  isOwner={Boolean(isOwner)}
                  onDelete={isOwner ? handleDeleteList : undefined}
                  onClone={handleCloneList}
                  onShare={handleShareList}
                  cloneLoading={cloningList}
                  onToggleWatchedStatus={() => setWatchedStatusEnabled(v => !v)}
                  watchedStatusEnabled={watchedStatusEnabled}
                  viewType={viewType}
                  onSetViewType={(nextViewType) => void handleViewTypeChange(nextViewType)}
                  onToggleReorder={canEdit && viewType === "list" ? () => setReorderMode((v) => !v) : undefined}
                  reorderMode={reorderMode}
                  listId={list.id}
                  listName={list.name}
                />
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
              {isRankedList && (
                <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-[#f5f0de]">
                  Ranked List
                </span>
              )}
              {/* Collaborators: show profile pictures, open modal on click */}
              <button
                className="flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[#f5f0de]"
                onClick={() => setShowCollaboratorsModal(true)}
                aria-label="Show collaborators"
              >
                {list.collaborators && list.collaborators.length > 0 && list.collaborators.slice(0, 5).map((collab) => (
                <span key={collab.user_id} className="inline-block -ml-2 h-7 w-7 overflow-hidden rounded-full border-2 border-[#111111] bg-[#1a1a1a] first:ml-0 sm:h-8 sm:w-8">
                    {collab.user?.avatar_url ? (
                      <img loading="lazy" src={collab.user.avatar_url} alt={collab.user.name || collab.user.username || "User"} className="w-full h-full object-cover rounded-full" />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center rounded-full bg-[#2a2a2a] text-base font-bold text-[#f5f0de]">
                        {collab.user?.name?.[0]?.toUpperCase() || collab.user?.username?.[0]?.toUpperCase() || "U"}
                      </span>
                    )}
                  </span>
                ))}
                <span className="ml-1 inline-block text-xs font-bold text-[#ffb36b] sm:text-sm">
                  {list.collaborators.length > 1 ? `+${list.collaborators.length}` : "1"}
                </span>
              </button>
          </div>

          {/* List details */}
          {editMode && isOwner && (
            <div className="mt-5 max-w-2xl border-t border-white/15 pt-5 sm:mt-6">
              <h3 className="mb-5 text-lg font-semibold text-[#f5f0de]">Edit list</h3>
              <div className="space-y-5">
                <div>
                  <label htmlFor="edit-list-name" className="mb-2 block text-sm text-white/65">Title</label>
                  <input
                    id="edit-list-name"
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="List name"
                    className="w-full rounded-md border border-white/15 bg-[#111] px-3 py-2.5 text-sm text-[#f5f0de] outline-none transition focus:border-[#ff7a1a]"
                  />
                </div>

                <div>
                  <label htmlFor="edit-list-description" className="mb-2 block text-sm text-white/65">Description</label>
                  <textarea
                    id="edit-list-description"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    placeholder="Add a short description for this list"
                    className="w-full resize-y rounded-md border border-white/15 bg-[#111] px-3 py-2.5 text-sm text-[#f5f0de] outline-none transition focus:border-[#ff7a1a]"
                    rows={2}
                  />
                </div>

                {/* Only the owner decides whether collaborators' list is public. */}
                {isOwner && <fieldset className="border-t border-white/10 pt-4">
                  <legend className="text-sm text-white/65">Visibility</legend>
                  <div className="mt-2 flex flex-wrap gap-x-6 gap-y-3">
                    {(["private", "public"] as const).map((privacy) => (
                      <label key={privacy} className="inline-flex cursor-pointer items-center gap-2 text-sm text-[#f5f0de]">
                        <input
                          type="radio"
                          name="privacy"
                          value={privacy}
                          checked={editPrivacy === privacy}
                          onChange={() => setEditPrivacy(privacy)}
                          className="h-4 w-4 accent-[#ff7a1a]"
                        />
                        {privacy === "private" ? "Private" : "Public"}
                      </label>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-white/45">{editPrivacy === "private" ? "Only you and collaborators can see this list." : "Anyone can discover this list."}</p>
                </fieldset>}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleSaveChanges}
                    disabled={savingChanges || !editName.trim()}
                    className="rounded-md bg-[#ff7a1a] px-4 py-2.5 text-sm font-semibold text-[#0a0a0a] transition hover:bg-[#ff8d3b] disabled:bg-white/10 disabled:text-white/35"
                  >
                    {savingChanges ? "Saving..." : "Save changes"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditMode(false);
                      setEditName(list.name);
                      setEditDescription(list.description || "");
                      setEditPrivacy(list.privacy);
                    }}
                    className="px-2 py-2.5 text-sm text-white/55 transition hover:text-[#f5f0de]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Movie Items Section */}
        <div className="mt-4 sm:mt-6">
          {canEdit && <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-[#f5f0de]">Titles</h2>
            <div className="flex items-center gap-2">
              {orderedSections.length > 0 && <button type="button" aria-pressed={organizeSectionsMode} onClick={() => setOrganizeSectionsMode((current) => !current)} className={`px-2 py-2 text-xs font-semibold transition ${organizeSectionsMode ? "text-[#ffb36b]" : "text-white/55 hover:text-white"}`}>{organizeSectionsMode ? "Done" : "Move titles"}</button>}
              <button type="button" onClick={() => setShowNewSectionForm((current) => !current)} className="inline-flex items-center gap-2 border border-white/15 px-3 py-2 text-xs font-semibold text-white/75 transition hover:border-[#ff7a1a]/50 hover:text-[#f5f0de]">
                <Plus className="h-4 w-4" /> Add section
              </button>
            </div>
          </div>}
          {showNewSectionForm && canEdit && <form className="mb-6 space-y-3 border border-white/10 bg-white/[0.025] p-4" onSubmit={(event) => { event.preventDefault(); void handleCreateSection(); }}>
            <label className="block text-xs font-semibold text-white/60">Section heading
              <input autoFocus maxLength={100} value={newSectionTitle} onChange={(event) => setNewSectionTitle(event.target.value)} placeholder="e.g. Oscar nominees" className="mt-1.5 w-full border border-white/15 bg-[#111] px-3 py-2.5 text-sm text-[#f5f0de] outline-none focus:border-[#ff7a1a]" />
            </label>
            <label className="block text-xs font-semibold text-white/60">Description <span className="font-normal text-white/35">· optional</span>
              <textarea maxLength={500} rows={2} value={newSectionDescription} onChange={(event) => setNewSectionDescription(event.target.value)} placeholder="Add a note about this section" className="mt-1.5 w-full resize-y border border-white/15 bg-[#111] px-3 py-2.5 text-sm text-[#f5f0de] outline-none focus:border-[#ff7a1a]" />
            </label>
            <div className="flex gap-2">
              <button type="submit" disabled={!newSectionTitle.trim() || savingSection} className="inline-flex items-center gap-2 bg-[#ff7a1a] px-4 py-2 text-sm font-semibold text-black disabled:opacity-40">{savingSection ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Create section</button>
              <button type="button" onClick={() => setShowNewSectionForm(false)} className="px-3 py-2 text-sm text-white/55 hover:text-white">Cancel</button>
            </div>
          </form>}
          {reorderMode && viewType === "list" && canEdit && (
            <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">
              <MoveRight className="h-3.5 w-3.5" />
              Use arrows or drag to reorder
            </div>
          )}
          {displayRows.length > 0 ? (
            <div
              className={
                viewType === "list"
                  ? "space-y-2.5 sm:space-y-3"
                  : "grid grid-cols-3 gap-2.5 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5"
              }
            >
              {displayRows.map((row) => {
                if (row.type === "heading") {
                  const section = row.section;
                  const sectionIndex = section ? orderedSections.findIndex((item) => item.id === section.id) : -1;
                  if (section && editingSectionId === section.id) {
                    return <section key={row.key} className="col-span-full border-t border-white/10 pt-4">
                      <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void handleSaveSection(section); }}>
                        <label className="block text-xs font-semibold text-white/60">Section heading
                          <input autoFocus maxLength={100} value={sectionTitleDraft} onChange={(event) => setSectionTitleDraft(event.target.value)} className="mt-1.5 w-full border border-white/15 bg-[#111] px-3 py-2.5 text-sm text-[#f5f0de] outline-none focus:border-[#ff7a1a]" />
                        </label>
                        <label className="block text-xs font-semibold text-white/60">Description <span className="font-normal text-white/35">· optional</span>
                          <textarea maxLength={500} rows={2} value={sectionDescriptionDraft} onChange={(event) => setSectionDescriptionDraft(event.target.value)} className="mt-1.5 w-full resize-y border border-white/15 bg-[#111] px-3 py-2.5 text-sm text-[#f5f0de] outline-none focus:border-[#ff7a1a]" />
                        </label>
                        <div className="flex gap-2">
                          <button type="submit" disabled={!sectionTitleDraft.trim() || savingSectionEdit} className="bg-[#ff7a1a] px-4 py-2 text-sm font-semibold text-black disabled:opacity-40">{savingSectionEdit ? "Saving…" : "Save section"}</button>
                          <button type="button" onClick={() => setEditingSectionId(null)} className="px-3 py-2 text-sm text-white/55 hover:text-white">Cancel</button>
                        </div>
                      </form>
                    </section>;
                  }
                  return <section key={row.key} className="col-span-full border-t border-white/10 pt-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="text-lg font-bold tracking-tight text-[#f5f0de]">{row.title}</h2>
                        {section?.description && <p className="mt-1 max-w-2xl whitespace-pre-wrap text-sm leading-relaxed text-white/50">{section.description}</p>}
                      </div>
                      {section && canEdit && <div className="flex shrink-0 items-center gap-1">
                        <Link href={`/lists/${listId}/add-items?section=${encodeURIComponent(section.id)}`} className="inline-flex items-center gap-1.5 border border-white/10 px-2.5 py-1.5 text-xs font-semibold text-white/70 transition hover:border-[#ff7a1a]/50 hover:text-[#f5f0de]"><Plus className="h-3.5 w-3.5" />Titles</Link>
                        <button type="button" aria-label={`Move ${section.title} up`} disabled={sectionIndex <= 0} onClick={() => void handleMoveSection(section, -1)} className="p-1.5 text-white/45 hover:text-white disabled:opacity-25"><ChevronUp className="h-4 w-4" /></button>
                        <button type="button" aria-label={`Move ${section.title} down`} disabled={sectionIndex === orderedSections.length - 1} onClick={() => void handleMoveSection(section, 1)} className="p-1.5 text-white/45 hover:text-white disabled:opacity-25"><ChevronDown className="h-4 w-4" /></button>
                        <button type="button" aria-label={`Edit ${section.title}`} onClick={() => { setEditingSectionId(section.id); setSectionTitleDraft(section.title); setSectionDescriptionDraft(section.description || ""); }} className="p-1.5 text-white/45 hover:text-[#ffb36b]"><Edit2 className="h-4 w-4" /></button>
                        <button type="button" aria-label={`Delete ${section.title}`} onClick={() => void handleDeleteSection(section)} className="p-1.5 text-white/45 hover:text-red-300"><Trash2 className="h-4 w-4" /></button>
                      </div>}
                    </div>
                    {section && row.items.length === 0 && <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border border-dashed border-white/10 px-4 py-5 text-sm text-white/45">
                      <span>No titles in this section yet.</span>
                      {canEdit && <Link href={`/lists/${listId}/add-items?section=${encodeURIComponent(section.id)}`} className="inline-flex items-center gap-1.5 font-semibold text-[#ffb36b] hover:text-[#ff7a1a]"><Plus className="h-4 w-4" />Add movies or shows</Link>}
                    </div>}
                  </section>;
                }

                const { item, items: groupItems, index: idx } = row;
                const rank = item.position + 1;
                // Get logs for this movie, most recent first
                const posterSrc = item.content.poster_url || null;
                const watchedKey = `${item.content.type || "movie"}-${item.content.id}`;
                const watchedRecord = watchedMovies[watchedKey] || null;
                const userWatched = Boolean(watchedRecord);
                const canReorder = reorderMode && canEdit && viewType === "list";
                const canRemoveItem = editMode && canEdit;
                const isFirst = idx === 0;
                const isLast = idx === groupItems.length - 1;
                return (
                  <div
                    key={item.id}
                    className={
                      viewType === "list"
                        ? `group relative flex items-start gap-3 py-1 ${canRemoveItem ? "pr-20 sm:pr-28" : ""} ${canReorder ? "cursor-grab active:cursor-grabbing" : ""}`
                        : "relative flex flex-col"
                    }
                      draggable={canReorder}
                    onDragStart={canReorder ? e => {
                      e.dataTransfer.setData("text/plain", idx.toString());
                      e.currentTarget.classList.add("opacity-50");
                    } : undefined}
                    onDragEnd={canReorder ? e => {
                      e.currentTarget.classList.remove("opacity-50");
                    } : undefined}
                    onDragOver={canReorder ? e => {
                      e.preventDefault();
                    } : undefined}
                    onDrop={canReorder ? async e => {
                      e.preventDefault();
                      const fromIdx = Number(e.dataTransfer.getData("text/plain"));
                      if (fromIdx === idx) return;
                      await handleReorderItems(fromIdx, idx, groupItems);
                    } : undefined}
                      >
                    {canReorder && (
                      <div className="mt-0.5 flex w-6 shrink-0 flex-col items-center gap-1 text-white/40">
                        <GripVertical className="h-3.5 w-3.5" />
                        <button
                          type="button"
                          aria-label={`Move ${item.content.title} up`}
                          disabled={isFirst}
                          onClick={() => void handleReorderItems(idx, idx - 1, groupItems)}
                          className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-white/10 bg-[#111111] text-white/55 transition hover:border-[#ff7a1a] hover:text-[#ffb36b] disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <ChevronUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Move ${item.content.title} down`}
                          disabled={isLast}
                          onClick={() => void handleReorderItems(idx, idx + 1, groupItems)}
                          className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-white/10 bg-[#111111] text-white/55 transition hover:border-[#ff7a1a] hover:text-[#ffb36b] disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <ChevronDown className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                    {/* Poster */}
                    <Link
                      href={item.content.type === "tv"
                        ? `/tv/${item.content.id}`
                        : `/movie/${item.content.id}`}
                      prefetch={false}
                      className={
                        viewType === "list"
                          ? `relative h-20 w-14 flex-shrink-0 overflow-hidden bg-[#1a1a1a] poster-stack-container sm:h-24 sm:w-16 ${
                              canReorder ? "pointer-events-none" : ""
                            }`
                          : "relative aspect-[3/4] w-full overflow-hidden bg-[#1a1a1a] poster-stack-container sm:aspect-[2/3]"
                      }
                      tabIndex={0}
                    >
                      {posterSrc ? (
                        <img loading="lazy"
                          src={posterSrc}
                          alt={item.content.title}
                          className={`absolute inset-0 h-full w-full object-cover transition-[filter,opacity] duration-300 ${watchedStatusEnabled && userWatched ? "grayscale opacity-55" : ""}`}
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-[#1a1a1a]">
                          <Plus className="h-8 w-8 text-white/35" />
                        </div>
                      )}
                      {isRankedList && (
                        <span className="absolute left-2 top-2 rounded-full bg-[#ff7a1a] px-2 py-1 text-[11px] font-bold text-[#0a0a0a] shadow">
                          {rank}
                        </span>
                      )}
                      </Link>
                      <div className={viewType === "list" ? "min-w-0 flex-1 pt-0.5" : "min-w-0 pt-1"}>
                        {canReorder && (
                          <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/40">
                            <GripVertical className="h-3.5 w-3.5" />
                            Tap arrows or drag
                          </div>
                        )}
                        <p className="line-clamp-2 text-xs font-semibold leading-snug text-[#f5f0de] sm:text-sm">
                          {item.content.title}
                        </p>
                        {organizeSectionsMode && canEdit && orderedSections.length > 0 && <label className="mt-1.5 flex min-w-0 items-center gap-2 text-[10px] font-semibold text-white/45 sm:text-xs">
                          Section
                          <select value={item.section_id || ""} onChange={(event) => void handleMoveItemToSection(item, event.target.value || null)} className="min-w-0 max-w-full border border-white/10 bg-[#111] px-2 py-1 text-[10px] text-white/75 outline-none focus:border-[#ff7a1a] sm:text-xs">
                            <option value="">Other titles</option>
                            {orderedSections.map((section) => <option key={section.id} value={section.id}>{section.title}</option>)}
                          </select>
                        </label>}
                        {viewType === "list" && (
                          <p className="mt-0.5 truncate text-[10px] font-medium text-white/55 sm:text-xs">
                            Added by <span className="font-medium">{item.added_by_user.name}</span>
                          </p>
                        )}
                        {watchedStatusEnabled && (
                          <div className="mt-1">
                            {userWatched ? (
                              <span className="inline-flex rounded-full border border-green-500/20 bg-green-500/10 px-2 py-0.5 text-[10px] font-semibold text-green-200">
                                Watched
                              </span>
                            ) : (
                              <button
                                className="text-[10px] font-semibold text-[#ffb36b] hover:text-[#ff7a1a]"
                                disabled={markingWatched === String(item.content.id)}
                                onClick={async () => {
                                  if (!viewerId) return;
                                  setMarkingWatched(String(item.content.id));
                                  await upsertWatchedMovie(
                                    viewerId,
                                    Number(item.content.id),
                                    item.content.type === "tv" ? "tv" : "movie",
                                    "list"
                                  );
                                  const refreshed = await getUserWatchedMovies(viewerId);
                                  const refreshedMap: Record<string, WatchedMovie> = {};
                                  for (const record of refreshed) {
                                    refreshedMap[`${record.content_type}-${record.content_id}`] = record;
                                  }
                                  setWatchedMovies(refreshedMap);
                                  setMarkingWatched(null);
                                }}
                              >
                                {markingWatched === String(item.content.id) ? "Marking..." : "Mark watched"}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    {canRemoveItem && (
                      <button
                        type="button"
                        aria-label="Delete movie"
                        className={
                          viewType === "list"
                            ? "absolute right-0 top-1 inline-flex items-center gap-1 rounded-full border border-red-400/30 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-200 transition hover:border-red-300/60 hover:bg-red-500/20"
                            : "absolute right-1 top-1 rounded-full bg-[#111111]/90 p-1.5 text-red-200 shadow-sm ring-1 ring-white/10 transition hover:bg-red-500/20 hover:text-red-100"
                        }
                        onClick={() => handleRemoveItem(item.id, item.content.title)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {viewType === "list" && <span>Remove</span>}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
        ) : (
            <div className="py-12 text-center">
              <p className="mb-4 text-white/55">This list is empty</p>
              {(isOwner || isCollaborator) && (
                <button
                  className="mt-4 rounded-lg bg-[#ff7a1a] px-6 py-2 font-medium text-[#0a0a0a] shadow hover:bg-[#ff8d3b]"
                  onClick={() => window.location.href = `/lists/${listId}/add-items`}
                >
                  <Plus className="inline w-4 h-4 mr-2 -mt-1" /> Add Movies
                </button>
              )}
            </div>
          )}
        </div>

        {/* Collaborators Modal, Add Collaborator Modal, Delete List Button, Delete Item Modal, etc. remain unchanged below... */}



        {/* Collaborators Modal */}
        {showCollaboratorsModal && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="flex max-h-96 w-full max-w-md flex-col border border-white/10 bg-[#111111] p-6 text-[#f5f0de] mx-4">
              <h3 className="mb-4 text-xl font-bold text-[#f5f0de]">Collaborators</h3>
              <div className="mb-4 grid grid-cols-1 gap-2">
                {(Array.isArray(list.collaborators) ? list.collaborators : []).map((collaborator, idx) => (
                  <div key={`collab-${idx}`} className="flex min-w-0 items-center gap-2 border border-white/10 bg-white/[0.03] p-2">
                    <Link
                      href={`/profile/${collaborator.user.username}`}
                      onClick={() => setShowCollaboratorsModal(false)}
                      className="flex min-w-0 flex-1 items-center gap-2"
                    >
                      {collaborator.user.avatar_url ? (
                        <img loading="lazy"
                          src={collaborator.user.avatar_url}
                          alt={collaborator.user.name}
                          className="h-8 w-8 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-bold text-[#f5f0de]">
                          {collaborator.user.name?.charAt(0)?.toUpperCase() || "U"}
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-[#f5f0de]">
                          {collaborator.user.name}
                        </span>
                        <span className="block truncate text-xs text-white/55">
                          {collaborator.role === "owner" ? "Owner" : collaborator.status === "pending" ? "Pending" : "Collaborator"}
                        </span>
                      </span>
                    </Link>
                    {isOwner && collaborator.role !== "owner" && (
                      <button
                        type="button"
                        onClick={() => void handleRemoveCollaborator(collaborator.id)}
                        className="shrink-0 rounded-md p-2 text-white/45 transition hover:bg-red-500/10 hover:text-red-300"
                        aria-label={`${collaborator.status === "pending" ? "Cancel invitation to" : "Remove"} ${collaborator.user.name}`}
                        title={collaborator.status === "pending" ? "Cancel invitation" : "Remove collaborator"}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {isOwner && (
                <button
                  onClick={handleOpenAddCollaborator}
                  className="mb-2 flex items-center gap-2 rounded-lg bg-[#ff7a1a] px-4 py-2 font-medium text-[#0a0a0a] transition-colors hover:bg-[#ff8d3b]"
                >
                  <UserPlus className="w-4 h-4" />
                  Add Collaborator
                </button>
              )}
              {!isOwner && isCollaborator && (
                <button
                  type="button"
                  onClick={() => void handleLeaveSharedList()}
                  className="mb-2 flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 font-medium text-[#f5f0de]/75 transition-colors hover:bg-white/5"
                >
                  <UserX className="h-4 w-4" />
                  Leave list
                </button>
              )}
              <button
                onClick={() => setShowCollaboratorsModal(false)}
                className="w-full rounded-lg border border-white/10 px-4 py-2 font-medium text-[#f5f0de] transition-colors hover:bg-white/5"
              >
                Close
              </button>
            </div>
          </div>
        )}

        {/* Add Collaborator Modal (existing) */}
        {showAddCollaborator && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="mx-4 flex max-h-96 w-full max-w-md flex-col border border-white/10 bg-[#111111] p-6 text-[#f5f0de]">
              <h3 className="mb-4 text-xl font-bold text-[#f5f0de]">Add Friends as Collaborators</h3>

              {availableFriends.length > 0 ? (
                <>
                  {/* Search input */}
                  <input
                    type="text"
                    value={collaboratorInput}
                    onChange={(e) => handleFilterFriends(e.target.value)}
                    placeholder="Search friends..."
                    className="field mb-4 w-full px-4 py-2"
                  />

                  {/* Friends list */}
                  <div className="flex-1 overflow-y-auto space-y-2 mb-4">
                    {filteredFriends.length > 0 ? (
                      filteredFriends.map((friend) => (
                        <label
                          key={friend.id}
                          className="flex cursor-pointer items-center gap-3 rounded-lg p-2 hover:bg-white/5"
                        >
                          <input
                            type="checkbox"
                            checked={selectedFriends.some((f) => f.id === friend.id)}
                            onChange={() => handleSelectFriend(friend)}
                            className="h-4 w-4 rounded border-white/20 text-[#ff7a1a] focus:ring-[#ff7a1a]"
                          />
                          <div className="flex-1 min-w-0">
                            <p className="truncate text-sm font-medium text-[#f5f0de]">
                              {friend.name}
                            </p>
                            <p className="text-xs text-white/55">@{friend.username}</p>
                          </div>
                        </label>
                      ))
                    ) : (
                      <p className="py-2 text-sm text-white/55">No matching friends found</p>
                    )}
                  </div>

                  {/* Selected count */}
                  {selectedFriends.length > 0 && (
                    <p className="mb-4 text-sm text-white/55">
                      {selectedFriends.length} friend{selectedFriends.length !== 1 ? "s" : ""} selected
                    </p>
                  )}
                </>
              ) : (
                <p className="mb-4 text-sm text-white/55">
                  You don't have any friends to add. Make some friends first!
                </p>
              )}

              {/* Buttons */}
              <div className="flex gap-3">
                <button
                  onClick={() => setShowAddCollaborator(false)}
                  className="flex-1 rounded-lg border border-white/10 px-4 py-2 font-medium text-[#f5f0de] transition-colors hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAddCollaborators}
                  disabled={selectedFriends.length === 0 || addingCollaborators}
                  className="flex-1 rounded-lg bg-[#ff7a1a] px-4 py-2 font-medium text-[#0a0a0a] transition-colors hover:bg-[#ff8d3b] disabled:bg-white/10 disabled:text-white/35"
                >
                  {addingCollaborators ? "Adding..." : `Add (${selectedFriends.length})`}
                </button>
              </div>
            </div>
          </div>
        )}



        {/* Delete Item Confirmation Modal (existing) */}
        {showDeleteItem && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="mx-4 w-full max-w-sm border border-white/10 bg-[#111111] p-6 text-[#f5f0de]">
              <h3 className="mb-2 text-lg font-bold text-[#f5f0de]">Remove from list?</h3>
              <p className="mb-6 text-white/55">
                Are you sure you want to remove <span className="font-semibold">{showDeleteItem.name}</span> from this list?
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowDeleteItem(null)}
                  className="flex-1 rounded-lg border border-white/10 px-4 py-2 font-medium text-[#f5f0de] transition-colors hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmDeleteItem}
                  className="flex-1 rounded-lg bg-[#ff7a1a] px-4 py-2 font-medium text-[#0a0a0a] transition-colors hover:bg-[#ff8d3b]"
                >
                  Remove
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
