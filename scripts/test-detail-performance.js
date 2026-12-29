/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const path = require("node:path");

function load(file, mocks, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.resolve(__dirname, "..", file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, console, URLSearchParams, Date, fetch: globals.fetch, ...globals,
    require(name) { if (!(name in mocks)) throw Error("Missing mock " + name); return mocks[name]; },
  });
  return exports;
}

function activityHarness() {
  let token = "alice";
  const requests = [];
  const api = load("src/lib/content-activity.ts", {
    "@/lib/supabase/client": { createClient: () => ({ auth: { getSession: async () => ({ data: {
      session: token ? { access_token: token } : null,
    } }) } }) },
  }, { fetch: (url, options) => new Promise((resolve) => { requests.push({ url, options, resolve }); }) });
  const reply = (i, value, ok = true) => requests[i].resolve({ ok, status: ok ? 200 : 503, json: async () => value });
  return { ...api, requests, reply, setToken: (next) => { token = next; } };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

test("concurrent activity readers share one request but settled private results are never reused", async () => {
  const h = activityHarness();
  const first = h.fetchContentActivity(550, "movie");
  const second = h.fetchContentActivity(550, "movie");
  await flush();
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].options.cache, "no-store");
  h.reply(0, { logs: ["alice"] });
  assert.deepEqual(await first, await second);
  const next = h.fetchContentActivity(550, "movie");
  await flush();
  assert.equal(h.requests.length, 2, "A later visit must recheck current privacy and activity");
  h.reply(1, { logs: [] });
  assert.deepEqual(await next, { logs: [] });
});

test("guest, account switches and movie/TV identities never share private activity", async () => {
  const h = activityHarness();
  const alice = h.fetchContentActivity(550, "movie");
  await flush();
  h.setToken("bob");
  const bob = h.fetchContentActivity(550, "movie");
  const tv = h.fetchContentActivity(550, "tv");
  await flush();
  h.setToken(null);
  const guest = h.fetchContentActivity(550, "movie");
  await flush();
  assert.equal(h.requests.length, 4);
  assert.equal(h.requests[0].options.headers.Authorization, "Bearer alice");
  assert.equal(h.requests[1].options.headers.Authorization, "Bearer bob");
  assert.equal(h.requests[3].options.headers, undefined);
  ["alice", "bob", "tv", "guest"].forEach((value, i) => h.reply(i, { owner: value }));
  assert.deepEqual((await Promise.all([alice, bob, tv, guest])).map((x) => x.owner), ["alice", "bob", "tv", "guest"]);
});

test("a post-edit refresh bypasses an older pending read without letting it evict the fresh read", async () => {
  const h = activityHarness();
  const old = h.fetchContentActivity(550, "movie");
  await flush();
  const fresh = h.fetchContentActivity(550, "movie", { fresh: true });
  await flush();
  h.reply(0, { version: 1 });
  await old;
  const reader = h.fetchContentActivity(550, "movie");
  await flush();
  assert.equal(h.requests.length, 2);
  h.reply(1, { version: 2 });
  assert.deepEqual(await fresh, { version: 2 });
  assert.deepEqual(await reader, { version: 2 });
});

test("failed activity requests can be retried immediately", async () => {
  const h = activityHarness();
  const failed = h.fetchContentActivity(550, "movie");
  const rejection = assert.rejects(failed, /503/);
  await flush(); h.reply(0, {}, false); await rejection;
  const retry = h.fetchContentActivity(550, "movie");
  await flush(); assert.equal(h.requests.length, 2);
  h.reply(1, { logs: [] }); await retry;
});

test("TVMaze public server reads use persistent caching without changing browser fetch behavior", async () => {
  for (const browser of [false, true]) {
    const requests = [];
    const api = load("src/lib/tvmaze.ts", {
      "./tmdb-transport": { fetchTmdb: async () => ({ ok: true, json: async () => ({ results: [] }) }) },
      "./browser-cache": { readBrowserCacheEntry: () => null, writeBrowserCache: () => {} },
    }, { process: { env: {} }, ...(browser ? { window: {} } : {}), fetch: async (url, options) => {
      requests.push({ url, options });
      return { ok: true, json: async () => url.includes("/search/") ? [] : { id: 1, name: "Show" } };
    } });
    await api.getShowCardSummary(1);
    await api.searchShows("Show");
    assert.equal(requests.length, 2);
    if (browser) assert.equal(requests.every((r) => r.options === undefined), true);
    else {
      assert.equal(requests[0].options.cache, "force-cache");
      assert.equal(requests[0].options.next.revalidate, 21600);
      assert.equal(requests[1].options.next.revalidate, 600);
    }
  }
});

test("public route resolutions persist successes and retry missing/transient results", async () => {
  for (const [file, resolveName, exportName] of [
    ["src/lib/movie-page-resolver.ts", "resolveMovieRouteParam", "getResolvedMoviePage"],
    ["src/lib/tv-page-resolver.ts", "resolveTvRouteParam", "getResolvedTvPage"],
  ]) {
    let calls = 0;
    const value = { canonicalPath: "/public/title" };
    const api = load(file, {
      react: { cache: (fn) => fn },
      "next/cache": { unstable_cache: (fn, keys, options) => {
        assert.equal(options.revalidate, 3600);
        const stored = new Map();
        return async (param) => {
          if (stored.has(param)) return stored.get(param);
          const result = await fn(param);
          stored.set(param, result); return result;
        };
      } },
      "./content-slugs": { [resolveName]: async (param) => { calls++; return param === "missing" ? null : value; } },
    });
    assert.equal(await api[exportName]("title"), value);
    assert.equal(await api[exportName]("title"), value);
    assert.equal(calls, 1);
    assert.equal(await api[exportName]("missing"), null);
    assert.equal(await api[exportName]("missing"), null);
    assert.equal(calls, 3, "A temporary missing result must not persist for the entire TTL");
  }
});


test("watch-region labels render deterministically without runtime Intl name lookups", () => {
  const { renderToStaticMarkup } = require("react-dom/server");
  const React = require("react");
  const api = load("src/components/WatchProviders.tsx", {
    react: React,
    "react/jsx-runtime": require("react/jsx-runtime"),
    "lucide-react": { ChevronDown: () => null },
    "@/lib/watch-region-names": load("src/lib/watch-region-names.ts", {}),
  }, { Intl: { DisplayNames: class { constructor() { throw Error("Runtime locale names must not affect SSR"); } } } });
  const html = renderToStaticMarkup(React.createElement(api.default, { regions: {
    HK: { rent: [{ provider_id: 1, provider_name: "Provider", logo_path: null }] },
    IN: { rent: [{ provider_id: 1, provider_name: "Provider", logo_path: null }] },
  } }));
  assert.match(html, /Hong Kong/);
  assert.match(html, /India/);
  assert.ok(html.indexOf('value="HK"') < html.indexOf('value="IN"'));
  const { WATCH_REGION_NAMES } = load("src/lib/watch-region-names.ts", {});
  assert.equal(WATCH_REGION_NAMES.AU, "Australia");
  assert.equal(WATCH_REGION_NAMES.US, "United States");
});
