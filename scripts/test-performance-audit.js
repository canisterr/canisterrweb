/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const path = require("node:path");

function load(file, mocks) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.resolve(__dirname, "../", file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: (name) => {
    if (!(name in mocks)) throw Error("Missing mock " + name);
    return mocks[name];
  }, Date });
  return exports;
}

test("computed results reuse a matching revision and rebuild after an activity edit", async () => {
  let revision = 1, saved = null, calls = 0, missing = false;
  const db = { from(table) {
    const filters = {};
    return {
      select() { return this; }, eq(key, value) { filters[key] = value; return this; }, gt() { return this; },
      maybeSingle: async () => missing ? { error: { code: "42P01" } } :
        table === "user_activity_versions" ? { data: { revision } } :
        { data: saved?.revision === filters.revision ? saved : null },
      upsert: async (row) => { saved = row; return {}; },
    };
  } };
  const { withUserComputationCache: cached } = load("src/lib/user-computation-cache.ts", {
    "server-only": {}, "@/lib/supabase/admin": { createAdminClient: () => db },
  });
  const compute = async () => ({ count: ++calls });
  assert.equal((await cached("user", "test", compute)).count, 1);
  assert.equal((await cached("user", "test", compute)).count, 1);
  revision++;
  assert.equal((await cached("user", "test", compute)).count, 2);
  saved = null;
  await cached("user", "test", async () => { revision++; return { count: 999 }; });
  assert.equal(saved, null, "A mutation during calculation must not populate the cache");
  missing = true;
  assert.equal((await cached("user", "test", compute)).count, 3, "Old schemas retain the original behavior");
});

test("DNA requires current privacy and block checks even with cached computation", async () => {
  const viewer = "11111111-1111-4111-8111-111111111111";
  const target = "22222222-2222-4222-8222-222222222222";
  let visibility = "private", followed = false, blocked = false;
  const db = { from(table) { return {
    select() { return this; }, eq() { return this; },
    in: async () => ({ data: table === "users" ? [
      { id: viewer, username: "viewer", settings: {} },
      { id: target, username: "target", settings: {
        privacy: { profileVisibility: visibility, logVisibility: visibility },
        social: { blockedUsers: blocked ? ["viewer"] : [] },
      } },
    ] : followed ? [{ following_id: target }] : [] }),
  }; } };
  const { canReadDna } = load("src/lib/dna-access.ts", {
    "server-only": {}, "@/lib/supabase/admin": { createAdminClient: () => db },
    "@/lib/supabase/auth-server": { getSupabaseUserId: async () => viewer },
  });
  assert.equal(await canReadDna({}, [target]), false);
  visibility = "followers";
  assert.equal(await canReadDna({}, [target]), false);
  followed = true;
  assert.equal(await canReadDna({}, [target]), true);
  blocked = true;
  assert.equal(await canReadDna({}, [target]), false);
  assert.equal(await canReadDna({}, [viewer]), true);
});

test("session refresh covers personal pages and skips public catalogue and bearer APIs", () => {
  const { config } = load("src/proxy.ts", { "@/lib/supabase/proxy": { updateSession() {} } });
  const matches = (url) => config.matcher.some((pattern) => {
    const base = pattern.replace("/:path*", "");
    return url === base || (pattern.endsWith("/:path*") && url.startsWith(base + "/"));
  });
  for (const url of ["/api/tmdb/movie/1", "/movie/1", "/tv/1", "/crew/1", "/profile/alice", "/dailycut"]) assert.equal(matches(url), false, url);
  for (const url of ["/auth/callback", "/dashboard", "/profile/settings/account", "/lists/abc"]) assert.equal(matches(url), true, url);
});

test("grid indexing preserves seeded matrix and sparse fallback puzzles, including cooldowns", () => {
  const deps = {
    ...load("src/lib/games/types.ts", {}),
    ...load("src/lib/games/grid-feature.ts", {}),
    ...load("src/lib/games/movie-cooldown.ts", {}),
  };
  const source = fs.readFileSync(path.resolve(__dirname, "../src/app/api/games/grid/route.ts"), "utf8");
  const exports = {};
  const body = source.slice(source.indexOf("function choose<"), source.indexOf("export async function GET"));
  vm.runInNewContext(ts.transpileModule(body + "\nexports.createGrid = createGrid;", {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, ...deps });
  const { createHash } = require("node:crypto");
  // Golden hashes captured from the pre-optimization generator using the same fixture.
  for (const sparse of [false, true]) {
    const titles = Array.from({ length: 160 }, (_, i) => ({
      key: "movie_" + (i + 1), tmdbId: i + 1, mediaType: "movie", title: "Film " + i,
      originalTitle: "Film " + i, aliases: [], originalLanguage: "en", productionCountries: ["US"],
      releaseDate: (1980 + i % 40) + "-01-01", runtime: 100,
      genres: [sparse ? "Genre " + (i % 8) : "Drama", ...(!sparse ? ["Genre " + (i % 7)] : [])],
      cast: [{ id: i % 8 + 1, name: "Actor " + (i % 8), popularity: 10 + i % 8, profilePath: null }],
      voteCount: 100 + i, popularity: i, voteAverage: 7,
    }));
    for (const difficulty of ["easy", "medium", "hard"]) {
      const result = exports.createGrid(titles, "english", difficulty, new Set([1, 2]), "audit-seed");
      const expected = sparse
        ? "65c75c16758ff60c0a8b417b76ad26783cfb23aadc483cf4c830ad9f9a7a9908"
        : difficulty === "hard"
          ? "9b8ebd5a189dbf2c22840912c0f80b36884df07c22dc1aa6ff57639d843ff98a"
          : "2496f264fe7ea4572ef75abc9b6f10c15a86daba7007163c8fd18858e6ad40be";
      assert.equal(createHash("sha256").update(JSON.stringify(result)).digest("hex"), expected);
      assert.equal(new Set(result.usedMovieIds).size, 9);
      assert.equal(result.usedMovieIds.some((id) => id === 1 || id === 2), false);
    }
  }
});
