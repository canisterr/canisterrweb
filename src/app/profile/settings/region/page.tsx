"use client";

import { useState } from "react";
import SettingsPageFrame from "@/components/SettingsPageFrame";
import { DISCOVERY_COUNTRIES } from "@/lib/passport-discovery";
import { createClient } from "@/lib/supabase/client";
import { getMovieReleaseDateForRegion } from "@/lib/tmdb-release-dates";
import { invalidateUserLogsCache } from "@/lib/logs";
import { useSettingsUser } from "../settings-shared";
import { SettingLine, SettingsGroup, SettingsMessage } from "../settings-ui";

const selectClass = "w-full max-w-xs rounded-md border border-white/15 bg-[#191919] px-3 py-2 text-sm text-[#f5f0de] outline-none transition focus:border-[#ff7a1a]";

export default function SettingsRegionPage() {
  const { user, loading, settings, updateSection, handleSignOut } = useSettingsUser();
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const selectedCountry = DISCOVERY_COUNTRIES.find((country) => country.code === settings.region.countryCode);

  const chooseCountry = async (countryCode: string) => {
    if (!user) return;
    setSaving(true);
    setMessage("");
    try {
      await updateSection("region", { countryCode });
    } catch {
      setMessage("Could not save your region. Please try again.");
      setSaving(false);
      return;
    }

    try {
      const supabase = createClient();
      const { data: trackedMovies, error: trackedError } = await supabase.from("movie_logs")
        .select("id,content_id,countdown_date")
        .eq("user_id", user.id)
        .eq("content_type", "movie")
        .eq("watch_later", true);
      if (trackedError) throw trackedError;

      let updated = 0;
      let failed = 0;
      for (let index = 0; index < (trackedMovies || []).length; index += 4) {
        const batch = (trackedMovies || []).slice(index, index + 4);
        const results = await Promise.all(batch.map(async (trackedMovie) => {
          try {
            const releaseDate = await getMovieReleaseDateForRegion(Number(trackedMovie.content_id), countryCode);
            const isUpcoming = Boolean(releaseDate && releaseDate > new Date().toISOString().slice(0, 10));
            const { error } = await supabase.from("movie_logs")
              .update({
                release_date_snapshot: releaseDate,
                release_notify: isUpcoming,
                countdown_date: trackedMovie.countdown_date ? (isUpcoming ? releaseDate : null) : null,
                release_reminder_claimed_at: null,
                ...(isUpcoming ? { release_reminded_at: null } : {}),
              })
              .eq("id", trackedMovie.id)
              .eq("user_id", user.id);
            if (error) throw error;
            return true;
          } catch (error) {
            console.error("Could not refresh a tracked movie release date:", trackedMovie.id, error);
            return false;
          }
        }));
        updated += results.filter(Boolean).length;
        failed += results.filter((result) => !result).length;
      }
      invalidateUserLogsCache(user.id);

      setMessage(failed
        ? `Your region is saved. ${updated} tracked movie${updated === 1 ? " date was" : " dates were"} updated; ${failed} could not be refreshed.`
        : `Your region is saved. ${updated ? `${updated} tracked movie${updated === 1 ? " date was" : " dates were"} updated.` : "Movie release dates will use this country when available."}`);
    } catch {
      setMessage("Your region is saved, but existing release reminders could not be refreshed. Try changing the country again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsPageFrame user={user} loading={loading} onSignOut={handleSignOut} title="Region" description="See movie release dates for your country.">
      <SettingsGroup>
        <SettingLine title="Your country" description="Release dates and release reminders use this country when TMDB has a local date." stacked>
          <select
            aria-label="Choose your country for movie release dates"
            className={selectClass}
            value={settings.region.countryCode}
            disabled={saving}
            onChange={(event) => void chooseCountry(event.target.value)}
          >
            <option value="">Choose a country</option>
            {DISCOVERY_COUNTRIES.map((country) => <option key={country.code} value={country.code}>{country.name}</option>)}
          </select>
          <p className="mt-2 max-w-xl text-xs leading-5 text-white/45">
            {saving ? "Saving…" : selectedCountry ? `Showing ${selectedCountry.name} release dates. If one has not been announced there, the movie page will say so.` : "Choose your country to replace the default release date with a local release date."}
          </p>
        </SettingLine>
      </SettingsGroup>
      {message ? <SettingsMessage tone={message.startsWith("Could not") ? "error" : "success"}>{message}</SettingsMessage> : null}
    </SettingsPageFrame>
  );
}
