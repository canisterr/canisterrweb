import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = createAdminClient();
  const { data: { user }, error: authError } = await admin.auth.getUser(token);
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const [{ data: profiles, error: profilesError }, { data: followRows, error: followsError }] = await Promise.all([
      admin.from("users").select("id,settings").limit(2000),
      admin.from("follows").select("following_id").eq("follower_id", user.id).eq("status", "accepted"),
    ]);
    if (profilesError) throw profilesError;
    if (followsError) throw followsError;
    const followedIds = new Set((followRows || []).map((row) => row.following_id));
    const visibleIds = (profiles || []).flatMap((profile) => {
      const settings = profile.settings && typeof profile.settings === "object" ? profile.settings as Record<string, any> : {};
      const privacy = settings.privacy || {};
      const social = settings.social || {};
      const visibility = privacy.profileVisibility || "public";
      const visible = profile.id === user.id || visibility === "public" || (visibility === "followers" && followedIds.has(profile.id));
      return visible && social.showSharedMovies !== false ? [profile.id] : [];
    });
    if (!visibleIds.includes(user.id)) visibleIds.push(user.id);
    const { data: signatures, error: signaturesError } = await admin.from("taste_signatures").select("user_id,signature").in("user_id", visibleIds);
    if (signaturesError) throw signaturesError;
    return NextResponse.json(Object.fromEntries((signatures || []).map((row) => [row.user_id, row.signature])), { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Taste matches are temporarily unavailable." }, { status: 503 });
  }
}
