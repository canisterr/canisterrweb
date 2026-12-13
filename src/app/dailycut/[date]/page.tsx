import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getIstDate, isValidIsoDate, type DailyCutEdition } from "@/lib/daily-cut-core";
import DailyCutView from "../daily-cut-view";

export const revalidate = 3600;
export function generateStaticParams() { return []; }
type Props = { params: Promise<{ date: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { date } = await params;
  return { title: `The Daily Cut — ${date}`, description: `Your daily dose of cinema for ${date}.`, openGraph: { title: `The Daily Cut — ${date}`, description: `Your daily dose of cinema for ${date}.`, type: "article" } };
}

export default async function ArchivedDailyCutPage({ params }: Props) {
  const { date } = await params;
  if (!isValidIsoDate(date) || date > getIstDate()) notFound();
  let db: ReturnType<typeof createAdminClient> | null = null;
  let edition: DailyCutEdition | null = null;
  try {
    db = createAdminClient();
    const { data } = await db.from("daily_cut_editions").select("*").eq("edition_date", date).in("status", ["published", "partial"]).maybeSingle();
    edition = data as DailyCutEdition | null;
  } catch { /* An unavailable edition is an empty state, never a generated backfill. */ }
  let previousDate: string | null = null;
  let nextDate: string | null = null;
  if (edition && db) {
    const [previous, next] = await Promise.all([
      db.from("daily_cut_editions").select("edition_date").in("status", ["published", "partial"]).lt("edition_date", date).order("edition_date", { ascending: false }).limit(1).maybeSingle(),
      db.from("daily_cut_editions").select("edition_date").in("status", ["published", "partial"]).gt("edition_date", date).lte("edition_date", getIstDate()).order("edition_date", { ascending: true }).limit(1).maybeSingle(),
    ]);
    previousDate = previous.data?.edition_date || null;
    nextDate = next.data?.edition_date || null;
  }
  return <DailyCutView edition={edition} previousDate={previousDate} nextDate={nextDate} />;
}
