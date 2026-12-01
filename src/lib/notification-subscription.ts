import { createClient } from "@/lib/supabase/client";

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
    const refresh = async () => {
      try {
        const { data, error } = await supabase.from("notifications").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(100);
        if (error) throw error;
        current.value = data || [];
        current.hasValue = true;
        for (const item of current.subscribers) item.onValue(current.value);
      } catch (error) {
        for (const item of current.subscribers) item.onError?.(error instanceof Error ? error : new Error(String(error)));
      }
    };
    const channel = supabase.channel(`notifications:${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, () => {
        if (refreshTimer) clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => void refresh(), 120);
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
