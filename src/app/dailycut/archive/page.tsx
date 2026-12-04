import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Daily Cut Archive" };
export const revalidate = 3600;

export default async function DailyCutArchivePage() {
  let editions: Array<{ edition_date: string; edition_number: number | null; headline: string }> = [];
  try {
    const db = createAdminClient();
    const { data } = await db.from("daily_cut_editions").select("edition_date,edition_number,headline").in("status", ["published", "partial"]).order("edition_date", { ascending: false }).limit(180);
    editions = data || [];
  } catch { /* show an empty archive when the migration is not installed */ }
  return <main className="min-h-screen bg-[#0b0b0b] px-5 py-10 text-[#f5f0de]"><div className="mx-auto max-w-3xl"><Link href="/dailycut" className="text-xs uppercase tracking-[.2em] text-[#ff9b52]">← The Daily Cut</Link><h1 className="mt-5 font-serif text-4xl">Edition archive</h1>{editions.length ? <ul className="mt-8 divide-y divide-white/10">{editions.map((edition) => <li key={edition.edition_date}><Link href={`/dailycut/${edition.edition_date}`} className="flex items-center justify-between gap-4 py-5 hover:text-[#ff9b52]"><span><span className="block text-xs text-white/45">{edition.edition_date}{edition.edition_number ? ` · Edition ${edition.edition_number}` : ""}</span><strong className="mt-1 block">{edition.headline}</strong></span><span aria-hidden>→</span></Link></li>)}</ul> : <p className="mt-8 border border-white/10 p-6 text-sm text-white/50">No published editions yet. The archive fills as editions are published.</p>}</div></main>;
}
