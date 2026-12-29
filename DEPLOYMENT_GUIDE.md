# Review, validation and deployment guide

**Current preview setup:** see `deployment/cloudflare/PREVIEW_SETUP.md` for the
implemented Cloudflare build and exact dashboard settings. The audit-stage notes
below are retained as history; no live hosting cutover has occurred.

Nothing has been deployed or pushed by this optimization task. Changes are on `codex/cloudflare-cost-optimization`. Keep production on its current deployment until the review/approval gates below pass.

## Local validation

Use Node 22 (`.nvmrc` and package engines). Public configuration and server secrets are described in `.env.local.example`; keep `.env.local`, `.dev.vars`, DB connection strings and service-role/VAPID/TMDB secrets out of source control and static assets.

```sh
npm ci
npm test
npx tsc --noEmit
npm run lint
npm run build
npm start -- --hostname 127.0.0.1 --port 3123
# In another terminal:
node scripts/smoke-infrastructure.mjs http://127.0.0.1:3123 /private/tmp/canisterr-smoke.json
node scripts/audit-infrastructure.mjs /private/tmp/canisterr-build-measurements.json
```

The SQL test is optional in ordinary `npm test` because it uses an isolated test engine, not a production dependency. To run it without changing application dependencies:

```sh
npm install --prefix /private/tmp/canisterr-sql-audit --no-audit --no-fund @electric-sql/pglite
PGLITE_TEST_MODULE=/private/tmp/canisterr-sql-audit/node_modules/@electric-sql/pglite/dist/index.js npm test
```

Tests do not edit real logs or generate production games. The HTTP suite checks read-only route rendering, cache headers, public SEO HTML and unauthenticated API denial. It cannot certify authenticated mutation flows by rendering a login shell. Review existing lint debt in `OPTIMIZATION_REPORT.md`; do not disable rules to make a dashboard appear green.

## Database change approval

1. Review the additive `supabase/migrations/202612240001_infrastructure_aggregates.sql`. It adds indexes and two read-only aggregate RPCs, restricted to `service_role`; it does not change auth, RLS, user records or projects.
2. Verify the existing project's migration history, real table schema, backups and current role grants. The read-only `limit=0` probe found `user_activity_versions` and `user_computation_cache` available, but did not certify their triggers/RPCs/RLS or execute a migration.
3. Test the migration on a disposable local database with representative data. Inspect `EXPLAIN (ANALYZE, BUFFERS)` and index sizes before production. Normal CREATE INDEX can wait for write locks; for large production tables, use individually reviewed `CREATE INDEX CONCURRENTLY` outside transactional migration execution.
4. Apply only after explicit approval to the **existing** Supabase project. No new project, data copy or direct DB credential in the browser is needed.
5. Verify anon/authenticated cannot execute either aggregate RPC, service role can, counts match original calculations, and all pre-existing RLS checks remain. Code retains a missing-RPC fallback for rolling deployment; other errors are not silently treated as permission to bypass access.

Do not run an unreviewed `supabase db push` against all pending migrations. This task did not change the live schema, storage objects, policies or user data.

## Existing-provider rollout

Deploying the ordinary Next build to Vercel is also a production action requiring approval. The security update uses Next 16.5.3; do not deploy an obsolete vulnerable runtime just to preserve an old adapter. Preserve existing env/secrets, callback allowlists, cron secret, scheduler and VAPID settings. Deploy to preview first and validate all flows below. Compare equivalent traffic over several days before asserting CPU savings.

## Cloudflare staging approval

Follow `CLOUDFLARE_MIGRATION.md` and `deployment/cloudflare/README.md`. Approve the adapter/toolchain, cache backend and scheduler design first. No active root Cloudflare configuration/deploy command was added, to prevent accidental provisioning/deployment. Do not connect a production Git branch to automatic deployment during evaluation.

In a disposable staging checkout, initialize the pinned adapter, keep existing Next scripts available, preserve generated CSS Modules/Tailwind integration and use a separate preview hostname. Disable indexing for staging. Add only explicitly approved Supabase redirect URLs; keep existing production auth flows and origin unchanged.

Configure public env during the build, secrets at runtime, `CANISTERR_DIRECT_IMAGES=true`, and verify the account remains Workers Free. Templates intentionally have no production routes, account ID, Images/R2/DO/queue bindings, cron trigger or paid resource creation. Do not activate a cache backend without understanding its separate quotas and private/RSC variant behavior.

## Required staging regression matrix

- Login by username/email/password, Google OAuth callback, signup, profile completion, verification, password reset, token refresh, sign-out and account switching.
- Feed, global/user/movie/crew search, private/followers/public profile and log visibility, bidirectional blocks, watchlists, recommendations and calendar/countdowns.
- Create/edit/delete a test log, review punctuation/spoilers, likes/comments, TV seasons/episodes and rating distributions. Use a consenting test account and disposable test data.
- Lists: public/private/shared, collaborators, sections, ranked ordering, featured-source privacy/deletion changes and immediate catalogue corrections.
- Stats filters, rewatches, honours notifications/pins, DNA/taste match and revision invalidation after activity changes.
- Reveal/Connection in every supported language, grid uniqueness/answers, attempts, progress, stale/retry behavior, anonymous versus signed-in sessions, UTC rollover and cooldowns. Never cache answer/session payloads publicly.
- Push delivery and preference changes, subscription cleanup, Realtime reconnect, hidden/visible tabs and no duplicate auth/notification read storms.
- Mobile/desktop UI, PWA install/offline, local Dune font, screenshot ticket, animation, provider-sized images and keyboard/focus behavior after deferred dialogs load.
- Canonical metadata/JSON-LD, numeric/slug redirects, public pages with and without cookies, private API no-store, no Set-Cookie on public shared responses, RSC versus HTML cache variants.
- Actual workerd cold/warm CPU, p95/p99 under the 10 ms Free cap with headroom, memory/startup/subrequests/bundle limits, throttling/429/503 behavior and static asset bypass.

## Scheduling and cutover

Do not remove Vercel cron or enable duplicate jobs before a replacement is verified. Daily Cut already has a Supabase scheduler. Games catalogue expansion and release-reminder/push workloads may need an approved trusted runner outside the 10 ms Worker envelope. Reusing Supabase cron to call an oversized Worker does not solve CPU limits. New secret destinations require approval.

Only after the full matrix and quota gates pass should deployment/DNS cutover be proposed for approval. Maintain a reachable previous deployment and database compatibility for rollback. See `ROLLBACK_PLAN.md`.
