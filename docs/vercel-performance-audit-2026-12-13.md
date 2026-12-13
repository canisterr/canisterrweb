# Canisterr Vercel performance audit — 13 December 2026

## Outcome and limits

The audit changed server execution and data fetching, without redesigning the UI or removing features. Existing uncommitted countdown, game-card, feed and featured-list changes were preserved.

| Measure | Before | After, locally verified |
| --- | --- | --- |
| Route patterns classified dynamic by production build | 58 | 39 |
| Static route patterns | 48 | 50 |
| SSG/ISR route patterns | 0 | 17 |
| Public catalogue/API requests passing through session-refresh proxy | Broad non-asset matcher | Public catalogue and all APIs excluded; APIs retain their own authorization |
| List metadata content enrichment | Every list item, plus supporting list data | First item only for normal public-list metadata |
| Grid catalogue scans in exhaustive matrix search | Up to 28,224 | At most 64 indexed actor/genre scans |
| Own-profile all-time statistics | Recalculate after short browser caches expire | Revision-validated Supabase snapshot; rebuild on activity change or expiry, once migration is installed |
| Honour recalculation | Each requesting visit/mutation | Revision cache capped at 60 seconds, once migration is installed |
| Production CPU / invocations | User supplied: 208 minutes / 496,000 | **Not measured: changes have not been deployed** |

The 19 fewer dynamic route patterns are a 32.8% reduction in *patterns*, not a claim of 32.8% less CPU. Production traffic weights matter. The detailed inventory of all 106 patterns is in [route-rendering-before-after.csv](performance/route-rendering-before-after.csv).

The source and production-mode local checks establish redundant work, not its share of the Vercel bill. No Vercel request breakdown, bot logs, cache-hit telemetry, production query plans or live database statistics were available. A 70–80% overall reduction is plausible only if the removed/cacheable work accounts for most current CPU. It is not a measured result or guarantee.

Vercel bills Fluid active CPU separately from waiting on I/O; eliminating network requests can reduce invocations and latency without a proportional CPU saving. Serving cache hits avoids origin work, but requests still reach the CDN. See [Fluid compute](https://vercel.com/docs/fluid-compute), [CDN cache](https://vercel.com/docs/caching/cdn-cache) and [Observability](https://vercel.com/docs/observability).

## Bottlenecks ranked before implementation

The ranking combines confirmed code paths with conditional traffic impact. Percentage estimates below apply to the affected work, not the entire project, and must not be added together.

| Rank | Evidence / bottleneck | Action | Expected impact and uncertainty |
| --- | --- | --- | --- |
| 1 | `src/proxy.ts` matched public pages and API reads; session cookies could cause authentication work on otherwise public requests | Narrow matcher to personal UI routes; skip refresh when no Supabase auth cookie exists | Removes proxy execution for excluded requests. Potentially high invocation impact if public TMDB/catalogue traffic dominates. Actual billed share unknown |
| 2 | 17 public metadata/client-shell page patterns rendered on every request | On-demand ISR or finite static generation, with public data separated from authenticated client activity | Warm pages avoid repeated rendering; 90–99% fewer renders on frequently revisited URLs is possible, but cold high-cardinality URLs do not benefit as much |
| 3 | Cinema Grid matrix search repeatedly filtered/sorted the catalogue inside 56×56 combinations | Pre-index actor/genre candidates, preserve seeds, solver, feature filtering and cooldowns | Up to 99.77% fewer repeated catalogue scans in exhaustive case. Synthetic sparse 160-film fixture: roughly 208–217 ms before, 1.3–1.7 ms after; easy matrix cases approximately unchanged. Not production CPU measurements |
| 4 | List metadata hydrated all titles; TV client and metadata could resolve the same public show separately; server movie search called a relative no-store API path | Metadata-only first-item read; React request memoization and public TV initial props; server search goes directly through TMDB transport | List enrichment N→1; fewer duplicate lookups and self-proxy calls. Depends on list length/traffic |
| 5 | Repeated honours and DNA hydration; profile visits repeatedly rebuilt statistics after local cache expiry | Private revision-based Supabase computation cache and own-profile snapshots | Cache hits skip the full computation/hydration. Stats arithmetic was largely browser work, so its direct Vercel CPU savings must not be overstated |
| 6 | Equivalent append lists generated different TMDB keys; repeated invalid IDs could hit upstream; normalized movie map had no bound/expiry | Canonical query keys, short negative caching, 250-entry/24-hour normalized movie cache | Avoids duplicate/missing-title work, bounds process memory; unique-ID bot sweeps still miss |
| 7 | Notification fallback polling continued in hidden tabs | Skip hidden refresh, refresh on visible | Primarily Supabase/browser savings; notifications already use a shared realtime subscription |

## Every previously dynamic page

Only public data or an unauthenticated client shell is shared. `generateStaticParams() { return [] }` enables generation on first visit; it does not enumerate the whole catalogue at build time. The game kinds are the finite exceptions generated at build time.

| Previously dynamic page pattern | After | Reason / freshness |
| --- | --- | --- |
| `/movie/[id]` | ISR | Public metadata, schema and initial movie data; layout ceiling 24h, **observed effective TTL 5m** because shorter cached dependencies govern route revalidation |
| `/movie/[id]/reviews` | ISR shell | 24h; reviews and user activity remain live client reads |
| `/tv/[id]` | ISR | Public TV metadata/initial props share a memoized resolver; ceiling 6h, **observed effective TTL 5m** |
| `/tv/[id]/seasons` | ISR shell | 6h; query hooks isolated under Suspense |
| `/tv/[id]/seasons/[season]` | ISR shell | 6h; episode/activity UI remains client-driven |
| `/crew/[id]` | ISR | Public person/catalogue data, 24h |
| `/dailycut/[date]` | ISR | Stored public edition, 1h |
| `/games/[kind]` | Static | Reveal, Connection and Grid shells; category query parsed in client Suspense boundary; answers/sessions stay dynamic |
| `/passport/discover/[country]` | ISR | Public country discovery, 24h |
| `/profile/[username]` | ISR shell | Username-derived metadata, 1h; no private profile payload rendered into shared HTML |
| `/profile/[username]/movie-personality` | ISR shell | Inherits same public shell policy; personalized data stays client-side |
| `/profile/[username]/shared-movies` | ISR shell | Same |
| `/logs/[id]` | ISR shell | Identifier-derived metadata, 1h; private log access remains client-side |
| `/log/[username]/[slug]` | ISR shell | Public title-derived metadata only, 1h; no authenticated log body cached |
| `/user/[username]` | ISR shell | Legacy profile route, 1h |
| `/user/[username]/log` | ISR shell | Legacy diary alias, 1h |
| `/user/[username]/logs` | ISR shell | Legacy diary alias, 1h |
| `/lists/[id]` | Dynamic retained | Public/private/collaborator state can change immediately; metadata checks access on request |
| `/lists/[id]/add-items` | Dynamic retained | Inherits live list metadata/access handling; editing cannot share personalized responses |
| `/auth/callback` | Dynamic retained | Cookie/session exchange; route handler rather than a content page |

Root layout does not call `cookies()` or `headers()`. The server cookie helper remains in `src/lib/supabase/server.ts` for authentication; it was not moved into public layouts. Query-parameter observers for movie/TV are isolated under Suspense while the main public body still renders server HTML. Production HTTP checks caught missing boundaries and a server relative `no-store` search that the build alone did not catch; both were corrected.

Other routes were already static shells, including `/dashboard`, `/lists`, `/profile`, account settings, `/games`, `/all-movies` and `/movie-matcher`. Making those shells static again would not eliminate their authenticated client API/Supabase work. Existing `/dailycut` (5m), archive (1h), sitemap (6h) and preview API (5m) caching is retained.

## All 38 previously dynamic API patterns

| API patterns | Decision |
| --- | --- |
| `/api/homepage-posters` | Static GET + hourly ISR |
| `/api/login-poster` | Static GET + five-minute ISR; public admin-curated assets only |
| `/api/tmdb/[...path]` | Remains a handler for variable paths/queries; public CDN TTLs and upstream caches; no session-refresh proxy |
| `/api/search-movies` | Public GET CDN 120s; existing authenticated POST catalogue writes retained; server rendering bypasses self-proxy |
| `/api/tmdb/import-search` | Keep separate import behavior/security; not blindly merged with ordinary search |
| `/api/games/search` | Existing public CDN 300s retained; no session-refresh proxy |
| `/api/games/daily`, `/api/games/guess`, `/api/games/grid` | Dynamic: sessions, answers, guesses, streaks and cooldowns; never shared public response caching |
| `/api/dna/[userId]`, `/api/taste-match` | Current privacy/follow/block checks on every request; private no-store response, service-owned aggregate cache behind those checks |
| `/api/honours` | Dynamic authorized reads/writes; revision cache avoids repeated calculation, not authorization |
| `/api/taste-signatures` | Dynamic privacy-aware recommendation candidate selection; existing precomputed signatures retained |
| `/api/home-featured-lists`, `/api/canisterr-collections` | No-store; resolve linked lists against current public access. Collections previously risked retaining private/deleted linked-list snapshots in a public cache; live resolution fixes that boundary |
| `/api/lists/[id]`, `/api/lists/access` | Dynamic access/collaborator/private data; no shared personalized cache |
| `/api/content-activity` | Dynamic viewer-specific social/privacy filtering; added matching watched-content index, no public cache |
| `/api/account/data`, `/api/account/delete`, `/api/account/logs` | Private export/deletion/import operations; retain authorization and dynamic execution |
| `/api/auth/complete-signup`, `/api/auth/ensure-profile`, `/api/auth/username-login` | Authentication/account mutations; dynamic |
| `/api/admin/access`, `/api/admin/analytics`, `/api/admin/api-health`, `/api/admin/daily-cut`, `/api/admin/featured-lists`, `/api/admin/games`, `/api/admin/login-poster`, `/api/admin/reports` | Administrative authorization and current data/mutations; dynamic. Analytics bulk scans remain an admin-only hotspot |
| `/api/cron/games`, `/api/cron/release-reminders` | Secret-protected scheduled mutations; dynamic |
| `/api/push/send`, `/api/push/subscribe`, `/api/reports`, `/api/usernames/sync` | Authorized mutations/notifications/reporting; dynamic |

A dynamic build marker does not mean every GET reaches a function: handlers with valid public CDN headers can already be cached at Vercel. Conversely, browser `no-store`, unique session queries, cookies or a cache miss can still invoke an origin. Verify production cache status rather than counting route names alone.

## TMDB and persistent content caching

The existing transport already limits upstream concurrency to eight, coalesces matching in-flight requests, bounds its response map at 500 entries, and uses Next's persistent fetch cache. These mechanisms were retained.

| Public data | Transport TTL |
| --- | --- |
| Movie/TV/person details, credits and image endpoints | 24h |
| Popular and similar | 6h |
| Trending | 1h |
| Discover | 10m |
| Search | 5m |
| Multi-search | 6h |
| Genres | 7d |
| Watch providers | 24h |
| 404 / 410 | Process negative cache 5m; proxy browser 60s/CDN 5m |
| Temporary failures, 429/5xx | Not converted into persistent successful cached data |

`append_to_response` is normalized as a trimmed, deduplicated, sorted set. Query parameters are sorted. Distinct actual append sets remain distinct entries; merging them blindly would change payload cost and semantics. The browser catalogue's single shared in-flight request was changed to a map keyed by query and limit, preventing one concurrent search from receiving another search's result.

Normal public search GETs may use browser/CDN caching; authenticated catalogue writes retain their existing checks. Server movie resolution no longer calls the relative browser catalogue endpoint or performs its write-through path during ISR. TMDB credentials remain server-only; caller-supplied `api_key` is discarded and proxy allowlists remain intact.

The normalized movie-detail map is now bounded to 250 entries with a 24-hour lifetime. Browser persistence already has its own TTL. Process maps are accelerators, not durable cross-instance storage.

## Precomputation, statistics and jobs

- **Daily Canister / Daily Cut:** already generated outside page views into Supabase by `supabase/functions/generate-daily-cut`, scheduled by the existing Daily Cut SQL cron. Public readers consume stored editions. Added dated-page ISR; did not introduce duplicate generation jobs or AI calls.
- **Daily games:** the existing Vercel cron at `23:50 UTC` seeds a category catalogue and prepares the next daily games. Stored `game_daily` data is reused. Missing/language-expansion fallback still runs on demand; this audit does **not** claim every language/difficulty is now completely precomputed. Grid sessions remain unique and are generated with the cheaper indexed algorithm.
- **Trending/public catalogue recommendations:** existing TTL-cached TMDB trending, discover and related data are reused. Public poster endpoints now prerender. No separate Supabase mirror of all TMDB content was added without evidence of a remaining upstream-cache bottleneck.
- **Personal recommendations:** taste signatures already persist in Supabase and update after relevant activity. Viewer-specific candidate selection and visibility still run per authorized request. Publicly caching that personalized result would be incorrect.
- **Own-profile all-time statistics:** read a private persistent snapshot if activity revision and local calendar day match. Otherwise compute from fresh source data and save with revision comparison; incomplete metadata results are not persisted. Log, taste, metadata, relevant profile, follow and honour-pin changes invalidate versions. Filtered stats and other users' profiles retain existing privacy-aware calculation. This is **invalidate on write, lazily recompute once on next read**, not an eager recomputation job on every mutation. It avoids repeated unchanged visits while avoiding a large computation inside every import-row trigger.
- **Honours/DNA:** service-role-only computation snapshots are invalidated by revision. Honour reuse is limited to 60 seconds because global eligible-user counts can change independently; cache hits do not replay newly-unlocked celebrations. DNA caches aggregate results rather than publicly caching raw logs.
- **Notifications:** shared realtime channel retained; fallback polling skips hidden pages and refreshes when visible. Countdown's 60-second timer is client-only and was not mistaken for billed server CPU.
- **Release reminders:** existing `06:00 UTC` cron retained. Its deliberate fresh movie check and admin API-health no-store probes serve correctness/diagnostic purposes and were not blindly cached.

## Supabase migration and query review

[202612130001_computation_cache.sql](../supabase/migrations/202612130001_computation_cache.sql) adds:

1. `user_activity_versions` and `user_computation_cache`, with row-level security and no direct anon/authenticated table grants.
2. Activity revision triggers and own-user stats RPCs. A compare-and-save guard rejects stale revisions, including concurrent activity changes. Authenticated callers can only read/save their own stats key; they cannot populate service-calculated DNA/honours keys.
3. Partial indexes matching watched content activity, pending release reminders, accepted following relationships and public-list updated ordering.

**The migration has not been applied to live Supabase.** Isolated PostgreSQL tests passed. Code falls back to its original calculation path if the schema is absent. Apply the migration before expecting persistent-statistics/DNA/honours cache savings; until then missing-table/RPC checks add a small amount of overhead. Index creation should be scheduled with awareness of table size and PostgreSQL write-lock behavior; production lock duration and query-plan improvements were not measured.

Existing user/watched/watchlist/content indexes were reviewed before adding these predicate-specific indexes. No speculative broad indexing or schema replacement was performed. `EXPLAIN (ANALYZE, BUFFERS)` against representative production data is still required to validate planner choices.

Payload observations and retained limits:

- Metadata-only public-list reads now request one ordered item instead of hydrating the whole list and collaborators.
- Public TV initial props reuse server resolution; private viewer activity remains separate.
- `/crew/287` smoke response was about **525 KB uncompressed**, movie about **113 KB**, TV about **89 KB**. A future compact credit/person DTO could reduce serialization/transfer; it was not removed speculatively because the client uses those fields.
- DNA still considers the existing maximum 300 logs. Full-history imports, `select('*')` log paths, all-user honours eligibility scans and admin analytics full scans remain scaling concerns. Silently truncating these further would compromise features.
- `/api/taste-signatures` reads up to 2,000 candidate profiles before applying privacy filtering. Materialized candidate cohorts or pagination require separate product/correctness work.
- New per-row revision triggers add small writes during imports; they do not execute statistics calculations or outbound network requests inside PostgreSQL.

## Crawler and security review

Robots rules already discourage crawling private/app/API surfaces while preserving movie/TV public discovery. Robots are advisory, not an authorization or abuse-control boundary. Public TMDB proxy paths/parameters are allowlisted and bounded; existing query/page limits remain. Short negative caches reduce repeated invalid-ID requests, and ISR reduces repeat catalogue rendering. Requests for many different uncached IDs can still consume CPU.

Actual bot share, user agents, country distribution, 404/429 rates and URL cardinality could not be audited from source. No crawler was blocked on guessed user-agent rules. Use Vercel request/firewall logs to distinguish search crawlers, unfurl bots, scraping and real users before configuring rate limits. Preserve verified search crawlers and normal search flows.

Private boundaries retained or strengthened:

- No shared cache contains sessions, bearer tokens, notification bodies, private list content or authenticated activity responses.
- Public catalogue HTML does not require cookies. Smoke requests with a dummy Supabase auth cookie still returned public cached content without `Set-Cookie`.
- API authorization remains within handlers; removing their session-refresh proxy does not grant access.
- DNA/taste-match enforce current profile/log visibility, accepted follows and bidirectional blocking before any computed cache read. Cached values cannot bypass a subsequent privacy change.
- Linked featured collections resolve current source-list visibility instead of serving stale public snapshots.
- No service-role key, TMDB credential or auth result was added to public response data.

## Verification

- Baseline and final `npm run build`: passed on Next.js 16.2.2, including TypeScript checking. Read the installed Next guides before the caching changes.
- Existing TMDB, honours, Daily Cut and list-access tests plus added regressions: **35/35 passed**.
- Added tests cover canonical append keys, negative-cache/transient-failure handling, revision invalidation, concurrent mutation, missing-schema fallback, privacy/follow/block access, proxy scope, deterministic grid matrix/fallback outputs and cooldown exclusions.
- SQL executed in an isolated PostgreSQL-compatible PGlite instance: migration syntax, insert/update/delete invalidation, own-user snapshot read, stale-write rejection, cross-user separation and anonymous permission denial passed. This does not substitute for migration testing against every production schema/data edge case.
- Targeted ESLint check on new cache/security/query-observer helpers, grid route, game shell and performance tests: passed. `git diff --check`: passed.
- Final production-mode HTTP suite: **22 requests across 11 routes**. Public routes returned 200 and cache hits on repeated reads; unauthenticated honours returned 401. Movie/TV responses retained titles and JSON-LD. See [production-smoke-results.json](performance/production-smoke-results.json). Local `x-nextjs-cache` proves Next behavior, not a deployed Vercel CDN hit ratio.
- Authenticated browser mutations, every game category's live puzzle, production bots and production query plans were not exercised with real accounts. Pure game regressions preserve generated outputs; no test claims these unperformed checks.
- Local host uses Node 20.20.2 and emits Supabase's Node deprecation warning; `package.json` already requests Node 22. Confirm the deployment uses Node 22. No dependency/runtime upgrades were slipped into this audit.

## Expected savings and rollout measurement

| Goal scenario at equivalent traffic | Active CPU | Function invocations if reduced by the same fraction |
| --- | --- | --- |
| Reported baseline | 208 min (3h 28m) | 496,000 |
| 70% saving target | 62.4 min | 148,800 |
| 80% saving target | 41.6 min | 99,200 |

These are target arithmetic, not forecasts. If optimized work is fraction `f` of current CPU and fraction `h` of that work is avoided, the saving is approximately `f × h`. For example, `f=80%` and `h=95%` gives 76%; `f=40%` gives only 38%. Grid, metadata and caching savings overlap and must not be double-counted. The 410,000 CDN requests will not fall by 70–80% merely because origin CPU falls.

Before production rollout, apply and verify the computation-cache migration, preserving RLS/grants. Deploy through the normal review workflow. No push or deployment was performed as part of this audit.

Compare equivalent traffic over several days, recording per-route requests, active CPU, invocations, cache HIT/MISS/STALE, response status, `Set-Cookie`, database timing and bot classification. Warm a small representative movie/TV/crew set, verify SEO HTML and private-user isolation, then check the cold long-tail separately. Keep auth/private/API mutation responses out of shared caches. Administrative poster changes can take up to the configured five-minute/hourly revalidation interval to appear on cached public endpoints.

If savings remain below target, prioritize observed hot routes: bot-driven cold catalogue misses; honours global eligibility scans; large activity/recommendation candidate reads; missing daily-game language precomputation; and payload serialization. Those require measured traffic/query evidence and targeted follow-up, rather than removing features or weakening privacy.
