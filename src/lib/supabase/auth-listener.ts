"use client";

import { createClient } from "@/lib/supabase/client";
import type { User as SupabaseUser } from "@supabase/supabase-js";

/** Subscribe to Supabase Auth session changes and return the signed-in Supabase user. */
export function subscribeToSupabaseAuthChanges(listener: (user: SupabaseUser | null) => void): () => void {
  const { data: { subscription } } = createClient().auth.onAuthStateChange((_event, session) => {
    listener(session?.user || null);
  });
  return () => subscription.unsubscribe();
}
