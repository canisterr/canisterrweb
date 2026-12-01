import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchTmdb } from "@/lib/tmdb-transport";
import { getMovieReleaseDateForRegion } from "@/lib/tmdb-release-dates";
import { sendWebPushToUser } from "@/lib/web-push-server";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const db = createAdminClient();
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const staleClaim = new Date(now.getTime() - 10 * 60_000).toISOString();
  try {
    const { data: due, error } = await db.from("movie_logs")
      .select("id,user_id,content_id,release_date_snapshot,title_snapshot")
      .eq("content_type", "movie").eq("watch_later", true).eq("release_notify", true)
      .lte("release_date_snapshot", today).is("release_reminded_at", null)
      .or(`release_reminder_claimed_at.is.null,release_reminder_claimed_at.lt.${staleClaim}`).limit(500);
    if (error) throw error;
    const userIds = [...new Set((due || []).map((log) => log.user_id).filter(Boolean))];
    const { data: users, error: usersError } = userIds.length
      ? await db.from("users").select("id,settings").in("id", userIds)
      : { data: [], error: null };
    if (usersError) throw usersError;
    const regionByUserId = new Map<string, string>((users || []).map((row): [string, string] => [
      row.id,
      typeof row.settings?.region?.countryCode === "string" && /^[A-Z]{2}$/.test(row.settings.region.countryCode)
        ? row.settings.region.countryCode
        : "",
    ]));
    let sent = 0;
    for (const log of due || []) {
      const claimedAt = new Date().toISOString();
      const { data: claim, error: claimError } = await db.from("movie_logs").update({ release_reminder_claimed_at: claimedAt })
        .eq("id", log.id).is("release_reminded_at", null)
        .or(`release_reminder_claimed_at.is.null,release_reminder_claimed_at.lt.${staleClaim}`).select("id,user_id,content_id,release_date_snapshot,title_snapshot").maybeSingle();
      if (claimError) throw claimError;
      if (!claim) continue;
      try {
        const movieId = Number(claim.content_id);
        const countryCode = regionByUserId.get(claim.user_id) || "";
        let currentReleaseDate: string | null = null;
        if (countryCode) {
          currentReleaseDate = await getMovieReleaseDateForRegion(movieId, countryCode);
          if (!currentReleaseDate) {
            await db.from("movie_logs").update({ release_reminder_claimed_at: null }).eq("id", claim.id);
            continue;
          }
        } else {
          const movieResponse = await fetchTmdb(`movie/${movieId}`, undefined, { cache: "no-store" });
          if (movieResponse.ok) {
            const currentMovie = await movieResponse.json() as { release_date?: string };
            currentReleaseDate = currentMovie.release_date || null;
          }
        }
        if (currentReleaseDate && /^\d{4}-\d{2}-\d{2}$/.test(currentReleaseDate) && currentReleaseDate > today) {
          await db.from("movie_logs").update({ release_date_snapshot: currentReleaseDate, release_reminder_claimed_at: null }).eq("id", claim.id);
          continue;
        }
        const title = claim.title_snapshot?.trim() || "A tracked movie";
        const notificationId = `release-${claim.id}`;
        const { error: notificationError } = await db.from("notifications").upsert({
          id: notificationId,
          user_id: claim.user_id,
          from_user_id: null,
          type: "release_reminder",
          data: { contentId: movieId, contentType: "movie", title },
          created_at: claimedAt,
        }, { onConflict: "id" });
        if (notificationError) throw notificationError;
        await sendWebPushToUser(claim.user_id, { title: `${title} is out today`, body: "The movie you tracked has reached its release date.", url: `/movie/${movieId}`, tag: notificationId, type: "release_reminder" });
        const { error: finishError } = await db.from("movie_logs").update({ release_reminded_at: claimedAt, release_reminder_claimed_at: null }).eq("id", claim.id);
        if (finishError) throw finishError;
        sent += 1;
      } catch (itemError) {
        await db.from("movie_logs").update({ release_reminder_claimed_at: null }).eq("id", claim.id);
        console.error("Release reminder failed:", claim.id, itemError);
      }
    }
    return NextResponse.json({ checked: due?.length || 0, sent });
  } catch (error) {
    console.error("Release reminder cron failed:", error);
    return NextResponse.json({ error: "Release reminder check failed." }, { status: 500 });
  }
}
