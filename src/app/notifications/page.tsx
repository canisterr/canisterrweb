"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { subscribeToSupabaseAuthChanges } from "@/lib/supabase/auth-listener";
import { Bell, Check, Settings, Trash2 } from "lucide-react";
import PageLayout from "@/components/PageLayout";
import RouteLoadingSkeleton from "@/components/RouteLoadingSkeleton";
import { subscribeToUserNotifications } from "@/lib/notification-subscription";
import { signOut as authSignOut } from "@/lib/auth";
import type { User } from "@/types";
import { getUserProfile } from "@/lib/users";
import { respondToListInvitation } from "@/lib/lists";
import {
  clearAllNotifications,
  clearSelectedNotifications,
  formatNotificationDate,
  notificationHref,
  notificationText,
  parseNotificationItems,
  followBackUser,
  sortNotificationItems,
  type NotificationItem,
} from "@/lib/notifications";

function avatarFallback(name?: string): string {
  return name?.charAt(0)?.toUpperCase() || "N";
}

type NotificationFilter = "all" | "requests" | "shares" | "logs" | "releases";

function getNotificationFilter(note: NotificationItem): Exclude<NotificationFilter, "all"> {
  if (note.type === "release_reminder") return "releases";
  if (note.type === "follow_request" || note.type === "collaboration_request") return "requests";
  if (note.type === "share_reply" || note.type === "share_received") return "shares";
  if (note.type === "log_created") return "logs";
  return "logs";
}

export default function NotificationsPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState<NotificationFilter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    let unsubscribeNotifications: (() => void) | null = null;

    const unsubscribe = subscribeToSupabaseAuthChanges(async (authUser) => {
      if (!authUser) {
        router.push("/auth/login");
        return;
      }

      try {
        const currentUser: User = await getUserProfile(authUser.id);

        setUser(currentUser);

        unsubscribeNotifications = subscribeToUserNotifications(
          currentUser.id,
          (value) => {
            if (!value) {
              setNotifications([]);
              return;
            }

            setNotifications(sortNotificationItems(parseNotificationItems(value)));
          },
          (error) => {
            console.error("Notifications page listener failed:", error);
            setNotifications([]);
            setLoading(false);
          }
        );

        setLoading(false);
      } catch (error) {
        console.error("Error loading notifications page:", error);
        setLoading(false);
      }
    });

    return () => {
      unsubscribeNotifications?.();
      unsubscribe();
    };
  }, [router]);

  const filteredNotifications = useMemo(
    () =>
      activeFilter === "all"
        ? notifications
        : notifications.filter((note) => getNotificationFilter(note) === activeFilter),
    [activeFilter, notifications]
  );

  const handleDelete = async (noteId: string) => {
    if (!user) return;

    const deletedNotification = notifications.find((note) => note.id === noteId);
    setActionError("");
    setBusyId(noteId);
    setNotifications((current) => current.filter((note) => note.id !== noteId));
    try {
      await clearSelectedNotifications(user.id, [noteId]);
    } catch (error) {
      console.error("Error deleting notification:", error);
      if (deletedNotification) {
        setNotifications((current) => sortNotificationItems([...current, deletedNotification]));
      }
      setActionError("Could not delete that notification. Please try again.");
    } finally {
      setBusyId(null);
    }
  };

  const handleClearAll = async () => {
    if (!user) return;
    try {
      await clearAllNotifications(user.id);
    } catch (error) {
      console.error("Error clearing notifications:", error);
    }
  };

  const handleFollowBack = async (note: NotificationItem) => {
    if (!user || !note.fromUser) return;

    setBusyId(note.id);
    try {
      await followBackUser(user, note.fromUser);
      setNotifications((prev) =>
        prev.map((item) =>
          item.id === note.id ? { ...item, followedBack: true, followRequestState: "accepted" } : item
        )
      );
    } catch (error) {
      console.error("Error following back from notification:", error);
    } finally {
      setBusyId(null);
    }
  };

  const handleListInvitation = async (note: NotificationItem, accept: boolean) => {
    if (!user || !note.listId) return;
    setBusyId(note.id);
    try {
      await respondToListInvitation(note.listId, accept);
      await clearSelectedNotifications(user.id, [note.id]);
      setNotifications((previous) => previous.filter((item) => item.id !== note.id));
    } catch (error) {
      console.error("Could not respond to list invitation:", error);
    } finally {
      setBusyId(null);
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

  if (loading || !user) {
    return <RouteLoadingSkeleton title="Notifications" description="Loading notifications" />;
  }

  return (
    <PageLayout user={user} onSignOut={handleSignOut} theme="brutalist">
      <div className="mx-auto min-h-[calc(100dvh-5rem)] max-w-2xl border-x border-white/[0.08] px-4 sm:px-6">
        <header className="sticky top-0 z-20 -mx-4 flex items-center justify-between border-b border-white/[0.08] bg-[#090909]/95 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="min-w-0">
              <h1 className="truncate text-lg font-extrabold tracking-tight text-[#f5f0de]">Notifications</h1>
              <p className="text-xs text-[#f5f0de]/45">{notifications.length} updates</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-4">
            <button
              type="button"
              onClick={handleClearAll}
              className="text-xs font-semibold text-[#f5f0de]/55 transition hover:text-[#ff9b52]"
            >
              Clear all
            </button>
            <Link
              href="/profile/settings/notifications"
              aria-label="Notification settings"
              title="Notification settings"
              className="rounded-full p-2 text-[#f5f0de]/55 transition hover:bg-white/[0.06] hover:text-[#f5f0de]"
            >
              <Settings className="h-4 w-4" />
            </Link>
          </div>
        </header>

        <div className="-mx-4 flex w-full flex-nowrap snap-x gap-1 overflow-x-auto border-b border-white/[0.08] px-4 py-2 [scrollbar-width:none] sm:-mx-6 sm:px-6 [&::-webkit-scrollbar]:hidden">
          {([
            ["all", "All"],
            ["requests", "Requests"],
            ["shares", "Shares"],
            ["logs", "Logs"],
            ["releases", "Releases"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setActiveFilter(value)}
              className={`shrink-0 snap-start whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold transition ${
                activeFilter === value
                  ? "bg-[#ff7a1a] text-black"
                  : "text-[#f5f0de]/55 hover:bg-white/[0.06] hover:text-[#f5f0de]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="-mx-4 divide-y divide-white/[0.08] sm:-mx-6">
          {actionError && (
            <p role="alert" className="border-b border-red-400/20 bg-red-400/[0.06] px-4 py-3 text-sm text-red-200 sm:px-6">
              {actionError}
            </p>
          )}
          {filteredNotifications.length === 0 ? (
            <p className="px-4 py-14 text-center text-sm text-[#f5f0de]/50 sm:px-6">You’re all caught up.</p>
          ) : (
            filteredNotifications.map((note) => {
              const avatar = note.type === "release_reminder" ? (
                <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center border border-[#ff7a1a]/35 bg-[#ff7a1a]/10 text-[#ff9b52]">
                  <Bell className="h-5 w-5" aria-hidden="true" />
                </div>
              ) : note.fromUser?.avatar_url ? (
                <img loading="lazy"
                  src={note.fromUser.avatar_url}
                  alt={note.fromUser.name}
                  className="h-11 w-11 flex-shrink-0 rounded-full object-cover ring-1 ring-white/10"
                />
              ) : (
                <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full border border-white/15 bg-[#f5f0de] text-sm font-black text-black">
                  {avatarFallback(note.fromUser?.name)}
                </div>
              );

              return (
                <article key={note.id} className="group relative flex gap-3 px-4 py-4 transition hover:bg-white/[0.025] sm:px-6">
                  <Link href={notificationHref(note)} aria-label={`Open notification from ${note.fromUser?.name || "Canisterr"}`} className="absolute inset-0 z-0" />
                  <div className="relative z-[1] pointer-events-none">{avatar}</div>
                  <div className="relative z-[1] min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm leading-5 text-[#f5f0de]/75">
                          <span className="font-bold text-[#f5f0de]">{note.type === "release_reminder" ? "Release reminder" : note.type === "moderation_warning" ? "Account warning" : note.fromUser?.name || "Someone"}</span>
                          <span> {notificationText(note)}</span>
                        </p>
                        <p className="mt-1 text-xs text-[#f5f0de]/40">{formatNotificationDate(note.createdAt, true)}</p>
                      </div>
                      <button
                        type="button"
                        aria-label="Delete notification"
                        onClick={() => void handleDelete(note.id)}
                        disabled={busyId === note.id}
                        className="relative z-20 -mr-2 -mt-2 rounded-full p-2 text-[#f5f0de]/50 opacity-100 transition hover:bg-white/[0.07] hover:text-[#f5f0de] disabled:opacity-40 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                        onPointerDown={(event) => event.stopPropagation()}
                        onKeyDown={(event) => event.stopPropagation()}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    {note.type === "collaboration_request" && note.listId && (
                      <Link href={notificationHref(note)} className="relative z-10 mt-2 inline-flex text-sm font-semibold text-[#ff9b52] hover:text-[#ff7a1a]">
                        Open list
                      </Link>
                    )}

                  {note.type === "follow_request" && (
                    <div className="relative z-10 mt-3 flex flex-wrap items-center gap-2">
                      {note.followedBack ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ff7a1a]/12 px-3 py-1.5 text-xs font-semibold text-[#ff9b52]">
                          <Check className="h-3.5 w-3.5" />
                          Following back
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleFollowBack(note)}
                            disabled={busyId === note.id}
                            className="inline-flex items-center justify-center rounded-full bg-[#f5f0de] px-4 py-2 text-xs font-bold text-black transition hover:bg-white disabled:opacity-50"
                          >
                            Follow
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {note.type === "collaboration_request" && note.listId && (
                    <div className="relative z-10 mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleListInvitation(note, true)}
                        disabled={busyId === note.id}
                        className="inline-flex items-center justify-center rounded-full bg-[#f5f0de] px-4 py-2 text-xs font-bold text-black transition hover:bg-white disabled:opacity-50"
                      >
                        Accept list
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleListInvitation(note, false)}
                        disabled={busyId === note.id}
                        className="inline-flex items-center justify-center rounded-full border border-white/15 px-4 py-2 text-xs font-semibold text-[#f5f0de]/75 transition hover:bg-white/[0.06] hover:text-[#f5f0de] disabled:opacity-50"
                      >
                        Decline
                      </button>
                    </div>
                  )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </PageLayout>
  );
}
