import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { deployPreview, inspectPreview } from "./deploy-cloudflare.mjs";

function fixture(overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "canisterr-deploy-test-"));
  const directory = path.join(root, ".cloudflare/output/v1/workers/default");
  fs.mkdirSync(directory, { recursive: true });
  const config = {
    name: "canisterr-preview",
    env: Object.fromEntries(["SUPABASE_SERVICE_ROLE_KEY", "TMDB_API_KEY", "CANISTERR_ADMIN_EMAILS", "VAPID_PRIVATE_KEY"].map((key) => [key, { type: "secret" }])),
    ...overrides,
  };
  fs.writeFileSync(path.join(directory, "worker.config.json"), JSON.stringify(config));
  return { root, remove: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test("CI deploy synchronizes only the preview and encrypts selected keys outside the asset directory", () => {
  const f = fixture();
  const env = {
    TMDB_API_KEY: "tmdb-test-secret", SUPABASE_SERVICE_ROLE_KEY: "service-test-secret",
    CANISTERR_ADMIN_EMAILS: "admin@example.test", VAPID_PRIVATE_KEY: "push-test-secret",
    SUPABASE_DB_URL: "postgresql://user:private-password@host/database",
  };
  let temporaryFile;
  const logs = [];
  try {
    const status = deployPreview({ root: f.root, env, log: (text) => logs.push(text), error: (text) => logs.push(text), run: (_executable, args) => {
      assert.deepEqual(args.slice(1, 5), ["deploy", "--prebuilt", "--force", "--quiet"]);
      temporaryFile = args[args.indexOf("--secrets-file") + 1];
      assert.ok(!temporaryFile.startsWith(f.root));
      assert.equal(fs.statSync(temporaryFile).mode & 0o777, 0o600);
      const secrets = JSON.parse(fs.readFileSync(temporaryFile, "utf8"));
      assert.equal(secrets.TMDB_API_KEY, env.TMDB_API_KEY);
      assert.equal(secrets.SUPABASE_SERVICE_ROLE_KEY, env.SUPABASE_SERVICE_ROLE_KEY);
      assert.equal(Object.keys(secrets).length, 4);
      assert.equal(secrets.SUPABASE_DB_URL, undefined);
      return { status: 0, stdout: env.TMDB_API_KEY, stderr: env.SUPABASE_DB_URL };
    } });
    assert.equal(status, 0);
    assert.equal(fs.existsSync(temporaryFile), false);
    assert.ok(!logs.join("\n").includes(env.TMDB_API_KEY));
    assert.ok(!logs.join("\n").includes("private-password"));
  } finally { f.remove(); }
});

test("runtime secrets can be inherited without supplying new values from CI", () => {
  const f = fixture();
  try {
    assert.equal(deployPreview({ root: f.root, env: {}, log() {}, error() {}, run: (_executable, args) => {
      assert.ok(!args.includes("--secrets-file"));
      return { status: 0 };
    } }), 0);
  } finally { f.remove(); }
});

test("failed uploads remove the temporary secret file and do not hide failure", () => {
  const f = fixture(); let temporaryFile;
  try {
    assert.equal(deployPreview({ root: f.root, env: { TMDB_API_KEY: "test-secret" }, log() {}, error() {}, run: (_executable, args) => {
      temporaryFile = args[args.indexOf("--secrets-file") + 1];
      return { status: 17 };
    } }), 17);
    assert.equal(fs.existsSync(temporaryFile), false);
  } finally { f.remove(); }
});

test("unapproved targets, domains, event triggers, plaintext keys and new resource bindings are rejected", () => {
  for (const overrides of [
    { name: "canisterr-live" }, { routes: [{ pattern: "www.canisterr.com/*" }] },
    { customDomains: ["www.canisterr.com"] }, { triggers: { crons: ["0 * * * *"] } },
    { domains: ["unrelated.example"] }, { domains: ["*.canisterr.com"] },
    { domains: ["www.canisterr.com", "canisterr.com"] },
    { triggers: [{ type: "scheduled", schedule: "0 * * * *" }] },
    { env: { TMDB_API_KEY: { type: "text", value: "bad-secret" } } },
    { env: { EXTRA_DATABASE: { type: "d1" } } },
  ]) {
    const f = fixture(overrides);
    try { assert.throws(() => inspectPreview(f.root)); } finally { f.remove(); }
  }
});

test("the requested www hostname is accepted on the existing Canisterr Worker", () => {
  const f = fixture({ domains: ["www.canisterr.com"] });
  try { assert.equal(inspectPreview(f.root), "canisterr-preview"); } finally { f.remove(); }
});

test("deploy dry runs validate the output without invoking the CLI or creating a secrets file", () => {
  const f = fixture();
  try {
    assert.equal(deployPreview({ root: f.root, env: { TMDB_API_KEY: "dry-run-secret" }, dryRun: true, log() {}, run() { throw Error("must not run"); } }), 0);
  } finally { f.remove(); }
});
