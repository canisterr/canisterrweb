import { createClient } from "@/lib/supabase/client";
import { createInFlightRequests } from "@/lib/in-flight-requests";

type Subscriber = {
  onValue: (value: unknown | null) => void;
  onError?: (error: Error) => void;
};
type SharedSubscription = {
  subscribers: Set<Subscriber>;
  unsubscribe: (() => void) | null;
  value: unknown | null;
  hasValue: boolean;
};
const subscriptions = new Map<string, SharedSubscription>();

function normalizeNotificationError(value: unknown): Error {
  if (value instanceof Error) return value;

  if (value && typeof value === "object") {
    const details = value as Record<string, unknown>;
    const parts = [
      typeof details.message === "string" ? details.message : "",
      typeof details.code === "string" ? `code: ${details.code}` : "",
      typeof details.details === "string" ? details.details : "",
      typeof details.hint === "string" ? `hint: ${details.hint}` : "",
    ].filter(Boolean);
    if (parts.length) return new Error(parts.join(" — "), { cause: value });

    try {
      return new Error(JSON.stringify(value), { cause: value });
    } catch {
      return new Error("Unknown notification subscription error", { cause: value });
    }
  }

  return new Error(typeof value === "string" ? value : String(value));
}

/** One Supabase Realtime channel is shared by the bell and notifications page. */
export function subscribeToUserNotifications(userId: string, onValueChange: Subscriber["onValue"], onError?: Subscriber["onError"]) {
  let shared = subscriptions.get(userId);
  if (!shared) {
    shared = { subscribers: new Set(), unsubscribe: null, value: null, hasValue: false };
    subscriptions.set(userId, shared);
  }
  const current = shared;
  const subscriber: Subscriber = { onValue: onValueChange, onError };
  current.subscribers.add(subscriber);
  if (current.hasValue) onValueChange(current.value);

  if (!current.unsubscribe) {
    const supabase = createClient();
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let disposed = false;
    let authVersion = 0;
    const requests = createInFlightRequests<number, void>();
    const refresh = (fresh = false) => {
      const version = authVersion;
      return requests(version, async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (disposed || version !== authVersion) return;
        if (sessionError) throw sessionError;
        // A cached profile can outlive its auth session during startup or sign-out.
        if (!session?.access_token || session.user.id !== userId) return;
        const { data, error } = await supabase.from("notifications").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(100);
        if (disposed || version !== authVersion) return;
        if (error) throw error;
        current.value = data || [];
        current.hasValue = true;
        for (const item of current.subscribers) item.onValue(current.value);
      } catch (error) {
        if (disposed || version !== authVersion) return;
        const normalizedError = normalizeNotificationError(error);
        for (const item of current.subscribers) item.onError?.(normalizedError);
      }
      }, fresh);
    };
    const { data: { subscription: authSubscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      authVersion += 1;
      if (refreshTimer) clearTimeout(refreshTimer);
      if (session?.user.id === userId) {
        // Run outside the auth callback so getSession can acquire its auth lock.
        refreshTimer = setTimeout(() => void refresh(), 0);
      } else {
        current.value = [];
        current.hasValue = true;
        for (const item of current.subscribers) item.onValue(current.value);
      }
    });
    const onVisible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    void refresh();
    const channel = supabase.channel(`notifications:${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, () => {
        if (refreshTimer) clearTimeout(refreshTimer);
        // A database change may have happened after an in-flight read's snapshot.
        refreshTimer = setTimeout(() => void refresh(true), 120);
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          if (pollTimer) clearInterval(pollTimer);
          pollTimer = undefined;
          void refresh();
        }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          // Keep notifications available during Realtime outages. A failed WebSocket
          // should not clear the inbox or surface as an app-level console error.
          if (!pollTimer) {
            void refresh();
            pollTimer = setInterval(() => void refresh(), 30_000);
          }
        }
      });
    current.unsubscribe = () => {
      disposed = true;
      authSubscription.unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
      if (refreshTimer) clearTimeout(refreshTimer);
      if (pollTimer) clearInterval(pollTimer);
      void supabase.removeChannel(channel);
    };
  }

  return () => {
    current.subscribers.delete(subscriber);
    if (current.subscribers.size === 0) {
      current.unsubscribe?.();
      subscriptions.delete(userId);
    }
  };
}
