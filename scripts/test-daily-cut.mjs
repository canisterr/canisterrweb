import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import ts from "typescript";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(scriptDir, "../supabase/functions/_shared/daily-cut-core.ts");
const source = fs.readFileSync(file, "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const loaded = new Module(file);
loaded.filename = file;
loaded.paths = Module._nodeModulePaths(path.dirname(file));
loaded._compile(compiled, file);
const core = loaded.exports;

test("IST date uses the Asia/Kolkata calendar day", () => {
  assert.equal(core.getIstDate(new Date("2026-12-03T19:00:00.000Z")), "2026-12-04");
});

test("leap years and anniversaries are calendar-correct", () => {
  assert.equal(core.isLeapYear(2000), true);
  assert.equal(core.isLeapYear(1900), false);
  assert.equal(core.getAnniversaryYears("2000-12-04", "2026-12-04"), 26);
  assert.equal(core.getAnniversaryYears("2000-12-03", "2026-12-04"), null);
});

test("fingerprints deduplicate same event despite title punctuation", () => {
  const base = { category: "on_this_day", eventDate: "1999-12-04", title: "Film: Milestone!" };
  assert.equal(core.createEventFingerprint(base), core.createEventFingerprint({ ...base, title: "Film Milestone" }));
});

test("editorial selection refuses unknown records, duplicates and unapproved gem IDs", () => {
  const ids = new Set(["verified-a", "verified-b"]);
  assert.equal(core.validateEditorialSelection({ heroRecordId: "invented", orderedRecordIds: [], hiddenGemMovieId: null }, ids, new Set()), null);
  assert.equal(core.validateEditorialSelection({ heroRecordId: null, orderedRecordIds: ["verified-a", "verified-a"], hiddenGemMovieId: null }, ids, new Set()), null);
  assert.equal(core.validateEditorialSelection({ heroRecordId: null, orderedRecordIds: [], hiddenGemMovieId: 999 }, ids, new Set([1])), null);
});

test("OpenRouter model validation only accepts its free router or explicit free variants", () => {
  assert.equal(core.isFreeOpenRouterModel("openrouter/free"), true);
  assert.equal(core.isFreeOpenRouterModel("provider/model:free"), true);
  assert.equal(core.isFreeOpenRouterModel("provider/model"), false);
  assert.equal(core.isFreeOpenRouterModel(undefined), false);
});

test("provider attempt configuration cannot exceed 3 per day or 93 per month", () => {
  assert.equal(core.clampAttemptLimit("100", 3, 3), 3);
  assert.equal(core.clampAttemptLimit("50", 93, 93), 50);
  assert.equal(core.clampAttemptLimit("invalid", 3, 3), 3);
});

test("generator keeps live AI disabled and uses only OpenRouter free routing when selected", () => {
  const generator = fs.readFileSync(path.join(scriptDir, "../supabase/functions/generate-daily-cut/index.ts"), "utf8");
  assert.ok(generator.includes('getEnv("DAILY_CUT_AI_ENABLED").toLowerCase() !== "true"'));
  assert.ok(generator.includes('const FREE_ROUTER_MODEL = "openrouter/free"'));
  assert.ok(generator.includes("body.provider = { allow_fallbacks: false }"));
  assert.doesNotMatch(generator, /openrouter\/[^"\s]+:[^f][^r][^e][^e]/);
  const authCheck = generator.indexOf('if (!expectedSecret || !constantTimeEqual(suppliedSecret, expectedSecret))');
  const supabaseClient = generator.indexOf("createClient(supabaseUrl, adminKey");
  assert.ok(authCheck >= 0 && supabaseClient > authCheck, "scheduler auth must run before database initialization");
  const reserve = generator.indexOf('db.rpc("daily_cut_reserve_ai_attempt"');
  const inference = generator.indexOf("callEditorialProvider(provider, apiKey, payload)");
  assert.ok(reserve >= 0 && inference > reserve, "usage must be reserved before inference");
  assert.ok(generator.includes('response.status === 429 ? "provider_429"'));
  assert.equal((generator.match(/callEditorialProvider\(provider, apiKey, payload\)/g) || []).length, 1, "one request path, no application retry loop");
  const edgeSyntax = ts.transpileModule(generator, { fileName: "generate-daily-cut.ts", reportDiagnostics: true, compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
  assert.deepEqual(edgeSyntax.diagnostics || [], [], "Edge Function should parse as TypeScript");
});

test("archive route refuses future dates and renders missing historical editions as empty", () => {
  const archive = fs.readFileSync(path.join(scriptDir, "../src/app/dailycut/[date]/page.tsx"), "utf8");
  assert.match(archive, /date > getIstDate\(\)/);
  assert.match(archive, /DailyCutView edition=\{edition\}/);
  assert.doesNotMatch(archive, /generate-daily-cut|functions\/v1/);
});
