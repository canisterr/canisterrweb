# Canisterr production readiness

**Subsequent local preview:** the isolated vinext prototype now builds and runs
in local workerd. See `CLOUDFLARE_PREVIEW_REPORT.md`. The initial stop decision
below is historical; hosted authentication, persistent caching, scheduling and
CPU gates still prevent a production cutover certification.

**Status: NOT READY FOR DEPLOYMENT to Cloudflare Workers.**

Branch: `codex/production-readiness`. All pre-existing uncommitted optimization work and the user's AGENTS.md update were preserved. No deployment, push, DNS change, paid service activation, live SQL migration or user-data deletion occurred.

## Significant incompatibility and stop decision

Installed Next.js is 16.5.3 with React 19.2.4 and Supabase/PostgREST, not Firebase. The current [Cloudflare guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/) recommends beta vinext. It is a Vite reimplementation; the previous 93% static check is not proof of runtime correctness. The [OpenNext feature table](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/) explicitly lists Node middleware as unsupported, while Canisterr's Next Node `src/proxy.ts` refreshes Supabase sessions. Its removal or an untested rewrite could break authentication. The earlier version-range blocker was resolved by the security update, but that does not resolve runtime compatibility.

**Following the mandatory stop rule, neither adapter was activated.** A stable compatible approach has not yet been demonstrated. The preferred eventual architecture remains one full-stack Worker plus static assets, rather than a Pages/API rewrite, but an actual adapter decision requires a verified isolated prototype. Config examples remain inactive, not ready-to-deploy configuration. Local Workers application testing and CPU profiling are blocked by this unresolved architecture decision, not claimed as passed.

## Verification evidence

This run reruns the production build, all existing/new unit and isolated SQL tests, TypeScript, ESLint and dependency audit; current outputs are summarized in `docs/performance/production-readiness-verification.json`. Earlier evidence is retained separately in `docs/performance/optimization-*` and must not be mistaken for a new full live test.

Earlier completed checks: 56 tests, 50 read-only local HTTP checks, desktop/movie and mobile/TV rendering, opening/closing authenticated log/list dialogs without submission, and a static compatibility scanner. Actual end-to-end registration/reset/OAuth/account switching, all language games, push delivery, production RLS matrix, and all authenticated mutations are **not certified**. Browser automation is unavailable in this audit session; mobile functionality was not newly tested.

Known lint debt: the prior controlled comparison found 57 errors under the upgraded toolchain on both original and optimized sources. Do not suppress compiler/effect rules or call this lint-clean. The current run's count is recorded with the verification artifact.

## Safe changes in this readiness pass

- `next.config.js`: add global `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`, retaining existing asset cache headers. No speculative CSP, camera/microphone restriction, or frame policy that might break existing features.
- `src/lib/tmdb.ts`: expire old failed-ID cooldown entries, bound their cardinality to 500 and clamp invalid/excessive Retry-After values. This addresses a long-tail memory-growth risk without removing search, metadata or games.
- `deployment/cloudflare/WAF_RULES.md`: actionable scanner/port rules, distributed edge rate-limit proposal, plan and bypass caveats. Nothing applied to the account.
- This report and verification/secret-scan artifacts. Existing application optimizations, templates, SQL and documentation from the previous task remain uncommitted and intact; see `OPTIMIZATION_REPORT.md` for their file-level descriptions. No dependencies were added/removed in this readiness pass.

## Security findings and remaining release gates

| Finding | Evidence / disposition |
| --- | --- |
| Environment/Git leaks | Current tracked/nonignored text files checked for the three configured server-secret values; no matches. Git history shows no tracked `.env`, `.env.local`, `.env.production` or PEM paths. See `readiness-secret-scan.json`; this is not a complete generic all-history secret certification. Never print/upload real values. |
| Dependencies | Prior targeted patches removed reported production advisories. Current full audit still has development-tool advisories; exact counts recorded in the new artifact. No `audit fix --force` or unreviewed framework switch. |
| Anonymous expensive work | Grid GET generates/stores a board for guests; daily fallback can expand data. Making everything require login would remove existing guest functionality. Precomputation/bounded guest generation and real distributed abuse enforcement remain release gates. |
| Push replay/content | `/api/push/send` verifies the sender and a recent matching notification, but client-supplied message/link plus repeat sends need an idempotent server-owned payload/claim design. Not approved as abuse-proof. |
| RLS/auth | Existing policies, private caches, server token verification and admin allowlists retained. Isolated SQL grants tests do not establish the live policies match every migration; a production/test-account privacy matrix is still needed. |
| CORS/CSRF | APIs principally use explicit bearer tokens and do not intentionally enable wildcard CORS. That reduces ordinary cross-site credential use but is not a blanket CSRF certification. Cookie callback/proxy flows and each mutation still require staging verification. |
| Distributed limits | In-memory queue bounds prevent runaway work in one isolate; they do not stop multi-isolate abuse. Zone WAF proposals require account validation and do not automatically protect alternate workers.dev origins. |
| Browser security | Basic response headers added; CSP needs report-only evaluation of images/fonts/OAuth/embeds before enforcement. Existing accessibility/UI issues were not redesigned. |

## API, database and resource assessment

The repository-wide inventory and every route decision are in `optimization-baseline.json`, `optimization-after.json` and `optimization-route-decisions.csv`. Main expensive paths remain game generation, cold catalogue/large crew serialization, honour/global analytics fallback, recommendation cohorts, full history hydration, linked-list resolution and push fan-out. No dynamic private route was publicly cached to reduce cost.

Previous safe changes already centralize/deduplicate TMDB, bound concurrency/queues/cache text, preserve ten-second timeouts and stale-success fallback, debounce/cancel specialized search, defer closed dialogs, coalesce notification/profile reads, use a live featured-list join, and introduce service-only SQL aggregates with rolling-deployment fallbacks. Supabase HTTPS clients remain direct where RLS is sufficient. No raw PostgreSQL TCP driver or replacement project is necessary. SQL is prepared separately in `202612240001_infrastructure_aggregates.sql`, not executed live.

No Firebase runtime SDK/import/config was found. The `ref()` games interface is a working Supabase compatibility layer, not unused Firebase code. No Vercel SDK remains. `vercel.json` contains two scheduled jobs; deleting it before an equivalent scheduler is verified would silently remove features. It is retained solely until job ownership/replacement is confirmed; the app runtime does not depend on Vercel APIs. Existing Vercel jobs must not be duplicated during cutover.

Earlier combined build measurements: client JS 4,522,567 → 3,985,462 raw bytes (11.9% smaller), movie/TV gzip entry sets about 9–10% smaller. They include a framework/security update and different Node versions, so they do not isolate the effect of code splitting. A synthetic 2,005-user population fixture reduced serialized row transfer from 84,211 to 50 bytes for one threshold. Neither result proves a production CPU/egress percentage.

## Environment names

Required core: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and either `TMDB_API_KEY` or `TMDB_BEARER_TOKEN`.

Feature/configuration: `CANISTERR_ADMIN_EMAILS` / optional `CANISTERR_ADMIN_UIDS`, `CRON_SECRET`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CANISTERR_DIRECT_IMAGES`. Daily Cut's existing feature flags/provider credentials remain documented in `.env.local.example`; do not enable paid inference or new generators. SMTP is configured in the existing Supabase project. `SUPABASE_DB_URL` is administration-only, never public/runtime browser configuration.

Public env is available at build time; service-role, TMDB, VAPID and cron secrets must be runtime server secrets. Verify the selected adapter's env handling and scan emitted assets before deployment.

## Exact commands and GitHub integration

Currently valid local Next checks (Node 22):

```sh
npm ci
npm test
npx tsc --noEmit
npm run lint
npm run build
npm start -- --hostname 127.0.0.1 --port 3123
```

There is deliberately **no currently verified Cloudflare build/deploy command for this repository**. Do not set dashboard build to `npm run build` and assume it produces a Worker. The unactivated examples and exact proposed generator steps are in `deployment/cloudflare/README.md`. After resolving compatibility, the official vinext workflow uses `npm run build:vinext` and `npx @vinext/cloudflare deploy`; those are **future commands requiring generated/tested configuration**, not scripts currently certified in this checkout.

GitHub automatic deployment is supported as an eventual workflow: connect only the intended repository, first select a dedicated preview branch, supply build public vars/runtime secrets separately, and configure the validated adapter build/deploy commands. Add a CI gate for tests/typecheck/build; resolve existing lint errors before making lint a green release claim. Restrict deploy-token access and expose no production secret to untrusted pull requests. Do not enable pushes to automatically deploy production until the preview gates pass. No GitHub integration, secret upload or deployment workflow was activated here.

## Dashboard and costs

Keep the existing Cloudflare zone/Hostinger registration and Supabase project. No DNS edits are needed for a local prototype. Use a preview hostname only after deployment approval, Workers Free, no paid bindings or automatic upgrade, `CANISTERR_DIRECT_IMAGES=true`, no Cache Everything on private/auth/API routes, and reviewed WAF/rate rules. Do not alter SSL settings blindly. Add Supabase callback allowlist entries only as a separately reviewed change.

[Published Free limits](https://developers.cloudflare.com/workers/platform/limits/): 100,000 daily requests, 10 ms CPU per invocation, 128 MB isolate memory and 50 subrequests/request. Common-journey cost estimates must distinguish static asset hits, Worker HTML/API requests and direct Supabase requests. For example, a catalogue visit can involve HTML/cache work plus viewer activity and catalogue lookup; direct RLS calls consume Supabase resources rather than Worker invocations. No authenticated journey request trace or actual Worker CPU measurement was collected in this pass, so no precise per-user usage or unlimited-free claim is made.

Historical 496K monthly invocations would average about 16.5K/day if spread evenly; it does not establish safe peaks or the 10 ms limit. Heavy jobs, imports and push fan-out need separate CPU/subrequest measurements and approved scheduling. Calling a heavy Worker from Supabase cron does not evade its limits.

## Release and rollback

Resolve the adapter/session-proxy issue first in an isolated prototype; then validate caching/tag invalidation, all auth/privacy/mutation/game flows, mobile UI and actual cold/warm Worker CPU/memory. Verify job replacement, distributed protection and SQL plans/grants before approving production deployment. Do not remove features to force Free compatibility.

Keep the existing production deployment reachable. Deploy preview only after approval; cut over the domain only after the release matrix passes and separate DNS/deployment approval. Additive SQL can remain through an application rollback; do not drop user/cache tables or loosen policies. Preserve security patches in any revert. Detailed recovery steps remain in `ROLLBACK_PLAN.md`.

**Final status: NOT READY FOR DEPLOYMENT.** Runtime compatibility, distributed protection, live authenticated regressions, existing lint debt and scheduler/CPU validation remain unresolved. Stop before architectural changes, as explicitly requested.
