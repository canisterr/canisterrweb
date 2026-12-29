// Read-only inventory and reproducible build-size measurements. No credentials or payloads.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { gzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";

const output = process.argv[2];
if (!output) throw new Error("Usage: node scripts/audit-infrastructure.mjs <output.json>");
function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
  });
}
const sourceFiles = ["src", "supabase", "scripts"].flatMap(walk)
  .filter((file) => /\.(?:tsx?|m?js|sql|toml)$/.test(file) && !file.includes("/.temp/"));
const inventory = sourceFiles.map((file) => {
  const source = fs.readFileSync(file, "utf8");
  return { file, bytes: Buffer.byteLength(source), lines: source.split("\n").length,
    client: /["']use client["']/.test(source),
    queries: (source.match(/\.from\(/g) || []).length,
    selectAll: (source.match(/\.select\(["']\*["']/g) || []).length,
    realtime: (source.match(/\.channel\(/g) || []).length,
    polling: (source.match(/setInterval\(/g) || []).length,
    authCalls: (source.match(/\.auth\.(?:getUser|getClaims|getSession|onAuthStateChange)\(/g) || []).length,
    requestApis: /(?:cookies|headers)\(\)/.test(source),
    revalidate: source.match(/export const revalidate\s*=\s*(\d+)/)?.[1] || null,
    dynamic: source.match(/export const dynamic\s*=\s*["']([^"']+)/)?.[1] || null,
  };
});
const sizes = (files) => files.reduce((total, file) => {
  const body = fs.readFileSync(file);
  total.bytes += body.length;
  total.gzipBytes += gzipSync(body).length;
  return total;
}, { bytes: 0, gzipBytes: 0 });
const routes = [];
for (const file of walk(".next/server/app").filter((file) => file.endsWith("_client-reference-manifest.js"))) {
  const context = {};
  vm.runInNewContext(fs.readFileSync(file, "utf8"), context);
  const [route, manifest] = Object.entries(context.__RSC_MANIFEST)[0];
  const chunks = [...new Set(Object.values(manifest.entryJSFiles).flat())];
  routes.push({ route: route.replace(/\/page$/, "") || "/", ...sizes(chunks.map((chunk) => path.join(".next", chunk))), chunks: chunks.length });
}
const prerender = JSON.parse(fs.readFileSync(".next/prerender-manifest.json", "utf8"));
const appPaths = JSON.parse(fs.readFileSync(".next/server/app-paths-manifest.json", "utf8"));
const data = { commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  node: process.version, measuredAt: new Date().toISOString(),
  framework: JSON.parse(fs.readFileSync("node_modules/next/package.json", "utf8")).version,
  trackedWorkingTreeChanges: execFileSync("git", ["diff", "--name-only"], { encoding: "utf8" }).trim().split("\n").filter(Boolean),
  methodology: "Sum unique entryJSFiles per route including layouts/error entries; gzip each chunk separately. Not browser transfer, CPU, or Vercel billing measurements.",
  clientJavaScript: sizes(walk(".next/static/chunks").filter((file) => file.endsWith(".js"))),
  routeJavaScript: routes.sort((a,b) => a.route.localeCompare(b.route)),
  prerenderedRoutes: Object.entries(prerender.routes).map(([route, config]) => ({ route, revalidate: config.initialRevalidateSeconds })),
  dynamicRoutes: Object.keys(prerender.dynamicRoutes), appPaths: Object.keys(appPaths), inventory,
};
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify(data, null, 2) + "\n");
console.log(JSON.stringify({ output, sourceFiles: inventory.length, clientJavaScript: data.clientJavaScript, prerendered: data.prerenderedRoutes.length }));
