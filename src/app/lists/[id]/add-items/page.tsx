"use client";
import FilmTitle from "@/components/FilmTitle";

import { useState, useEffect } from "react";
import { useRouter, useParams, useSearchParams } from "next/navigation";
import PageLayout from "@/components/PageLayout";
import { User, ListWithItems, Content } from "@/types";
import { subscribeToSupabaseAuthChanges } from "@/lib/supabase/auth-listener";
import { signOut as authSignOut } from "@/lib/auth";
import { searchMovies } from "@/lib/tmdb";
import { searchShows } from "@/lib/tvmaze";
import { addItemToList, getListWithDetails, syncListCollaboratorIds } from "@/lib/lists";
import { ArrowLeft, Search, Plus, Loader2, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { getUserProfile } from "@/lib/users";

export default function AddItemsToListPage() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const listId = params.id as string;
  const sectionId = searchParams.get("section");

  const [user, setUser] = useState<User | null>(null);
  const [list, setList] = useState<ListWithItems | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Content[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedTab, setSelectedTab] = useState<"movie" | "tv">("movie");
  const [addedItems, setAddedItems] = useState<Set<string>>(new Set());

  useEffect(() => {
    const unsubscribe = subscribeToSupabaseAuthChanges(async (authUser) => {
      if (!authUser) {
        router.push("/auth/login");
        return;
      }

      try {
        // Fetch user
        const userData = await getUserProfile(authUser.id);

        const currentUser: User = {
          id: userData?.id || authUser.id,
          username: userData?.username || "user",
          name: userData?.name || authUser.user_metadata?.name || authUser.user_metadata?.full_name || "User",
          avatar_url: userData?.avatar_url || null,
          created_at: userData.created_at || new Date().toISOString(),
        };

        setUser(currentUser);

        const listData = await getListWithDetails(listId);
        const canAddItems = listData && (
          listData.owner_id === currentUser.id ||
          Boolean(listData.collaborator_ids?.[currentUser.id]) ||
          listData.collaborators.some((collaborator) => collaborator.user_id === currentUser.id)
        );
        if (listData && canAddItems) {
          setList(listData);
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
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, [listId, router]);

  const handleSignOut = async () => {
    try {
      await authSignOut();
      router.push("/auth/login");
    } catch (error) {
      console.error("Sign out error:", error);
    }
  };

  const handleSearch = async (query: string) => {
    if (!query.trim()) {
      setSearchResults([]);
      return;
    }

    try {
      setSearching(true);
      let results: Content[] = [];

      if (selectedTab === "movie") {
        const movies = await searchMovies(query);
        results = movies.map((movie) => ({
          id: movie.id,
          title: movie.title,
          poster_url: movie.poster_path ? `https://image.tmdb.org/t/p/w300${movie.poster_path}` : null,
          backdrop_url: undefined,
          genres: [],
          platforms: [],
          director: movie.director || null,
          release_date: movie.release_date,
          overview: movie.overview,
          runtime: movie.runtime,
          rating: movie.vote_average,
          created_at: new Date().toISOString(),
          type: "movie" as const,
        } as Content));
      } else {
        const shows = await searchShows(query);
        results = shows.map((show) => ({
          id: show.id,
          title: show.name,
          poster_url: show.image?.medium || null,
          genres: [],
          status: show.status || null,
          release_date: show.premiered || null,
          overview: show.summary || null,
          runtime: show.runtime || null,
          rating: show.rating?.average || null,
          created_at: new Date().toISOString(),
          type: "tv" as const,
        } as Content));
      }

      setSearchResults(results);
    } catch (error) {
      console.error("Error searching:", error);
    } finally {
      setSearching(false);
    }
  };

  const handleAddItem = async (content: Content) => {
    if (!user || !list) return;

    try {
      const contentId = content.id;
      const contentType = content.type === "tv" ? "tv" : "movie";

      const targetSectionId = sectionId && list.sections?.some((section) => section.id === sectionId) ? sectionId : null;
      await addItemToList(listId, contentId, contentType, user.id, targetSectionId);

      // Mark as added
      setAddedItems(new Set([...addedItems, `${contentId}-${contentType}`]));
    } catch (error) {
      console.error("Error adding item:", error);
      alert("Failed to add item to list");
    }
  };

  if (loading || !user) {
    return null;
  }

  if (!list) {
    return (
      <PageLayout user={user} onSignOut={handleSignOut} theme="brutalist">
        <div className="p-8 text-center">
          <p className="text-gray-600">List not found</p>
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout user={user} onSignOut={handleSignOut} theme="brutalist">
      <div className="mx-auto max-w-6xl px-4 py-4 text-[#f5f0de] sm:p-8">
        {/* Header */}
        <Link
          href={`/lists/${listId}`}
          className="mb-4 flex items-center gap-2 text-sm font-medium text-[#f5f0de] hover:text-[#f5f0de] sm:mb-6 sm:text-base"
        >
          <ArrowLeft className="h-4 w-4 sm:h-5 sm:w-5" />
          Back to {list.name}
        </Link>

        <h1 className="mb-1 text-2xl font-bold text-[#f5f0de] sm:text-3xl">Add Items to List</h1>
        <p className="mb-6 text-sm text-white/55 sm:mb-8 sm:text-base">Search and add movies or shows {sectionId && list.sections?.some((section) => section.id === sectionId) ? `to ${list.sections.find((section) => section.id === sectionId)?.title}` : "to your list"}</p>

        {/* Search Section */}
        <div className="mb-6 sm:mb-8">
          {/* Tab Selection */}
          <div className="mb-5 flex gap-2 sm:mb-6">
            <button
              onClick={() => {
                setSelectedTab("movie");
                setSearchResults([]);
                setSearchQuery("");
              }}
              className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors sm:px-4 ${
                selectedTab === "movie"
                  ? "bg-[#ff7a1a] text-black"
                  : "bg-white/5 text-[#f5f0de]/75 hover:bg-white/10"
              }`}
            >
              Movies
            </button>
            <button
              onClick={() => {
                setSelectedTab("tv");
                setSearchResults([]);
                setSearchQuery("");
              }}
              className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors sm:px-4 ${
                selectedTab === "tv"
                  ? "bg-[#ff7a1a] text-black"
                  : "bg-white/5 text-[#f5f0de]/75 hover:bg-white/10"
              }`}
            >
              Shows
            </button>
          </div>

          {/* Search Input */}
          <div className="relative mb-5 sm:mb-6">
            <Search className="absolute left-4 top-3 h-4 w-4 text-gray-400 sm:top-3.5 sm:h-5 sm:w-5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                handleSearch(e.target.value);
              }}
              placeholder={`Search ${selectedTab === "movie" ? "movies" : "shows"}...`}
              className="w-full rounded-lg border border-white/10 bg-[#111111] py-3 pl-12 pr-4 text-sm text-[#f5f0de] placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-[#ff7a1a]/30 sm:text-base"
            />
          </div>
        </div>

        {/* Results Grid */}
        {searchResults.length > 0 ? (
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5">
            {searchResults.map((content) => {
              const key = `${content.id}-${content.type || "movie"}`;
              const isAdded = addedItems.has(key);

              return (
                <div
                  key={key}
                  className="overflow-hidden rounded-lg border border-white/10 bg-[#111111] shadow-md transition-shadow hover:shadow-lg"
                >
                  {/* Poster */}
                  <div className="relative aspect-[3/4] overflow-hidden bg-black">
                    {content.poster_url ? (
                      <img loading="lazy"
                        src={content.poster_url}
                        alt={content.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center px-2 text-center text-[10px] font-medium leading-tight text-white/35">
                        No poster
                      </div>
                    )}
                    {isAdded && (
                      <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                        <CheckCircle2 className="w-8 h-8 text-green-400" />
                      </div>
                    )}
                  </div>

                  {/* Content Info */}
                  <div className="p-2.5 sm:p-3">
                    <h3 className="mb-1.5 line-clamp-2 text-[11px] font-semibold text-[#f5f0de] sm:mb-2 sm:text-sm">
                      <FilmTitle title={content.title} contentId={content.id} mediaType={content.type} />
                    </h3>
                    <p className="mb-2 text-[10px] text-white/55 sm:mb-3 sm:text-xs">
                      {content.release_date
                        ? new Date(content.release_date).getFullYear()
                        : "N/A"}
                    </p>

                    {/* Add Button */}
                    <button
                      onClick={() => handleAddItem(content)}
                      disabled={isAdded}
                      className={`flex w-full items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium transition-colors sm:py-2 sm:text-sm ${
                        isAdded
                          ? "cursor-not-allowed bg-white/10 text-white/55"
                          : "bg-[#ff7a1a] text-black hover:bg-[#ff8d3b] active:bg-[#ff6a0f]"
                      }`}
                    >
                      {isAdded ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          Added
                        </>
                      ) : (
                        <>
                          <Plus className="w-4 h-4" />
                          Add
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : searchQuery ? (
          <div className="py-10 text-center sm:py-12">
            {searching ? (
              <>
                <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-[#f5f0de] sm:h-8 sm:w-8" />
                <p className="text-sm text-gray-600 sm:text-base">Searching...</p>
              </>
            ) : (
              <>
                <Search className="mx-auto mb-3 h-7 w-7 text-gray-400 sm:h-8 sm:w-8" />
                <p className="text-sm text-gray-600 sm:text-base">
                  No {selectedTab === "movie" ? "movies" : "shows"} found matching "{searchQuery}"
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 py-10 text-center sm:py-12">
            <Search className="mx-auto mb-3 h-7 w-7 text-gray-400 sm:h-8 sm:w-8" />
            <p className="text-sm text-gray-600 sm:text-base">
              Start typing to search for {selectedTab === "movie" ? "movies" : "shows"}
            </p>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
