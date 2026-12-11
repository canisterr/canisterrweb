"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { FeaturedList } from "@/lib/featured-lists";

type ExistingList = { id: string; name: string; description: string | null };

export default function AdminFeatureExistingLists({ requestHeaders, featured, onChange }: {
  requestHeaders: () => Promise<Record<string, string>>;
  featured: FeaturedList[];
  onChange: () => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [lists, setLists] = useState<ExistingList[]>([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const headers = await requestHeaders();
          const response = await fetch(`/api/admin/featured-lists?existing=1&q=${encodeURIComponent(query)}`, { headers, signal: controller.signal, cache: "no-store" });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "Could not find lists.");
          setLists(data.lists);
          setError("");
        } catch (caught) {
          if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "Could not find lists.");
        } finally {
          if (!controller.signal.aborted) setLoading(false);
        }
      })();
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, requestHeaders]);

  async function toggle(list: ExistingList) {
    setPending(list.id);
    setError("");
    setNotice("");
    const existing = featured.find((item) => item.source_list_id === list.id);
    try {
      const response = await fetch("/api/admin/featured-lists", {
        method: existing?.active ? "DELETE" : "POST",
        headers: await requestHeaders(),
        body: JSON.stringify(existing?.active ? { id: existing.id } : { action: "feature-existing", source_list_id: list.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update featured lists.");
      setNotice(existing?.active ? `Removed “${list.name}” from Home.` : `“${list.name}” is now featured on Home.`);
      await onChange();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update featured lists.");
    } finally {
      setPending("");
    }
  }

  return <section className="border border-white/10 bg-[#10100f] p-4 sm:p-6">
    <h2 className="text-xl font-bold">Feature an existing list</h2>
    <p className="mt-1 text-sm text-white/50">Choose a public list to feature in the Canisterr collection on Home.</p>
    <input aria-label="Search existing lists" type="search" placeholder="Search lists by name" value={query} onChange={(event) => setQuery(event.target.value)}
      className="mt-4 w-full rounded-lg border border-white/15 bg-black/30 px-3 py-3 text-sm outline-none focus:border-[#ff9b52]" />
    {error && <p role="alert" className="mt-3 text-sm text-red-200">{error}</p>}
    {notice && <p role="status" className="mt-3 text-sm text-[#ffb36b]">{notice}</p>}
    {loading ? <p className="py-4 text-sm text-white/45">Finding lists…</p> : <div className="mt-3 max-h-80 overflow-y-auto">
      {lists.length === 0 && <p className="py-4 text-sm text-white/45">No public lists found.</p>}
      {lists.map((list) => {
        const active = featured.some((item) => item.source_list_id === list.id && item.active);
        return <div key={list.id} className="flex items-center justify-between gap-3 border-t border-white/10 py-3">
          <div className="min-w-0"><Link href={`/lists/${list.id}`} className="block truncate text-sm font-semibold hover:underline">{list.name}</Link>
            {list.description && <p className="mt-1 truncate text-xs text-white/40">{list.description}</p>}</div>
          <button type="button" disabled={Boolean(pending)} onClick={() => void toggle(list)}
            className={`shrink-0 rounded-full border px-3 py-2 text-xs font-semibold disabled:opacity-50 ${active ? "border-white/20 text-white/65" : "border-[#ff7a1a] bg-[#ff7a1a] text-black"}`}>
            {pending === list.id ? "Saving…" : active ? "Remove from Home" : "Feature on Home"}
          </button>
        </div>;
      })}
    </div>}
  </section>;
}
