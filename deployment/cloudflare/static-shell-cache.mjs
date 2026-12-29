import fs from "node:fs";
import path from "node:path";
import { staticAssetsAdapter } from "@vinext/cloudflare/cache/static-assets-adapter";

// Static Assets cannot update a cached page until the next deployment. Only
// immutable shells belong here: daily editions and other ISR data must stay live.
export function pruneMutablePages(clientOutDir) {
  const cacheDir = path.join(clientOutDir, "_vinext/static-cache");
  const indexPath = path.join(cacheDir, "index.json");
  if (!fs.existsSync(indexPath)) return;
  const index = JSON.parse(fs.readFileSync(indexPath, "utf8"));
  for (const [key, metadata] of Object.entries(index)) {
    const headers = Object.fromEntries(Object.entries(metadata.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
    if (metadata.cacheControl?.revalidate !== false || headers["set-cookie"] || /private|no-store/i.test(headers["cache-control"] ?? "")) {
      delete index[key];
      // Generated IDs and extensions only; never interpret untrusted paths.
      if (/^[a-f0-9]{64}$/.test(key) && /^(html|rsc|route|pages|redirect|not-found)$/.test(metadata.kind)) {
        fs.rmSync(path.join(cacheDir, `${key}.${metadata.kind}`), { force: true });
      }
    }
  }
  fs.writeFileSync(indexPath, JSON.stringify(index));
}

export function staticShellCache() {
  const adapter = staticAssetsAdapter();
  return {
    ...adapter,
    output: {
      ...adapter.output,
      finalizePrerenderOutput(output) {
        adapter.output.finalizePrerenderOutput(output);
        pruneMutablePages(output.clientOutDir);
      },
    },
  };
}
