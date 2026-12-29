# Infrastructure cost boundaries

Target: **₹0 additional hosting spend**, not a guarantee that any existing subscription/domain/email service becomes free. Current account plans, traffic distributions and invoices were not supplied. Nothing in this branch enables billing, changes plans, provisions a paid service or deploys.

| Service | Verified published free allowance / boundary | Design consequence |
| --- | --- | --- |
| Cloudflare Workers | 100,000 requests/day; 10 ms CPU/invocation; 128 MB isolate; 50 subrequests/request | Cold SSR, game fallback generation and push fan-out need measured headroom; low monthly requests alone do not establish feasibility |
| Cloudflare static assets | Can bypass Worker execution; keep hashed assets out of worker-first routes | CDN file delivery and dynamic origin invocations are separate counts |
| Supabase PostgreSQL/Auth | 500 MB database/project, 50,000 MAU on Free; unlimited API requests subject to resource/fair-use limits | Query egress/compute and index/cache table growth still matter; API requests are not a Firebase per-document read bill |
| Supabase Storage | 1 GB storage on Free; egress allowance documented separately | Keep posters/stills on provider CDNs; never duplicate the whole movie image catalogue into Supabase |
| Supabase egress | Documentation describes 5 GB cached + 5 GB uncached Free allowances | HTTPS database responses, storage and functions contribute; one bucket cannot automatically substitute for the other |

Sources: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [static asset billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/), [Supabase pricing](https://supabase.com/pricing), [Supabase bandwidth](https://supabase.com/docs/guides/storage/serving/bandwidth). Recheck at rollout; no currency conversion or account-specific price estimate is assumed.

## Historical traffic arithmetic, not a forecast

The earlier reported Vercel period was 496,000 invocations, 410,000 CDN requests and 208 minutes of active CPU. If spread evenly across 30 days, invocations average about 16,533/day, but peaks/bots can exceed that. 208 minutes / 496,000 is about 25.2 ms CPU per invocation **on Vercel**. This is not a Worker benchmark and cannot certify the 10 ms limit. Lower total CPU and meeting a per-invocation CPU cap are different goals.

A 70–80% reduction would turn 208 minutes into 62.4–41.6 minutes at equivalent traffic; these are target numbers only. Savings depend on the fraction of live traffic hitting each optimized path. Database aggregation, caching and client code splitting have different effects and cannot be added as independent percentages of the whole bill.

Request estimates should use:

`daily dynamic invocations = page visits × dynamic calls/visit + API refreshes + bots + scheduled calls`

Use actual cache-hit ratios and per-route cold/warm CPU when evaluating it. Most existing client Supabase reads go directly to Supabase and do not invoke Vercel/Workers at all. Reducing their payload helps Supabase egress and user performance, not necessarily hosting invocations. Likewise, Cache API hits still execute Worker code.

## Cost protections implemented

- No retry loops for TMDB errors/429; upstream circuit cooldown, ten-second timeout, concurrent request deduplication, eight active upstream slots and a 64-waiter cap with no-store 503/retry guidance.
- TMDB text cache capped at 8 MiB of estimated UTF-16 body storage, 1 MiB per entry and 500 entries; bounded stale-success fallback. This is a cache-text budget, not a measurement/cap of total isolate memory.
- Public query/path/append allowlists retained; search page range is now validated; streaming JSON bodies capped at 32 KiB for import search and 512 KiB for movie-cache writes.
- Game catalogue facts use a five-minute tagged server cache invalidated after edits; sessions, cooldown decisions, answers and auth are excluded from public caches.
- Concurrent notifications/profile reads coalesce; Realtime cleanup and hidden-tab fallback polling are retained. Event-driven updates still force freshness.
- Existing stats/DNA/honours revision caches remain private, and additive SQL aggregates reduce repeated row transfers after the migration is applied.
- Closed dialogs/tabs load on demand; sized CDN assets avoid redundant image transforms; the PWA skips background fetches for still-fresh public cache entries.

## Remaining operational work

- An isolate-local queue bound is **not distributed per-IP rate limiting**. Configure reviewed Cloudflare pre-Worker abuse rules/rate limits only after inspecting real traffic, respecting the available Free rules. Preserve verified crawlers, valid searches and Supabase auth callbacks. No account firewall changes were made.
- Request/body limits cannot prevent an attacker from consuming the entire account request allowance. Monitor URL cardinality, 4xx/429/503 rates, bot shares and cache misses.
- Supabase RLS/functions already scope direct reads. Do not expose service role to save one function invocation. Review `pg_stat_statements`, plans, index usage and database/table sizes through authorized administration before adding more indexes.
- Full histories, recommendation cohorts, broad social Realtime triggers, cold catalogue hydration and heavy games remain costs. Retained features must not be silently truncated or removed.
- Snapshots/indexes consume database storage and writes. Measure table/index sizes after migration; budget a bounded retention policy before enabling any automatic cleanup. No user rows, avatars, logs, cache tables or storage objects were deleted by this audit.
- Free project inactivity pauses and independent Supabase Realtime/Edge quotas still apply. No keep-alive traffic or paid upgrade was added to conceal those limits.
- Public static assets/informational pages and previously cached PWA metadata can remain useful during API outages, but an uncached page requiring a Worker cannot be guaranteed to work after the Worker quota is exhausted. A separate approved static fallback pipeline is needed for stronger guarantees.
