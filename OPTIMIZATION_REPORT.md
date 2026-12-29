# Canisterr optimization results

Changes are isolated on `codex/cloudflare-cost-optimization`, starting from `f856213`. The current Supabase project, authentication flows, RLS policies, data and visual design remain in place. No production deployment, DNS/billing change, SQL migration, data deletion or GitHub push was performed by this task.

## What changed

| Area | Before | Implemented behavior |
| --- | --- | --- |
| Honour population | Download global users/unlocks on each recalculation; repeat per-achievement writes | Check shared persisted freshness (60s), coalesce population refresh, use a service-role-only SQL aggregate after migration, batch unlock/notification writes |
| Individual honours | Full `select('*')`, default row cap, follow-ID payload just to count | Select consumed log columns, paginate complete history in a deterministic order, request exact following count without row bodies |
| Admin analytics | Paginate full user/log tables and aggregate in JS | One constant-size SQL aggregate response after migration, with authorized missing-RPC fallback and existing five-minute process cache |
| Featured list source | Parent privacy read then separate preview-item read | One live public-parent join with ordered embedded preview limited to three items; deleted/private sources are still excluded immediately |
| Game catalogue | Entire catalogue read on every daily/grid request | Five-minute tagged server cache of title facts, full pagination, immediate invalidation after catalogue edits; sessions/answers/cooldowns excluded |
| Game DB filters | Load cooldown history and filter in JS; overfetch date sessions | Push active-cooldown and category/kind filters into SQL; no public caching of progress |
| Notification startup | Initial load/subscribe/visibility events could overlap identical reads | Same-auth-version reads coalesce; database events force a fresh read; account changes and unsubscribe still invalidate old results |
| Profile/auth reads | Repeated auth events could overlap full profile reads; construct many server clients | Coalesce concurrent same-user/token profile reads, force `USER_UPDATED` freshness, guard stale account-switch/profile-completion work; reuse only stateless service client construction, never bearer authorization results |
| Public TMDB | Existing centralized cache/dedupe/eight slots, count-only memory bound, unlimited waiters; signaled calls bypassed timeout | Preserve existing caching, add 8 MiB estimated body-text budget/1 MiB entry cap, 64 waiters, bounded stale-success fallback on 5xx, combine caller cancellation with timeout; no retry storm |
| Search/requests | Callback identity could restart generic search; stale result after clear; weak page validation | Stable callback access, invalidate obsolete results, optional abort signal, page range 1–500, streaming JSON caps; existing specialized hook's debounce/cancellation retained |
| Browser code | Closed movie/TV dialogs and inactive profile honours/cinema-card code in initial route imports | Deferred interaction imports; first-open wrapper keeps existing dialog state after closing |
| Images/PWA | Some already-sized CDN images transformed; fresh PWA cached data still scheduled background fetch | Bypass transforms for sized TVMaze/flags; optional Cloudflare direct-image flag; skip fresh public SW fetches and reject private/no-store cache insertion |
| Dependencies | Unused axios/recharts/pg, vulnerable direct runtime packages | Remove confirmed unused packages; targeted Next 16.5.3, DOMPurify 3.5.2, Zod 4.6.7 and compatible source-map/subprocess patches; no adapter added to the app |

The new SQL migration is **not applied**. SQL aggregate savings require approval and application to the existing database. Rolling-deployment fallbacks keep current features available; the existing private computation-cache tables were confirmed available by read-only HEAD requests with `limit=0`. This does not certify migration history, triggers, permissions or snapshot hit rates.

## Measured before/after

| Measurement | Before | After | Interpretation |
| --- | ---: | ---: | --- |
| All emitted client JS, raw bytes | 4,522,567 | 3,985,462 | 11.9% smaller combined build output |
| Sum of independently gzipped client chunks | 1,416,488 | 1,296,988 | 8.4% smaller; not one page's network transfer |
| Movie route entry JS, gzip bytes | 204,517 | 185,371 | 9.4% smaller initial entry set |
| TV route entry JS, gzip bytes | 200,083 | 180,508 | 9.8% smaller initial entry set |
| Profile route entry JS, gzip bytes | 227,195 | 214,804 | 5.5% smaller initial entry set |
| Prerendered concrete routes | 55 | 55 | No blanket export or loss of personalized/SEO features |
| Linked featured preview DB reads | 2 | 1 | Joined parent/three-item preview, exercised by regression test |
| Concurrent notification startup read fixture | Multiple overlapping triggers | 1 query | Exact module test; later events/account changes remain fresh |
| Honour population fixture payload | 84,211 bytes of user rows | 50 bytes of aggregate | Synthetic 2,005-user, one-threshold fixture; not measured production egress |
| Existing tests | 42 passed | 42 retained + 14 new checks = 56 passed | Includes isolated SQL and access-grant tests |
| Read-only local production HTTP checks | 49/50 | 50/50 | Baseline had one transient first crew lookup 404; repeated/final checks succeeded |

Build measurements include layouts/error entry chunks and unique `entryJSFiles` per route, not lazy chunks fetched after opening a modal. Deferred modules add requests when first opened; they were not removed. See `optimization-baseline.json`, `optimization-after.json` and HTTP/SQL artifacts under `docs/performance/`.

The baseline used host Node 26/Next 16.2.2; final verification uses declared Node 22/Next 16.5.3. These are observed combined build deltas, **not an isolated benchmark attributing all savings to code splitting**. Compilation wall times also vary with warm build caches and are not reported as CPU savings.

There is no measured production Vercel CPU/invocation reduction, Supabase egress total, authenticated-session request count, browser loading score or Worker CPU result. The artifacts explicitly distinguish local Node HTTP wall time from CPU and billing. A 70–80% overall infrastructure reduction is not established.

## Rendering decisions for every route

`docs/performance/optimization-route-decisions.csv` lists 108 generated route entries with before/after build markers and decisions. No public catalogue route was converted to a personalized SSR response, and no auth-dependent response was put into a public cache.

- Movie/TV public HTML and resolution remain hourly ISR/cache; crew remains daily ISR. Root layout stays free of request cookies/auth. Client activity remains separate.
- Daily Cut editions/archive and public poster endpoints retain their existing cached/static strategies. Shared editions are already generated in Supabase outside page visits.
- Dashboard, games shell, lists, watchlists, profile settings, recommendations/calendar and other personalized shells already prerender/client-load data. Replacing them with new SSR would add work.
- Private list/log/profile metadata stays request-time where current visibility matters. API bearer checks, admin/cron gates and per-owner progress remain dynamic.
- Proxy matcher already excludes public catalogue/APIs/assets and skips session refresh for guests without auth cookies. It was preserved.

## Supabase, security and privacy

- No Firebase runtime imports, SDK or active configuration were found; the `ref()` game wrapper is a working Supabase adapter and was not removed. No new Supabase project or data migration was introduced.
- Existing secure browser reads/writes continue directly through Supabase using RLS. Trusted moderation, aggregate jobs, private visibility combinations and credentialed TMDB access stay server-side; no extra API layer was added around ordinary client operations.
- Reviewed privacy/follow/block/list/notification policies were preserved. New aggregate RPCs have a fixed search path, no public/anon/authenticated execute grants, and isolated role tests. No permissive policy replacements.
- Proposed indexes cover user creation timestamps, active cooldown lookup and watched-user aggregates. Their production planner effects, storage overhead and lock duration require review; none was applied live.
- Built static/public assets were scanned for the three configured server secrets with no exact-string leaks detected across 149 text assets. No secret values/hashes were stored in reports. This is not a substitute for semantic security review.
- Final registry audit reports **0 production dependency advisories** and 11 development-tool advisories (2 high, 9 moderate, 0 critical). These are package-audit results, not proof of complete application security. Remaining tool advisories are tracked, not hidden by a forced upgrade.

## Validation and its limits

- Node 22 production build: passed. TypeScript: passed. `git diff --check`: passed.
- All 56 tests: passed, including existing TMDB/honours/Daily Cut/list/privacy/grid regressions and new concurrency, account isolation, pagination, bounded cache/queue/JSON, cancellation, featured join, PWA freshness, catalogue invalidation and SQL permission/count checks.
- SQL migration executed twice in isolated PostgreSQL to check idempotence; tested >1,000-user counts, watchlist exclusion, UTC activity boundaries, unchanged source rows and anon/authenticated denial/service-role access. No live migration or production EXPLAIN was executed.
- Local production HTTP suite covered home/info/app shells, movie/TV/crew, public poster APIs, private admin/honours denial and invalid proxy paths. Movie/TV/crew retained SEO JSON-LD and no Set-Cookie on public responses with an audit cookie.
- Browser: inspected desktop Dune and mobile TV detail layouts, opened/closed deferred movie log and list dialogs using the existing session without submitting data, and observed no browser console errors in those checks. Restored viewport and closed the temporary tab. This does not certify every authenticated mutation or every game/language.
- Lint does **not** pass: old ESLint config reported 7 errors/307 warnings; the updated rules report 57 errors on both the untouched baseline snapshot and optimized tree. Grouped comparison found zero new error groups. See `optimization-lint-comparison.json`. No rules were disabled to conceal existing React/effect/style debt.
- Cloudflare: official limits and package peer ranges checked, vinext static compatibility scanner run, inactive configs prepared. No full adapter/workerd build, runtime feature certification or 10 ms CPU/memory measurement has been performed. Do not call this production-ready on Workers Free.

## Remaining bottlenecks and required decisions

1. Cold catalogue hydration/large crew payloads, dynamic game generation/category fallback/grid solving and push fan-out can exceed Workers Free CPU/subrequest limits. They need actual runtime profiling and potentially approved scheduler/precomputation work.
2. Apply the reviewed additive aggregate migration only after approval; inspect production query plans and database egress/storage before claiming SQL savings. Existing revision-cache table presence alone does not prove cache correctness/hit rate.
3. Recommendation cohorts, full profile/history hydration, list-detail content N+1 patterns and some broad social Realtime listeners remain scaling work. Removing data/listeners or lowering limits blindly would change features. The failed-movie-ID cooldown map also needs a cardinality bound for hostile long-tail traffic.
4. Per-isolate queue bounds are not distributed bot protection. Real bot/request/cache data is still needed before configuring pre-Worker rate limits or crawler rules. Robots are not an enforcement mechanism.
5. The official recommended adapter is beta vinext; OpenNext's version constraint is now met, but proxy/session and real cache compatibility still require staging. Architecture A avoids the much larger Pages/API split, but no ₹0 reliability guarantee is justified until actual Worker CPU passes.
6. Existing UI/a11y/lint issues and remaining development-tool advisories are recorded. Do not mix a wholesale UI rewrite or compiler-rule cleanup into this infrastructure rollout.

Review `OPTIMIZATION_AUDIT.md` for priority/evidence, `CLOUDFLARE_MIGRATION.md` for architecture/gates, `INFRASTRUCTURE_COSTS.md` for quota math, `DEPLOYMENT_GUIDE.md` for approved rollout steps, and `ROLLBACK_PLAN.md` for recovery. Production database application, runtime initialization and deployment remain separate approval steps as requested.
