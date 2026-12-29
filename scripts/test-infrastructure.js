/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, mocks = {}, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.resolve(__dirname, "..", file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, console, Date, Map, Promise, URLSearchParams, Headers, Response, AbortSignal,
    process: { env: { TMDB_API_KEY: "test-key" } }, ...globals,
    require(name) { if (!(name in mocks)) throw new Error(`Missing mock ${name}`); return mocks[name]; },
  });
  return exports;
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

test("concurrent private reads coalesce, with account separation and no retained completed values", async () => {
  const { createInFlightRequests } = load("src/lib/in-flight-requests.ts");
  const read = createInFlightRequests();
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const work = async () => { calls++; await gate; return calls; };
  const first = read("alice", work);
  assert.equal(first, read("alice", work));
  const bob = read("bob", work);
  await flush();
  assert.equal(calls, 2);
  release(); await Promise.all([first, bob]);
  await read("alice", work);
  assert.equal(calls, 3);
  await assert.rejects(read("alice", async () => { throw Error("offline"); }), /offline/);
  assert.equal(await read("alice", async () => "recovered"), "recovered");
});

test("a forced refresh cannot be evicted by an older request finishing", async () => {
  const { createInFlightRequests } = load("src/lib/in-flight-requests.ts");
  const read = createInFlightRequests();
  let oldDone, newDone;
  const old = read("session", () => new Promise((resolve) => { oldDone = resolve; }));
  const fresh = read("session", () => new Promise((resolve) => { newDone = resolve; }), true);
  await flush(); oldDone("old"); await old;
  assert.equal(read("session", async () => "unexpected"), fresh);
  newDone("new"); assert.equal(await fresh, "new");
});

test("notification startup and subscription events share one read, with clean sign-out and unsubscribe", async () => {
  const concurrency = load("src/lib/in-flight-requests.ts");
  let authChanged, subscribed, queryDone;
  let reads = 0, removed = 0, unsubscribed = 0;
  const listeners = new Map();
  const channel = { on() { return this; }, subscribe(callback) { subscribed = callback; callback("SUBSCRIBED"); return this; } };
  const db = {
    auth: {
      onAuthStateChange(callback) { authChanged = callback; return { data: { subscription: { unsubscribe() { unsubscribed++; } } } }; },
      async getSession() { return { data: { session: { access_token: "alice-token", user: { id: "alice" } } } }; },
    },
    channel() { return channel; }, removeChannel() { removed++; },
    from() { return { select() { return this; }, eq() { return this; }, order() { return this; }, limit() {
      reads++; return new Promise((resolve) => { queryDone = resolve; });
    } }; },
  };
  const { subscribeToUserNotifications } = load("src/lib/notification-subscription.ts", {
    "@/lib/supabase/client": { createClient: () => db }, "@/lib/in-flight-requests": concurrency,
  }, { document: { hidden: false, addEventListener(key, fn) { listeners.set(key, fn); }, removeEventListener(key) { listeners.delete(key); } },
    setTimeout, clearTimeout, setInterval, clearInterval });
  const values = [];
  const a = subscribeToUserNotifications("alice", (value) => values.push(value));
  const b = subscribeToUserNotifications("alice", () => {});
  subscribed("SUBSCRIBED"); listeners.get("visibilitychange")();
  await flush(); assert.equal(reads, 1);
  authChanged("SIGNED_OUT", null);
  queryDone({ data: [{ id: "private" }], error: null });
  await flush();
  assert.equal(values.at(-1).length, 0, "An older private result cannot reappear after sign-out");
  a(); assert.equal(removed, 0);
  b(); assert.equal(removed, 1); assert.equal(unsubscribed, 1); assert.equal(listeners.size, 0);
});

test("server client construction is reused without caching token verification or stale credentials", async () => {
  let clients = 0, checks = 0;
  const env = { NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "first" };
  const { createAdminClient } = load("src/lib/supabase/admin.ts", {
    "server-only": {}, "@supabase/supabase-js": { createClient(_url, key, options) {
      clients++; assert.equal(options.auth.persistSession, false); assert.equal(options.auth.autoRefreshToken, false);
      return { key, auth: { async getUser(token) { checks++; return token; } } };
    } },
  }, { process: { env } });
  assert.equal(createAdminClient(), createAdminClient());
  await createAdminClient().auth.getUser("alice"); await createAdminClient().auth.getUser("bob");
  assert.equal(clients, 1); assert.equal(checks, 2);
  env.SUPABASE_SERVICE_ROLE_KEY = "rotated";
  assert.equal(createAdminClient().key, "rotated"); assert.equal(clients, 2);
  delete env.SUPABASE_SERVICE_ROLE_KEY;
  assert.throws(createAdminClient, /not configured/);
});

test("full-history pagination preserves rows beyond the PostgREST default and propagates failures", async () => {
  const { readAllRows } = load("src/lib/supabase/read-all.ts", { "server-only": {} });
  const rows = Array.from({ length: 2503 }, (_, id) => ({ id }));
  const calls = [];
  const result = await readAllRows(async (from, to) => {
    calls.push([from, to]); return { data: rows.slice(from, to + 1), error: null };
  });
  assert.equal(result.length, 2503);
  assert.equal(result[2502].id, 2502);
  assert.deepEqual(calls, [[0,999], [1000,1999], [2000,2999]]);
  await assert.rejects(readAllRows(async () => ({ error: { message: "database offline" } })), /offline/);
  await assert.rejects(readAllRows(async () => ({}), 0), /Invalid/);
});

test("TMDB serves bounded stale successful content on 5xx, then expires it", async () => {
  let now = 0, status = 200, calls = 0;
  class Clock extends Date { static now() { return now; } }
  const { fetchTmdb } = load("src/lib/tmdb-transport.ts", {}, {
    Date: Clock, fetch: async () => { calls++; return Response.json({ title: "Dune" }, { status }); },
  });
  await fetchTmdb("trending/movie/day"); status = 503; now = 3_600_001;
  const stale = await fetchTmdb("trending/movie/day");
  assert.equal(stale.status, 200); assert.equal(stale.headers.get("x-tmdb-cache"), "stale");
  now = 7_200_001;
  assert.equal((await fetchTmdb("trending/movie/day")).status, 503);
  assert.equal(calls, 3);
});

test("TMDB excludes oversized entries and evicts by total string budget", async () => {
  let calls = 0;
  const { fetchTmdb } = load("src/lib/tmdb-transport.ts", {}, {
    fetch: async (url) => { calls++; return new Response("x".repeat(url.includes("99999") ? 600_000 : 400_000)); },
  });
  await fetchTmdb("movie/99999"); await fetchTmdb("movie/99999");
  assert.equal(calls, 2, "Entry over 1 MiB of UTF-16 text must not be retained");
  for (let i = 1; i <= 12; i++) await fetchTmdb(`movie/${i}`);
  const before = calls;
  assert.equal((await fetchTmdb("movie/12")).headers.get("x-tmdb-cache"), "hit");
  await fetchTmdb("movie/1"); assert.equal(calls, before + 1, "Old entry evicted once the 8 MiB text budget fills");
});

test("TMDB limits queued work rather than accepting an unbounded burst", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const { fetchTmdb } = load("src/lib/tmdb-transport.ts", {}, {
    fetch: async () => { await gate; return Response.json({ ok: true }); },
  });
  const jobs = Array.from({ length: 100 }, (_, i) => fetchTmdb(`movie/${i + 1}`));
  await flush(); release();
  const responses = await Promise.all(jobs);
  assert.equal(responses.filter((r) => r.status === 503).length, 28);
  assert.equal(responses.filter((r) => r.ok).length, 72);
  assert.equal(responses.find((r) => r.status === 503).headers.get("cache-control"), "no-store");
});

test("caller cancellation retains the transport timeout without sharing an abort signal", async () => {
  let sent;
  const { fetchTmdb } = load("src/lib/tmdb-transport.ts", {}, { fetch: async (_url, options) => {
    sent = options.signal; return Response.json({ ok: true });
  } });
  const controller = new AbortController();
  await fetchTmdb("movie/1", {}, { signal: controller.signal });
  assert.notEqual(sent, controller.signal);
  controller.abort(); assert.equal(sent.aborted, true);
});

test("JSON requests bound streaming bytes, including absent or misleading Content-Length", async () => {
  const { readRequestJson, RequestBodyTooLarge } = load("src/lib/request-json.ts", {}, { TextDecoder });
  assert.equal((await readRequestJson(new Request("https://test.invalid", { method: "POST", body: '{"ok":true}' }), 20)).ok, true);
  await assert.rejects(readRequestJson(new Request("https://test.invalid", {
    method: "POST", headers: { "Content-Length": "100000" }, body: "{}",
  }), 20), RequestBodyTooLarge);
  await assert.rejects(readRequestJson(new Request("https://test.invalid", {
    method: "POST", body: "x".repeat(30),
  }), 20), RequestBodyTooLarge);
  await assert.rejects(readRequestJson(new Request("https://test.invalid", { method: "POST", body: "{" }), 20), /JSON/);
});

test("featured source uses one bounded live join and never reuses a private/deleted source", async () => {
  let queries = 0;
  let source = { name: "Public", description: "", privacy: "public", expires_at: null,
    list_items: [{ content_id: 1, content_type: "movie", content_summary: { title: "Dune", poster_url: "poster" } }] };
  const conditions = [];
  const db = { from(table) { queries++; assert.equal(table, "lists"); return {
    select(columns) { assert.ok(columns.includes("list_items(")); return this; },
    eq(key, value) { conditions.push([key,value]); return this; },
    order(_key, options) { assert.equal(options.referencedTable, "list_items"); return this; },
    limit(value, options) { assert.equal(value, 3); assert.equal(options.referencedTable, "list_items"); return this; },
    async maybeSingle() { return { data: source, error: null }; },
  }; } };
  const { resolveFeaturedListSource } = load("src/lib/featured-list-source.ts", {
    "server-only": {}, "@/lib/supabase/admin": { createAdminClient: () => db },
    "@/lib/tmdb": {}, "@/lib/tvmaze": {},
  });
  const result = await resolveFeaturedListSource({ source_list_id: "list-1" });
  assert.equal(result.items[0].title, "Dune"); assert.equal(queries, 1);
  source = null;
  assert.equal(await resolveFeaturedListSource({ source_list_id: "list-1" }), null);
  assert.equal(queries, 2); assert.ok(conditions.some(([key,value]) => key === "privacy" && value === "public"));
});

test("PWA public caches respect freshness and never store private/no-store responses", async () => {
  let calls = 0, puts = 0;
  let cached = Response.json({ title: "Dune" }, { headers: { "Cache-Control": "public, max-age=3600", Date: new Date().toUTCString() } });
  let next = Response.json({ title: "Dune" }, { headers: { "Cache-Control": "private, no-store" } });
  const context = { Date, Set, URL, Response,
    self: { location: { origin: "https://test.invalid" }, addEventListener() {} },
    caches: { async open() { return { async match() { return cached; }, async put() { puts++; }, async keys() { return []; } }; } },
    fetch: async () => { calls++; return next; },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, "../public/sw.js"), "utf8"), context);
  await context.handleApiRequest(new Request("https://test.invalid/api/tmdb/movie/1"));
  assert.equal(calls, 0, "A fresh public response needs no background fetch");
  cached = null;
  await context.handleApiRequest(new Request("https://test.invalid/api/tmdb/movie/1"));
  assert.equal(calls, 1); assert.equal(puts, 0);
  cached = Response.json({}, { headers: { "Cache-Control": "public,max-age=1", Date: "Wed, 01 Jan 2020 00:00:00 GMT" } });
  next = Response.json({}, { headers: { "Cache-Control": "public,max-age=60", Date: new Date().toUTCString() } });
  await context.handleApiRequest(new Request("https://test.invalid/api/tmdb/movie/1"));
  await flush(); assert.equal(calls, 2); assert.equal(puts, 1);
});

test("game title cache invalidates on edits while per-owner progress stays fresh", async () => {
  let memo, dirty = true, reads = 0, sessions = 0, invalidations = 0;
  const catalogue = [{ id: "movie_1", data: { title: "Old" } }];
  let attempts = 1;
  const { getSupabaseGameDatabase } = load("src/lib/games/supabase-db.ts", {
    "server-only": {},
    "next/cache": {
      unstable_cache(fn, _key, options) { assert.equal(options.revalidate, 300); return async () => { if (dirty) { memo = await fn(); dirty = false; } return memo; }; },
      revalidateTag(_tag, profile) { assert.equal(profile.expire, 0); dirty = true; invalidations++; },
    },
    "@/lib/supabase/read-all": { async readAllRows() { reads++; return catalogue.map((row) => ({ ...row, data: { ...row.data } })); } },
    "@/lib/games/movie-cooldown": { GAME_MOVIE_COOLDOWN_MS: 90 * 86400000 },
    "@/lib/games/types": { normalizeGameAnswer: (value) => value.toLowerCase() },
    "@/lib/supabase/admin": { createAdminClient: () => ({ from(table) {
      const filters = {};
      return { select() { return this; }, eq(key, value) { filters[key] = value; return this; },
        async upsert(row) { catalogue[0].data = row.data; return { error: null }; },
        then(resolve) {
          assert.equal(table, "game_sessions"); sessions++;
          resolve({ data: [{ category: "hindi", kind: "reveal", data: { owner: filters.user_id, attempts } }], error: null });
        },
      };
    } }) },
  });
  const db = getSupabaseGameDatabase();
  assert.equal((await db.ref("games/catalogue").get()).val().movie_1.title, "Old");
  await db.ref("games/catalogue").get(); assert.equal(reads, 1);
  await db.ref("games/catalogue/movie_1").set({ title: "Edited" });
  assert.equal(invalidations, 1);
  assert.equal((await db.ref("games/catalogue").get()).val().movie_1.title, "Edited");
  assert.equal(reads, 2);
  const alice = await db.ref("games/sessions/users/alice/2026-12-16/hindi/reveal").get();
  const bob = await db.ref("games/sessions/users/bob/2026-12-16/hindi/reveal").get();
  assert.equal(alice.val().owner, "alice"); assert.equal(bob.val().owner, "bob");
  attempts = 3;
  assert.equal((await db.ref("games/sessions/users/alice/2026-12-16/hindi/reveal").get()).val().attempts, 3);
  assert.equal(sessions, 3);
});
