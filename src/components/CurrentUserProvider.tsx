"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { ensureCurrentUserProfile } from "@/lib/auth";
import type { User } from "@/types";
import { DEFAULT_SETTINGS, mergeSettings, type SettingsData } from "@/lib/settings";
import { normalizeUserRecord } from "@/lib/users";
import { getUsernameValidationError } from "@/lib/username-utils";
import { createInFlightRequests } from "@/lib/in-flight-requests";

type CurrentUserContextValue = {
  user: User | null;
  settings: SettingsData;
  loading: boolean;
  setCurrentSettings: (nextSettings: SettingsData) => void;
};

const CurrentUserContext = createContext<CurrentUserContextValue | null>(null);
const USER_CACHE_PREFIX = "canisterr_current_user";

type CachedCurrentUser = {
  user: User;
  settings: SettingsData;
};

function readCachedCurrentUser(userId: string): CachedCurrentUser | null {
  try {
    const raw = window.localStorage.getItem(`${USER_CACHE_PREFIX}:${userId}`);
    if (!raw) return null;

    const cached = JSON.parse(raw) as CachedCurrentUser;
    return cached?.user?.id === userId ? cached : null;
  } catch {
    return null;
  }
}

function writeCachedCurrentUser(userId: string, value: CachedCurrentUser) {
  try {
    window.localStorage.setItem(`${USER_CACHE_PREFIX}:${userId}`, JSON.stringify(value));
  } catch {
    // A fresh network snapshot still works when storage is unavailable.
  }
}

function buildFallbackUser(authUser: {
  id: string;
  user_metadata: Record<string, unknown>;
  email?: string | null;
}): User {
  return normalizeUserRecord(authUser.id, {
    id: authUser.id,
    username: typeof authUser.user_metadata.username === "string" ? authUser.user_metadata.username : undefined,
    name: (typeof authUser.user_metadata.name === "string" ? authUser.user_metadata.name : null)
      || (typeof authUser.user_metadata.full_name === "string" ? authUser.user_metadata.full_name : null)
      || authUser.email?.split("@")[0] || "User",
    avatar_url: (typeof authUser.user_metadata.avatar_url === "string" ? authUser.user_metadata.avatar_url : null)
      || (typeof authUser.user_metadata.picture === "string" ? authUser.user_metadata.picture : null),
    created_at: new Date().toISOString(),
  });
}

export function CurrentUserProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<SettingsData>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);

  const setCurrentSettings = useCallback((nextSettings: SettingsData) => {
    setSettings(nextSettings);

    if (typeof window === "undefined" || !user) return;

    writeCachedCurrentUser(user.id, {
      user,
      settings: nextSettings,
    });
  }, [user]);

  useEffect(() => {
    let authVersion = 0;
    let activeUserId: string | null = null;
    const supabase = createClient();
    const readProfile = async (id: string) => await supabase.from("users").select("*").eq("id", id).maybeSingle();
    const profileRequests = createInFlightRequests<string, Awaited<ReturnType<typeof readProfile>>>();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const authUser = session?.user || null;
      const currentVersion = ++authVersion;
      activeUserId = authUser?.id || null;
      if (!authUser) {
        setUser(null);
        setSettings(DEFAULT_SETTINGS);
        setLoading(false);
        return;
      }

      const fallbackUser = buildFallbackUser(authUser);
      const cached = readCachedCurrentUser(authUser.id);

      setUser(cached?.user || fallbackUser);
      setSettings(mergeSettings(cached?.settings));
      setLoading(false);

      queueMicrotask(() => {
        void (async () => {
          try {
            const { data, error } = await profileRequests(`${authUser.id}:${session?.access_token}`, () => readProfile(authUser.id), event === "USER_UPDATED");
            if (currentVersion !== authVersion || activeUserId !== authUser.id) return;
            if (error) throw error;
            const userData = data || await ensureCurrentUserProfile(authUser);
            if (currentVersion !== authVersion || activeUserId !== authUser.id) return;
            const hasUsername = typeof userData.username === "string" && !getUsernameValidationError(userData.username);
            if (!hasUsername) {
              setUser(null);
              setSettings(DEFAULT_SETTINGS);
              if (window.location.pathname !== "/auth/complete-profile") {
                const currentPath = `${window.location.pathname}${window.location.search}`;
                const redirect = currentPath.startsWith("/auth/") ? "" : `?redirect=${encodeURIComponent(currentPath)}`;
                window.location.replace(`/auth/complete-profile${redirect}`);
              }
              return;
            }

            const nextSettings = mergeSettings(userData.settings);
            const normalizedUser = normalizeUserRecord(authUser.id, {
              ...userData,
              id: authUser.id,
              username: userData.username,
              name: userData.name || fallbackUser.name,
              avatar_url: userData.avatar_url || fallbackUser.avatar_url || null,
              created_at: userData.created_at || authUser.created_at || new Date().toISOString(),
            });
            const nextUser: User = {
              ...normalizedUser,
              bio: userData.bio || "",
              display_list_id: userData.display_list_id || undefined,
              mood_tags: userData.mood_tags || [],
              mood_tags_updated_at: userData.mood_tags_updated_at || undefined,
            };

            if (currentVersion !== authVersion || activeUserId !== authUser.id) return;
            setSettings(nextSettings);
            setUser(nextUser);
            writeCachedCurrentUser(authUser.id, { user: nextUser, settings: nextSettings });
          } catch {
            if (currentVersion === authVersion && activeUserId === authUser.id && !cached) {
              setSettings(DEFAULT_SETTINGS);
              setUser(fallbackUser);
            }
          }
        })();
      });
    });

    return () => subscription.unsubscribe();
  }, []);

  const value = useMemo(
    () => ({
      user,
      settings,
      loading,
      setCurrentSettings,
    }),
    [user, settings, loading, setCurrentSettings]
  );

  return <CurrentUserContext.Provider value={value}>{children}</CurrentUserContext.Provider>;
}

export function useCurrentUser() {
  const context = useContext(CurrentUserContext);
  if (!context) {
    throw new Error("useCurrentUser must be used within a CurrentUserProvider");
  }

  return context;
}
