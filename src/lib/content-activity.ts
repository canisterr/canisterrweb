"use client";

import { createClient } from "@/lib/supabase/client";
import type { MovieLog, User } from "@/types";

export type ContentActivityLog = MovieLog & {
  user: User;
};

export type ContentActivityPayload = {
  logs: ContentActivityLog[];
  stats: {
    bad: number;
    average: number;
    good: number;
    masterpiece: number;
    total: number;
    totalLogs: number;
    totalWatched: number;
  };
};

const inFlight = new Map<string, Promise<ContentActivityPayload>>();

export async function fetchContentActivity(
  contentId: number,
  contentType: "movie" | "tv",
  options: { fresh?: boolean } = {}
): Promise<ContentActivityPayload> {
  const { data: { session } } = await createClient().auth.getSession();
  const token = session?.access_token;
  // Coalesce concurrent reads for this exact session only. Settled responses
  // are discarded so privacy changes and edits are checked again on each visit.
  const key = JSON.stringify([contentType, contentId, token || null]);
  if (!options.fresh) {
    const pending = inFlight.get(key);
    if (pending) return pending;
  }
  const request = (async () => {
    const response = await fetch(`/api/content-activity?contentId=${contentId}&contentType=${contentType}`, {
      cache: "no-store",
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });

    if (!response.ok) throw new Error(`Failed to fetch content activity (${response.status})`);
    return (await response.json()) as ContentActivityPayload;
  })();
  inFlight.set(key, request);

  try { return await request; } finally {
    if (inFlight.get(key) === request) inFlight.delete(key);
  }
}
