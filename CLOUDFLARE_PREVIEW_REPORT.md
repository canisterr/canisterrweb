# Cloudflare preview implementation

**Local preview verified. Hosted preview and live migration are not certified.**

**Deployment follow-up:** a real hosted build succeeded, then CF refused to
replace conflicting dashboard configuration. `deploy:cloudflare` now uses a
guarded prebuilt CF deployment instead of vinext's wrapper, which did not forward
the required synchronization/secret-file flags. It can securely synchronize the
four existing CI secrets into runtime secret bindings, and leaves the live domain
outside its allowed targets. See `docs/performance/cloudflare-deploy-sync-verification.json`.

The original `npm run build` still produces the Next.js application. A separate
`build:cloudflare` path produces a Worker named `canisterr-preview` using pinned
vinext and Cloudflare tooling. No account resource, credential upload, hosted
deployment, DNS change or live SQL migration was performed for this prototype.

## Changes

- Added Vite/Cloudflare configuration, build, local preview, dry-run and deploy
  commands. The build checks Node 22 and required public configuration early.
- Declared runtime secrets explicitly. The generator's assets-only environment
  did not make Supabase or TMDB credentials available inside workerd.
- Fixed native workerd's rejection of `cache: "force-cache"` for server TMDB and
  TVMaze fetches. Normal Next cache hints and the existing bounded TMDB cache
  remain in place. A browser check caught the resulting false-success movie
  page; the HTTP suite now requires the rendered movie heading.
- Added immutable-shell caching through Static Assets. Finite-TTL and private
  responses are excluded so mutable daily editions cannot become deployment-long
  snapshots. No additional storage/cache service is provisioned.
- Retained CommonJS project/test behavior by using `vite.config.mts`, rather
  than applying the initializer's global package module conversion. CSS Modules,
  Tailwind, existing layouts and local Dune fonts remain available.
- The toolchain requires React/React DOM/RSC 19.3.1. Both rendering paths were
  rebuilt after the update. A compatible satori/fflate patch removes the newly
  introduced transitive production advisory without downgrading the adapter.

## Validation

| Check | Result |
| --- | --- |
| Cloudflare production build | Passed |
| Original Next.js production build | Passed |
| Tests, including isolated SQL fixture | 58 passed, no skips |
| Local compiled workerd HTTP checks | 50/50, including visible movie heading |
| Mobile browser pages | Login, Dune, Under the Dome, Privacy; no page errors or horizontal overflow |
| Local private-file/API probes | 6/6 passed |
| TypeScript | Passed using `npm run typecheck` |
| Changed-file lint | Passed; pre-existing whole-repository lint failures remain |
| Production dependency audit | 0 advisories |
| Exact configured private-key scan | 0 matches across client assets and server bundle |
| Deployment validation | Dry run passed; nothing uploaded |

Evidence is in `docs/performance/cloudflare-preview-*.json`. Local HTTP duration
includes network waits and is not Worker CPU or a deployed free-tier benchmark.
The secret scan checks the configured private values, not every possible secret
format or all Git history. Browser checks used a temporary unauthenticated
session; no account edits, guesses, push sends or other user mutations occurred.

## Remaining gates

Cloudflare still needs the exact build/deploy commands, a working build token,
public build configuration and runtime secrets. Follow
`deployment/cloudflare/PREVIEW_SETUP.md`. Do not retry the old commands.

A hosted preview must then verify OAuth callbacks/session refresh, authenticated
mutations, list privacy, games and push delivery. Cross-instance public-data
caching/tag invalidation, scheduled-job replacement, and real CPU/memory/request
limits remain production migration work. The existing host keeps running while
these are checked. No 70–80% saving or guaranteed free hosting is claimed.
