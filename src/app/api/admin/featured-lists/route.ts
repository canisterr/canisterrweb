import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAdminIdentity } from "@/lib/admin-auth";
import { resolveFeaturedListSource } from "@/lib/featured-list-source";
import type { FeaturedList, FeaturedTitle } from "@/lib/featured-lists";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function normalizeTitle(value: unknown): FeaturedTitle | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  const title = typeof item.title === "string" ? item.title.trim().slice(0, 120) : "";
  const href = typeof item.href === "string" ? item.href.trim() : "";
  const media_type = item.media_type === "tv" ? "tv" : item.media_type === "movie" ? "movie" : null;
  const media_id = Number(item.media_id);
  const poster_url = typeof item.poster_url === "string" ? item.poster_url.trim() : "";
  const frame_url = typeof item.frame_url === "string" ? item.frame_url.trim() : "";
  if (!title || !media_type || !Number.isSafeInteger(media_id) || media_id <= 0 || href !== `/${media_type}/${media_id}`) return null;
  if (poster_url && !poster_url.startsWith("https://")) return null;
  if (frame_url && !frame_url.startsWith("https://")) return null;
  const releaseYear = typeof item.release_year === "string" ? item.release_year.slice(0, 4) : "";
  const note = typeof item.note === "string" ? item.note.trim().slice(0, 160) : "";
  return { title, href, poster_url, media_type, media_id, ...(typeof item.show_in_preview === "boolean" ? { show_in_preview: item.show_in_preview } : {}), ...(frame_url ? { frame_url } : {}), ...(releaseYear ? { release_year: releaseYear } : {}), ...(note ? { note } : {}) };
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function fromSnapshot(value: unknown): FeaturedList[] {
  const entries: Array<[string, Record<string, unknown>]> = Array.isArray(value)
    ? value.flatMap((item) => item && typeof item === "object" && typeof item.id === "string" && item.data && typeof item.data === "object" ? [[item.id, item.data as Record<string, unknown>]] : [])
    : value && typeof value === "object" ? Object.entries(value as Record<string, Record<string, unknown>>) : [];
  return entries.flatMap(([id, row]) => {
    if (!row || typeof row.title !== "string" || !Array.isArray(row.items)) return [];
    return [{ ...row, id, items: row.items.map(normalizeTitle).filter((item): item is FeaturedTitle => Boolean(item)) } as FeaturedList];
  }).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export async function GET(request: Request) {
  if (!await getAdminIdentity(request)) return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  try {
    const db = createAdminClient();
    if (new URL(request.url).searchParams.has("existing")) {
      const search = (new URL(request.url).searchParams.get("q") || "").trim().slice(0, 100);
      let query = db.from("lists").select("id,name,description,owner_id").eq("privacy", "public").order("updated_at", { ascending: false }).limit(30);
      if (search) query = query.ilike("name", `%${search.replace(/[%_\\]/g, "")}%`);
      const { data, error } = await query;
      if (error) throw error;
      return NextResponse.json({ lists: data || [] }, { headers: { "Cache-Control": "private, no-store" } });
    }
    const { data, error } = await db.from("home_featured_lists").select("id,data");
    if (error) throw error;
    const lists = fromSnapshot(data);
    return NextResponse.json({ lists }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not load featured lists from the database." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!await getAdminIdentity(request)) return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
  if (body.action === "feature-existing") {
    const sourceId = typeof body.source_list_id === "string" ? body.source_list_id : "";
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(sourceId)) {
      return NextResponse.json({ error: "Choose a valid list." }, { status: 400 });
    }
    try {
      const now = new Date().toISOString();
      const id = `source_${sourceId}`;
      const db = createAdminClient();
      const { data: previous, error: readError } = await db.from("home_featured_lists").select("data").eq("id", id).maybeSingle();
      if (readError) throw readError;
      const featured = await resolveFeaturedListSource({
        id, source_list_id: sourceId, title: "", description: "", active: true,
        items: [], created_at: previous?.data?.created_at || now, updated_at: now,
      });
      if (!featured) return NextResponse.json({ error: "Choose a public list with at least one movie or show." }, { status: 400 });
      const { error } = await db.from("home_featured_lists").upsert({ id, data: featured, updated_at: now });
      if (error) throw error;
      return NextResponse.json({ list: featured }, { headers: { "Cache-Control": "private, no-store" } });
    } catch {
      return NextResponse.json({ error: "Could not feature this list. Please try again." }, { status: 503 });
    }
  }
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 100) : "";
  const description = typeof body.description === "string" ? body.description.trim().slice(0, 280) : "";
  const expiresAt = typeof body.expires_at === "string" && body.expires_at ? body.expires_at : "";
  const items = Array.isArray(body.items) ? body.items.map(normalizeTitle) : [];
  const previewCount = items.filter((item) => item?.show_in_preview).length;
  const validExpiry = !expiresAt || isIsoDate(expiresAt);
  if (!title || !validExpiry || !Array.isArray(body.items) || items.length < 1 || items.length > 50 || items.some((item) => !item) || previewCount > 3) {
    return NextResponse.json({ error: "Add a title, an optional valid expiry date, and between 1 and 50 movie or TV picks." }, { status: 400 });
  }
  try {
    const db = createAdminClient();
    const id = typeof body.id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(body.id) ? body.id : randomUUID();
    const { data: existingRow } = await db.from("home_featured_lists").select("data").eq("id", id).maybeSingle();
    const existing = existingRow?.data as Partial<FeaturedList> | null;
    const now = new Date().toISOString();
    const list: FeaturedList = { id, title, description, ...(existing?.source_list_id ? { source_list_id: existing.source_list_id } : {}), active: body.active === true, ...(expiresAt ? { expires_at: expiresAt } : {}), items: items as FeaturedTitle[], created_at: existing?.created_at || now, updated_at: now };
    const { error } = await db.from("home_featured_lists").upsert({ id, data: list, updated_at: now });
    if (error) throw error;
    return NextResponse.json({ list }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Featured list save failed:", error);
    const detail = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: "Could not save the featured list to the database.", ...(process.env.NODE_ENV === "development" ? { detail } : {}) }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  if (!await getAdminIdentity(request)) return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  let body: { id?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
  if (typeof body.id !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(body.id)) return NextResponse.json({ error: "Invalid list ID." }, { status: 400 });
  try {
    const { error } = await createAdminClient().from("home_featured_lists").delete().eq("id", body.id);
    if (error) throw error;
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not delete the featured list from the database." }, { status: 503 });
  }
}
