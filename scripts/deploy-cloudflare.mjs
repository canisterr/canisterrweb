import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const WORKER_NAME = "canisterr-preview";
const APPROVED_DOMAIN = "www.canisterr.com";
const SECRET_NAMES = ["SUPABASE_SERVICE_ROLE_KEY", "TMDB_API_KEY", "CANISTERR_ADMIN_EMAILS", "VAPID_PRIVATE_KEY"];

export function inspectPreview(root) {
  const outputRoot = path.join(root, ".cloudflare/output/v1");
  const workersDir = path.join(outputRoot, "workers");
  if (!existsSync(workersDir)) throw new Error("Run npm run build:cloudflare before deploying.");
  const workers = readdirSync(workersDir, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  if (workers.length !== 1 || workers[0].name !== "default") throw new Error("Only the single preview Worker may be deployed by this command.");
  const config = JSON.parse(readFileSync(path.join(workersDir, "default/worker.config.json"), "utf8"));
  if (config.name !== WORKER_NAME) throw new Error("Refusing to deploy a Worker other than canisterr-preview.");
  if (config.domains !== undefined && (!Array.isArray(config.domains) || config.domains.length > 1 || config.domains.some((domain) => domain !== APPROVED_DOMAIN))) throw new Error("Only the approved www.canisterr.com custom domain may be attached.");
  if ([config.routes, config.customDomains, config.crons, config.triggers].some((value) => value && Object.keys(value).length)) throw new Error("Additional routes and event triggers are not allowed in this deployment.");
  const allowedBindings = new Set(["assets", "text", "secret"]);
  if (Object.values(config.env ?? {}).some((binding) => !allowedBindings.has(binding.type))) throw new Error("Preview deployment cannot provision additional resource bindings.");
  if (SECRET_NAMES.some((name) => config.env?.[name]?.type !== "secret")) throw new Error("Required private settings must be declared as secrets, not text variables.");
  if (config.env?.SUPABASE_DB_URL) throw new Error("A PostgreSQL connection string is not needed by this preview.");
  return WORKER_NAME;
}

function redactOutput(text, env) {
  let result = String(text ?? "");
  // Include legacy connection strings in redaction, but never in uploads.
  for (const name of [...SECRET_NAMES, "SUPABASE_DB_URL", "CRON_SECRET", "CLOUDFLARE_API_TOKEN"]) {
    if (env[name]) result = result.split(env[name]).join("[redacted]");
  }
  return result.replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[redacted database URL]");
}

export function deployPreview({ root = process.cwd(), env = process.env, dryRun = false, run = spawnSync, log = console.log, error = console.error } = {}) {
  inspectPreview(root);
  const secrets = Object.fromEntries(SECRET_NAMES.filter((name) => env[name]?.trim()).map((name) => [name, env[name]]));
  if (dryRun) {
    log(`Deploy plan validated: ${WORKER_NAME}; prebuilt output; only www.canisterr.com is allowed as a custom domain; no new resource bindings.`);
    log(`Encrypted secret updates available from CI: ${Object.keys(secrets).length}. Other existing runtime secrets will be inherited.`);
    return 0;
  }
  let temporaryDirectory;
  try {
    // Use cf directly: vinext's deploy wrapper does not forward --force or
    // --secrets-file. Vite has already prerendered and finalized the assets.
    const args = [path.join(root, "node_modules/cf/bin/cf"), "deploy", "--prebuilt", "--force", "--quiet"];
    if (Object.keys(secrets).length) {
      temporaryDirectory = mkdtempSync(path.join(tmpdir(), "canisterr-deploy-"));
      chmodSync(temporaryDirectory, 0o700);
      const secretsFile = path.join(temporaryDirectory, "secrets.json");
      writeFileSync(secretsFile, JSON.stringify(secrets), { mode: 0o600 });
      args.push("--secrets-file", secretsFile);
    }
    log("Publishing Canisterr with the repository configuration.");
    const result = run(process.execPath, args, { cwd: root, env, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    if (result.stdout) log(redactOutput(result.stdout, env));
    if (result.stderr) error(redactOutput(result.stderr, env));
    if (result.error) error("Cloudflare deploy could not complete. Check the build token and deploy log.");
    return result.status ?? 1;
  } catch {
    error("Cloudflare deploy could not complete. Check the build token and deploy log.");
    return 1;
  } finally {
    if (temporaryDirectory) rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.slice(2).some((arg) => arg !== "--dry-run")) {
    console.error("Only --dry-run is accepted. The deployment target cannot be overridden.");
    process.exit(1);
  }
  try {
    process.exitCode = deployPreview({ dryRun: process.argv.includes("--dry-run") });
  } catch (err) {
    console.error(err instanceof Error ? err.message : "Preview deployment validation failed.");
    process.exitCode = 1;
  }
}
