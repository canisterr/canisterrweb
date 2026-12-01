import { createClient } from "@/lib/supabase/client";

const pending = new Map<string, ReturnType<typeof setTimeout>>();

export function scheduleHonoursRecalculation(userId: string): void {
  if (typeof window === "undefined") return;
  const existing = pending.get(userId);
  if (existing) clearTimeout(existing);
  pending.set(userId, setTimeout(() => {
    pending.delete(userId);
    void createClient().auth.getSession().then(({ data: { session } }) => {
      if (!session || session.user.id !== userId) return null;
      return fetch("/api/honours", {
      method: "POST",
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    }).then((response) => {
      if (!response) return;
      if (!response.ok) throw new Error(`Honours update failed (${response.status})`);
    }).catch((error) => console.warn("Could not refresh Canisterr Honours:", error));
  }, 1000));
}

export function scheduleAcceptedFollowHonoursRecalculation(followId: string): void {
  if (typeof window === "undefined") return;
  void createClient().auth.getSession().then(({ data: { session } }) => {
    if (!session) return null;
    return fetch("/api/honours", {
    method: "POST",
    headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ acceptedFollowId: followId }),
  });
  }).then((response) => {
    if (!response) return;
    if (!response.ok) throw new Error(`Honours update failed (${response.status})`);
  }).catch((error) => console.warn("Could not refresh Canisterr Honours after follow acceptance:", error));
}
