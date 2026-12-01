"use client";

import { useEffect, useState } from "react";
import { subscribeToSupabaseAuthChanges } from "@/lib/supabase/auth-listener";
import { getUserProfile } from "@/lib/users";
import RouteLoadingSkeleton from "@/components/RouteLoadingSkeleton";

export default function ProfileRedirectPage() {
  const [loading, setLoading] = useState(true);

  const hardRedirect = (path: string) => {
    if (typeof window !== "undefined") {
      window.location.assign(path);
    }
  };

  useEffect(() => {
    const unsubscribe = subscribeToSupabaseAuthChanges(async (user) => {
      if (!user) {
        hardRedirect("/auth/login");
        return;
      }

      try {
        const userData = await getUserProfile(user.id);
        const username = userData?.username || user.email?.split("@")[0] || user.id;
        hardRedirect(`/profile/${username}`);
      } catch (error) {
        console.error("Error redirecting to profile:", error);
        hardRedirect("/");
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  return loading ? <RouteLoadingSkeleton title="Profile" description="Opening your profile" /> : null;
}
