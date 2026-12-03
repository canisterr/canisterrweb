"use client";

import { useEffect, useState } from "react";
import Image from "@/components/AppImage";
import { LoaderCircle, Search, Trash2 } from "lucide-react";
import { searchMulti } from "@/lib/search-multi";
import { getTmdbPosterUrl } from "@/lib/performance";

type LoginPoster = { title: string; poster_url: string };
type Candidate = LoginPoster & { media_type: "movie" | "tv"; key: string; year: string };
type Props = { requestHeaders: () => Promise<Record<string, string>>; onNotice: (message: string) => void; onError: (message: string) => void };
const input = "w-full rounded-lg border border-white/10 bg-[#0e0e0d] px-3.5 py-3 text-sm text-[#f4efdf] outline-none placeholder:text-white/30 focus:border-[#ff7a1a]/65";

export default function AdminLoginPosters({ requestHeaders, onNotice, onError }: Props) {
  const [desktop, setDesktop] = useState<LoginPoster[]>([]);
  const [rotateDesktop, setRotateDesktop] = useState(false);
  const [mobile, setMobile] = useState<LoginPoster[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      requestHeaders().then((headers) => fetch("/api/admin/login-poster", { headers, cache: "no-store" })).then((response) => response.json().then((body) => ({ response, body }))),
      fetch("/api/login-poster", { cache: "no-store" }).then((response) => response.json()),
    ]).then(([adminResult, publicSettings]) => {
      if (!adminResult.response.ok) throw new Error(adminResult.body.error || "Could not load login posters.");
      if (cancelled) return;
      const saved = adminResult.body.poster as { title?: string; poster_url?: string; desktop_posters?: LoginPoster[]; rotate_desktop?: boolean; mobile_posters?: LoginPoster[] } | null;
      const savedDesktop = Array.isArray(saved?.desktop_posters) && saved.desktop_posters.length ? saved.desktop_posters : saved?.title && saved.poster_url ? [{ title: saved.title, poster_url: saved.poster_url }] : [];
      const publicDesktop = Array.isArray(publicSettings.desktop_posters) && publicSettings.desktop_posters.length ? publicSettings.desktop_posters : [{ title: publicSettings.title, poster_url: publicSettings.poster_url }];
      setDesktop(savedDesktop.length ? savedDesktop : publicDesktop);
      setRotateDesktop(saved?.rotate_desktop === true || (saved?.rotate_desktop === undefined && publicSettings.rotate_desktop === true));
      const publicMobile = Array.isArray(publicSettings.mobile_posters) && publicSettings.mobile_posters.length ? publicSettings.mobile_posters : [];
      setMobile(publicMobile.length ? publicMobile : Array.isArray(saved?.mobile_posters) ? saved.mobile_posters : []);
    }).catch((error: unknown) => { if (!cancelled) onError(error instanceof Error ? error.message : "Could not load login posters."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [requestHeaders, onError]);

  const search = async () => {
    if (!query.trim()) return;
    setSearching(true);
    try {
      const data = await searchMulti(query.trim());
      const movies: Candidate[] = data.movies.map((item) => ({ title: item.title, poster_url: getTmdbPosterUrl(item.poster_path, "w342") || "", media_type: "movie", key: `movie:${item.id}`, year: item.release_date?.slice(0, 4) || "" }));
      const shows: Candidate[] = data.shows.map((item) => ({ title: item.title || item.name || "Untitled", poster_url: item.poster_url || getTmdbPosterUrl(item.poster_path, "w342") || "", media_type: "tv", key: `tv:${item.tmdb_id || item.id}`, year: item.premiered?.slice(0, 4) || item.release_date?.slice(0, 4) || "" }));
      setResults([...movies, ...shows].filter((item) => item.poster_url).slice(0, 10));
    } catch (error) { onError(error instanceof Error ? error.message : "Could not search posters."); }
    finally { setSearching(false); }
  };

  const save = async () => {
    if (desktop.length < 1 || desktop.length > 5 || mobile.length < 1 || mobile.length > 5) { onError("Choose 1–5 desktop posters and 1–5 mobile posters."); return; }
    setSaving(true);
    try {
      const response = await fetch("/api/admin/login-poster", { method: "PUT", headers: await requestHeaders(), body: JSON.stringify({ desktop_posters: desktop, rotate_desktop: rotateDesktop, mobile_posters: mobile }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not save login posters.");
      setDesktop(body.poster.desktop_posters);
      setRotateDesktop(body.poster.rotate_desktop === true);
      setMobile(body.poster.mobile_posters);
      onNotice("Login screen posters saved.");
    } catch (error) { onError(error instanceof Error ? error.message : "Could not save login posters."); }
    finally { setSaving(false); }
  };

  const setDesktopFrom = (candidate: Candidate) => {
    if (candidate.media_type !== "movie") return;
    if (desktop.length >= 5 || desktop.some((item) => item.poster_url === candidate.poster_url)) return;
    setDesktop((current) => [...current, { title: candidate.title, poster_url: candidate.poster_url }]);
  };
  const addMobile = (candidate: Candidate) => {
    if (mobile.length >= 5 || mobile.some((item) => item.poster_url === candidate.poster_url)) return;
    setMobile((current) => [...current, { title: candidate.title, poster_url: candidate.poster_url }]);
  };

  if (loading) return <div className="mt-8 flex items-center gap-2 text-sm text-white/45"><LoaderCircle size={16} className="animate-spin"/> Loading login posters…</div>;
  return <section className="mt-6">
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#ff9b52]">Login screen</p><h2 className="mt-1 text-xl font-bold">Posters by screen size</h2><p className="mt-1 max-w-2xl text-sm text-white/45">Choose up to five desktop posters and turn on rotation to cycle on each visit. Mobile uses up to five cards.</p></div><button type="button" onClick={() => void save()} disabled={saving || desktop.length < 1 || desktop.length > 5 || mobile.length < 1 || mobile.length > 5} className="rounded-full bg-[#ff7a1a] px-5 py-3 text-sm font-bold text-black disabled:opacity-40">{saving ? "Saving…" : "Save login posters"}</button></div>
    <section className="border border-white/10 bg-[#10100f] p-4 sm:p-5"><label htmlFor="login-poster-search" className="text-xs font-semibold text-white/65">Search movies and series</label><div className="mt-1 flex gap-2"><input id="login-poster-search" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void search(); } }} className={`${input} min-w-0 flex-1`} placeholder="Search a title"/><button type="button" onClick={() => void search()} disabled={searching || !query.trim()} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 text-xs font-semibold text-white/70 disabled:opacity-40">{searching ? <LoaderCircle size={14} className="animate-spin"/> : <Search size={14}/>} Search</button></div>
      {results.length > 0 && <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">{results.map((item) => <div key={item.key} className="flex items-center gap-3 border border-white/10 p-2"><div className="relative h-16 w-11 shrink-0 overflow-hidden bg-black"><Image src={item.poster_url} alt="" fill sizes="44px" className="object-cover"/></div><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">{item.title}</p><p className="mt-1 text-[10px] uppercase text-white/35">{item.media_type === "tv" ? "Series" : "Movie"}{item.year ? ` · ${item.year}` : ""}</p></div><div className="flex shrink-0 flex-col gap-1"><button type="button" disabled={item.media_type !== "movie" || desktop.length >= 5 || desktop.some((poster) => poster.poster_url === item.poster_url)} onClick={() => setDesktopFrom(item)} className="rounded border border-white/10 px-2 py-1 text-[10px] disabled:opacity-30">Add desktop</button><button type="button" disabled={mobile.length >= 5 || mobile.some((poster) => poster.poster_url === item.poster_url)} onClick={() => addMobile(item)} className="rounded border border-white/10 px-2 py-1 text-[10px] disabled:opacity-30">Add mobile</button></div></div>)}</div>}
    </section>
    <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(250px,.7fr)_minmax(0,1.3fr)]"><section className="border border-white/10 bg-[#10100f] p-4 sm:p-5"><h3 className="text-lg font-bold">Desktop · {desktop.length}/5 posters</h3><label className="mt-3 flex items-center gap-2 text-xs text-white/65"><input type="checkbox" checked={rotateDesktop && desktop.length > 1} onChange={(event) => setRotateDesktop(event.target.checked)} disabled={desktop.length < 2} className="accent-[#ff7a1a]"/> Rotate on each new visit</label><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">{desktop.map((poster, index) => <div key={`${poster.poster_url}-${index}`} className="relative border border-white/10 bg-black/30 p-2"><div className="relative aspect-[2/3] overflow-hidden bg-black"><Image src={poster.poster_url} alt={`${poster.title} poster`} fill sizes="140px" className="object-cover"/></div><p className="mt-2 truncate text-xs font-semibold">{poster.title}</p><button type="button" onClick={() => { setDesktop((current) => current.filter((_, currentIndex) => currentIndex !== index)); if (desktop.length <= 2) setRotateDesktop(false); }} className="absolute right-1.5 top-1.5 rounded-full bg-black/80 p-1.5 text-white/70 hover:text-white" aria-label={`Remove ${poster.title}`}><Trash2 size={13}/></button></div>)}{desktop.length === 0 && <p className="col-span-full py-6 text-center text-sm text-white/35">Add a desktop movie poster from the search results.</p>}</div></section>
      <section className="border border-white/10 bg-[#10100f] p-4 sm:p-5"><h3 className="text-lg font-bold">Mobile · {mobile.length}/5 posters</h3><p className="mt-1 text-xs text-white/40">The last poster is shown in the center of the mobile fan.</p><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">{mobile.map((poster, index) => <div key={`${poster.poster_url}-${index}`} className="relative border border-white/10 bg-black/30 p-2"><div className="relative aspect-[2/3] overflow-hidden bg-black"><Image src={poster.poster_url} alt={`${poster.title} poster`} fill sizes="140px" className="object-cover"/></div><p className="mt-2 truncate text-xs font-semibold">{poster.title}</p><button type="button" onClick={() => setMobile((current) => current.filter((_, currentIndex) => currentIndex !== index))} className="absolute right-1.5 top-1.5 rounded-full bg-black/80 p-1.5 text-white/70 hover:text-white" aria-label={`Remove ${poster.title}`}><Trash2 size={13}/></button></div>)}{mobile.length === 0 && <p className="col-span-full py-6 text-center text-sm text-white/35">Add at least one mobile poster from the search results.</p>}</div></section></div>
  </section>;
}
