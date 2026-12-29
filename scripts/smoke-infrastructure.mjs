import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const [base = "http://127.0.0.1:3123", output = "/private/tmp/canisterr-smoke.json", runtime = "node"] = process.argv.slice(2);
// Read-only routes only: no log edits, game generation, exports, notification writes or cron calls.
const checks = [
  ["/", 200], ["/privacy", 200], ["/terms", 200], ["/credits", 200],
  ["/dashboard", 200], ["/games", 200], ["/games/reveal", 200], ["/games/connection", 200],
  ["/games/grid", 200], ["/lists", 200], ["/lists/watchlist", 200], ["/logs", 200],
  ["/share", 200], ["/taste", 200], ["/passport", 200], ["/profile/aditya", 200],
  ["/movie/438631", 200, "Dune"], ["/tv/1", 200], ["/crew/287", 200],
  ["/api/homepage-posters", 200], ["/api/login-poster", 200],
  ["/api/honours", 401], ["/api/admin/analytics", 403],
  ["/api/content-activity", 200], ["/api/tmdb/not-allowed", 400],
];
const results = [];
for (const [pathname, status, title] of checks) {
  for (const attempt of [1, 2]) {
    const start = performance.now();
    try {
      const response = await fetch(new URL(pathname, base), {
        signal: AbortSignal.timeout(30_000),
        ...(attempt === 2 ? { headers: { Cookie: "sb-audit-auth-token=invalid-audit-cookie" } } : {}),
      });
      const body = await response.text();
      const item = { path: pathname, attempt, status: response.status,
        ms: Math.round((performance.now() - start) * 10) / 10,
        bytes: Buffer.byteLength(body), cache: response.headers.get("x-nextjs-cache"),
        cacheControl: response.headers.get("cache-control"), setCookie: response.headers.has("set-cookie"),
        pass: response.status === status && (!title || body.includes(title)),
      };
      if (["/movie/438631", "/tv/1", "/crew/287"].includes(pathname)) {
        item.jsonLd = body.includes('application/ld+json');
        item.pass &&= item.jsonLd && !item.setCookie;
        if (pathname === "/movie/438631") {
          item.renderedTitle = /<h1\b[^>]*>[\s\S]*?Dune[\s\S]*?<\/h1>/i.test(body);
          item.pass &&= item.renderedTitle && !body.includes("Movie not found");
        }
      }
      if (pathname === "/api/content-activity") item.pass &&= /private|no-store/.test(item.cacheControl || "");
      if (pathname === "/api/honours") item.pass &&= !body.includes("achievements");
      results.push(item);
    } catch (error) {
      results.push({ path: pathname, attempt, pass: false, error: error.message });
    }
  }
}
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify({ methodology: `Local ${runtime === "cloudflare" ? "compiled Cloudflare workerd preview" : "Node production server"}: HTTP wall time, response bytes and cache headers; not browser execution, Worker CPU or deployed CDN statistics. Second request includes an invalid audit cookie to check public cache/session isolation.`, results }, null, 2) + "\n");
console.log(JSON.stringify({ output, passed: results.filter((item) => item.pass).length, total: results.length }));
assert.ok(results.every((item) => item.pass), "See smoke artifact for failed checks");
