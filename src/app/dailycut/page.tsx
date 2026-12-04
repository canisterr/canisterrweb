import type { Metadata } from "next";
import { createAdminClient } from "@/lib/supabase/admin";
import { getIstDate, type DailyCutEdition } from "@/lib/daily-cut-core";
import { createDailyCutMockEdition } from "@/lib/daily-cut-mock";
import DailyCutView from "./daily-cut-view";

export const metadata: Metadata = { title: "The Daily Cut", description: "Your daily dose of cinema." };
export const revalidate = 300;

export default async function DailyCutPage() {
  const today = getIstDate();
  let edition: DailyCutEdition | null = null;
  try {
    const db = createAdminClient();
    const { data } = await db.from("daily_cut_editions").select("*").eq("edition_date", today).in("status", ["published", "partial"]).maybeSingle();
    edition = data as DailyCutEdition | null;
  } catch { /* The page remains readable while local Supabase is not configured. */ }
  const mock = !edition && process.env.NODE_ENV !== "production";
  if (mock) edition = createDailyCutMockEdition(today);
  let previousDate: string | null = null;
  if (edition && !mock) {
    try {
      const db = createAdminClient();
      const { data } = await db.from("daily_cut_editions").select("edition_date").in("status", ["published", "partial"]).lt("edition_date", today).order("edition_date", { ascending: false }).limit(1).maybeSingle();
      previousDate = data?.edition_date || null;
    } catch { /* navigation is optional */ }
  }
  return <DailyCutView edition={edition} previousDate={previousDate} nextDate={null} mock={mock} />;
}
