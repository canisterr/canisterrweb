# Cloudflare migration decision

**Preview implementation update:** the separate runtime work now provides a
compiled local Cloudflare preview using vinext, explicit secret bindings and
immutable-shell caching. See `deployment/cloudflare/PREVIEW_SETUP.md` and
`docs/performance/cloudflare-preview-verification.json`. No hosted deployment,
DNS change, live database migration or scheduler replacement is included.
The earlier audit and production cutover gates below remain the decision record;
statements about inactive templates describe the initial audit stage.

## Decision and approval boundary

Prefer **Architecture A: the full-stack application on Workers with static assets**, subject to a staging compatibility and CPU gate. Architecture B (Pages frontend plus API Workers) requires substantial routing, metadata, SSR and auth coordination changes for this App Router application. It is not a safe blanket `output: "export"` conversion.

No provider switch, account provisioning, DNS change, database migration or deployment has occurred. Review templates live in `deployment/cloudflare/`; they are intentionally inactive. Applying a new runtime/toolchain or moving scheduled jobs is an architectural change requiring the approval requested in the original task.

## Current official adapter guidance

[Cloudflare's current Next.js guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/) recommends **vinext**, describes it as beta, and requires compatibility review. It reimplements the Next API on Vite; it is not simply an unchanged Next build on another host. The optional local `vinext@1.4.9 check` returned 93% (20 supported, 1 partial, 1 flagged issue). The flagged CommonJS globals are confined to Node test scripts, not browser/server application modules. Partial image support is real. The scanner is static analysis, not a workerd build, runtime test, CPU benchmark, or percentage of working user features. See `docs/performance/cloudflare-compatibility-check.txt`.

[Cloudflare's OpenNext guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/) remains an alternative for existing applications. Registry metadata for `@opennextjs/cloudflare@1.21.2` requires Next `>=15.5.31 <16 || >=16.5.2`. The baseline 16.2.2 was excluded. The targeted security update to 16.5.3 now satisfies this version range, but this is not a runtime certification. The official feature table still flags Node middleware as unsupported; this application has Next's Node `proxy.ts`. Session refresh must be tested before choosing OpenNext, not disabled to make deployment succeed.

The proposed A staging path follows current vendor guidance with vinext. Keep OpenNext as an evaluated alternative if its proxy/cache compatibility is demonstrated and it achieves lower migration risk. Do not initialize either automatically in the working production checkout.

## Architecture comparison

| Concern | A: full-stack Worker + assets | B: Pages frontend + API Workers |
| --- | --- | --- |
| Changes | Adapter/toolchain/configuration, cache backend, scheduler, image delivery; existing app routes retained | Extract frontend, define API boundary/routing, recreate SSR/SEO/public dynamic routes and deployment coordination |
| Features | App Router, route handlers, SSR/ISR, metadata and client components supported in principle by adapters; validate exact behavior | Static shells work, but metadata and large dynamic catalogue require a separate rendering service/build pipeline |
| CPU | SSR, catalogue hydration, game generation, auth and JSON serialization still consume Worker CPU | Static HTML/assets bypass JS execution; APIs and any SEO rendering still consume Worker CPU |
| Invocations | Dynamic requests execute Workers; static assets can bypass them; Cache API hits still enter Worker code | Pages assets served directly; each API call invokes a Worker, and splitting existing endpoints can increase calls |
| Auth | Supabase HTTPS/cookies/bearer tokens retained; verify callback and proxy behavior | Same Supabase project; cross-origin/cookie/CORS coordination must be designed carefully |
| PostgreSQL | Existing Supabase PostgREST/RPC over HTTPS; no raw TCP pool/Hyperdrive required | Same backend, no reason to migrate data |
| Deployment | One app build, staged adapter rollout | Multiple deployments and rollback boundaries |
| Free sustainability | Unknown until cold and warm CPU/subrequest measurements; 10 ms is the primary blocker | Less rendering CPU for static frontend, but a significant rewrite and dynamic APIs still face the same limit |

## Runtime compatibility checklist

| Feature | Repository evidence / required verification |
| --- | --- |
| App Router, dynamic routes, RSC, metadata | Preserve HTML titles/JSON-LD, numeric/canonical redirects, 404/temporary-upstream behavior, movie/TV/crew and public-list/log visibility |
| Server Actions | No explicit `"use server"` modules found; verify future actions through adapter support rather than assuming static export compatibility |
| Route handlers | 40 API handlers in the initial scanner; use Web Request/Response, bounded streaming JSON; test error and private cache headers |
| ISR/data cache | Existing public fetch/`unstable_cache`/ISR is a key cost optimization; verify a real backend and cross-instance/tag invalidation, including `revalidateTag(tag,{expire:0})` after catalogue edits |
| Authentication | Existing Supabase browser singleton, current-user provider, session-cookie refresh, Google/email/password/reset/signup/profile completion and bearer checks retained; do not cache auth results or cookies publicly |
| PostgreSQL | No `pg` consumers found and unused driver removed; browser RLS reads and service-role HTTPS/RPC remain. Never bundle service role into client assets |
| Node dependencies | `web-push` uses Node HTTPS/crypto, `node:crypto` generates admin IDs; a successful import is insufficient proof of push delivery. Test real subscriptions only with a consenting test account |
| Environment | `NEXT_PUBLIC_*` values are build-time public configuration; runtime service-role/TMDB/VAPID/cron secrets must be provisioned separately. Verify process.env/bindings under the selected compatibility date |
| Images | Existing TMDB/sized TVMaze/flag CDN images bypass optimizer; set `CANISTERR_DIRECT_IMAGES=true` for approved Cloudflare previews. No paid Images binding is needed for this strategy |
| CSS, animation, fonts | Official generator must include the correct CSS Modules/Tailwind integration. Preserve local Dune font, mobile layouts and motion; no UI redesign was performed |
| Proxy | Matcher already excludes catalogue, API, assets; cookie-backed refresh retained. Validate exact adapter behavior; no auth bypass as a workaround |

[Cloudflare Node compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/) documents supported/partial APIs and nonfunctional stubs; a dependency's Node support does not guarantee Worker support.

## Free-tier gates

Official [limits](https://developers.cloudflare.com/workers/platform/limits/): 100,000 daily requests, 10 ms CPU per invocation, 128 MB isolate memory, 50 subrequests per request, six simultaneous outbound connections per request. Waiting for network I/O is not CPU time. The 10 ms CPU limit also applies to Free cron execution. Check account-specific limits again at deployment.

Cold full-stack rendering and JSON-heavy games cannot be assumed to fit. Require measured cold/warm p50/p95/p99 CPU comfortably below 10 ms, bounded memory, startup time, output size and subrequests using the actual compiled Worker. Local Node HTTP latency and gzip size are not substitutes. This audit does not include an adapter build or workerd functional/CPU certification; no activated configuration is presented as deployment-ready.

Static asset requests can be served without Worker execution. The [Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/) is per data center and still executes the Worker on incoming requests. The newer [Workers Caching](https://developers.cloudflare.com/workers/cache/) has different billing/request semantics, including counting requests normally free when enabled. Do not turn it on blindly to claim invocation savings. Also preserve Next's RSC/HTML variants; never cache a private response or a response with Set-Cookie via a blanket cache-everything rule.

## Scheduled and precomputed work

- Daily Cut already persists editions in Supabase through the existing Edge Function/scheduler; do not add another generator or enable AI spending.
- Existing Vercel jobs: games at 23:50 UTC; release reminders at 06:00 UTC. Keep `vercel.json` until an approved replacement is tested. No Cron Trigger is activated by these templates.
- Daily game catalogue expansion, language fallbacks, grid generation and push fan-out can exceed Free Worker CPU/subrequest limits. Move heavy generation to an approved existing scheduler/trusted build runner or redesign into precomputed bounded work before cutover. Calling a heavy Worker from Supabase cron does not evade the Worker CPU limit.
- Supabase stays the source of truth for snapshots, game sessions and editions. Missing-game fallbacks are retained for availability; never cache secret answers or sessions in a public route.
- Uploading service-role credentials to a new scheduler/GitHub environment needs explicit authorization. No credentials were transferred or new project created here.

## Go/no-go

Proceed only after the architecture, real cache backend and scheduler replacement are approved, an isolated preview passes auth/privacy/game/UI tests, and Worker telemetry fits Free. If any cold route regularly exceeds 10 ms, ₹0 full-stack hosting is not yet reliable. Keep current production serving while redesigning that hotspot; do not silently enable paid Workers or remove the feature.
