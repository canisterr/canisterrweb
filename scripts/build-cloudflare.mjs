import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

if (Number(process.versions.node.split(".")[0]) !== 22) {
  console.error("Cloudflare preview builds require Node 22 (see .nvmrc).");
  process.exit(1);
}
// Local builds use the same ignored file as Next. CI supplies these settings
// through Build variables and secrets; never copy an env file into public/.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const required = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];
const missing = required.filter((name) => !process.env[name]?.trim() || process.env[name].startsWith("your_"));
if (missing.length) {
  console.error(`Add these Cloudflare Build variables before building: ${missing.join(", ")}`);
  process.exit(1);
}
const result = spawnSync(process.execPath, [fileURLToPath(new URL("../node_modules/vite/bin/vite.js", import.meta.url)), "build"], {
  stdio: "inherit",
  env: { ...process.env, CANISTERR_DIRECT_IMAGES: "true" },
});
if (result.error) console.error("Cloudflare build could not start:", result.error.message);
process.exit(result.status ?? 1);
