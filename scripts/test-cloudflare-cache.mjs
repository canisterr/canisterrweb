import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pruneMutablePages } from "../deployment/cloudflare/static-shell-cache.mjs";

test("deployment assets contain immutable shells, not daily content or private responses", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "canisterr-static-cache-"));
  try {
    const directory = path.join(root, "_vinext/static-cache");
    fs.mkdirSync(directory, { recursive: true });
    const records = [
      { kind: "html", cacheControl: { revalidate: false } },
      { kind: "html", cacheControl: { revalidate: 300 } },
      { kind: "rsc", cacheControl: { revalidate: false }, headers: { "Cache-Control": "private, no-store" } },
      { kind: "html", cacheControl: { revalidate: false }, headers: { "Set-Cookie": "sb-test=private" } },
    ];
    const index = Object.fromEntries(records.map((record, i) => [String(i).repeat(64), record]));
    for (const [id, record] of Object.entries(index)) fs.writeFileSync(path.join(directory, `${id}.${record.kind}`), "page");
    const indexPath = path.join(directory, "index.json");
    fs.writeFileSync(indexPath, JSON.stringify(index));
    pruneMutablePages(root);
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(indexPath, "utf8"))), ["0".repeat(64)]);
    assert.equal(fs.existsSync(path.join(directory, `${"1".repeat(64)}.html`)), false);
    assert.equal(fs.existsSync(path.join(directory, `${"2".repeat(64)}.rsc`)), false);
    assert.equal(fs.existsSync(path.join(directory, `${"3".repeat(64)}.html`)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
