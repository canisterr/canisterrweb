# Canisterr infrastructure audit

Scope: existing Supabase project, PostgreSQL, Next.js 16.2.2, React 19, TMDB and TVMaze. Baseline commit `f856213`. Work is isolated on `codex/cloudflare-cost-optimization`. No production deployment or database migration is authorized by this audit.

## Baseline and evidence

The repository-wide inventory is in `docs/performance/optimization-baseline.json`; it covers source files, routes, queries, subscriptions, auth calls and build entry chunks. Manual review prioritizes the paths below. Static analysis does not measure production traffic or prove every feature was exercised. The initial production build, type check and 42 existing tests pass. Full-repository lint has 7 pre-existing errors and 307 warnings, including inactive duplicate source files. No production Vercel/Supabase telemetry or query plans were provided.

The active application has no Firebase SDK dependency or Firebase runtime imports. Its `games/supabase-db.ts` provides a compatibility-style `ref()` interface backed by PostgreSQL, not Firebase. Removing it would break games. Historical setup documents may describe earlier architecture; these are not live connections.

## Prioritized findings before changes

| Priority / severity | Location | Finding and recommended action | Expected impact, not a measured bill saving |
| --- | --- | --- | --- |
| 1 / high | `src/lib/server-honours.ts` | Every cache-miss recalculation downloads global users/unlocks and performs one write per unlocked achievement. Aggregate populations in PostgreSQL, share short-lived aggregates and batch writes; preserve notifications and rarity. | Avoid O(global population) egress/JS loops and O(achievement count) write requests. Requires additive SQL migration for aggregate fast path. |
| 2 / high | `src/app/api/admin/analytics/route.ts` | Admin scans/paginates entire user and log tables into JS. Replace with service-role-only SQL aggregate, retain rolling-deployment fallback. | Constant-size response and one database request instead of full-table payloads. Admin-only; total impact depends on traffic. |
| 3 / high | `src/app/api/games/daily/route.ts`, `src/lib/games/supabase-db.ts` | Daily reads load entire catalogue/cooldowns and validate/repair puzzles; grid generation remains CPU-heavy. Precomputed games exist, but language/category fallbacks remain expensive. | A major Workers Free blocker. Do not cache personalized sessions or secret answers publicly; further precomputation needs game-wide correctness testing. |
| 4 / high | Supabase migrations and `src/lib/profile.ts` | Existing revision-aware stats cache only helps when its migration exists live; production installation unverified. Full history/stats queries remain large. | Apply/verify existing private snapshot migration after approval; do not silently truncate history or cache private aggregates publicly. |
| 5 / medium | `src/lib/notification-subscription.ts` | Auth callback, initial load, Realtime subscribe and visibility changes can overlap identical 100-row reads. | Coalesce only concurrent reads within the same auth version; keep new events and account changes fresh. |
| 6 / medium | `src/components/CurrentUserProvider.tsx` | Repeated Supabase auth events can trigger repeated full profile reads. | Coalesce concurrent profile requests; preserve `USER_UPDATED`, sign-out/account-switch and incomplete-profile flows. No server token verification bypass. |
| 7 / medium | Movie/TV clients, profile page | Static imports include closed logging/list/cinema-card modals and inactive honours tab. | Load interaction-only code on demand without changing UI or removing SSR catalogue metadata. Measure entry chunks before/after. |
| 8 / medium | `src/lib/tmdb-transport.ts` | Already centralized, deduplicated, timeout-limited, persistent public fetch cache; caller signals bypass timeout, cache bounded by count but not bytes, 5xx ignores stale success. | Bound memory, retain timeout with cancellation, serve bounded stale successful data on upstream failure, no retry storms. |
| 9 / medium | `src/components/SearchBar.tsx` | Effect depends on callback identity; clearing query does not invalidate an older result. | Stabilize callback access and invalidate/cancel obsolete searches. Existing specialized search hook already debounces/aborts. |
| 10 / medium | Featured lists, content activity, recommendations | Privacy-sensitive routes are intentionally dynamic; featured source resolution repeats source/item queries per list. | Retain live privacy validation. Do not put private/deleted linked list snapshots into shared caches to reduce requests. Batch/join only with access tests. |
| 11 / medium | Supabase Realtime social surfaces | Some channels observe whole `shares`/`follows` tables; handlers re-read feeds. | Filter where all insert/update/delete semantics can be preserved. Keep RLS and cleanup; broad removal would break live features. |
| 12 / medium | `src/app/sitemap.ts` | Cached 6h, but unpaginated service-role scans can be truncated and include IDs from nonpublic activity. | Scope public sources and paginate before a large catalogue rollout. Do not expose private records/identity. |
| 13 / medium | Public proxy/search/game handlers | Query allowlists exist, but no distributed per-client abuse limit. Robots are advisory. | Add bounded best-effort origin load shedding and document Cloudflare pre-Worker rate limits; local maps are not distributed protection. |
| 14 / medium | `src/lib/web-push-server.ts`, cron routes | Node HTTPS/crypto push and expensive scheduled generation need real workerd tests; Vercel cron settings do not migrate themselves. | Preserve current delivery, prepare scheduler mapping and runtime verification gate. No duplicate schedulers. |
| 15 / low | `package.json` | `axios`, `recharts`, `pg` have no runtime/source consumers. | Remove only after repository-wide import/require and lock review. Reduces install/deployment footprint; no assumed browser savings for already tree-shaken packages. |
| 16 / low | `src/components/AppImage.tsx`, `next.config.js` | TMDB/brand assets already bypass transforms; TVMaze/flag CDN images may still invoke optimizer. | Use provider-sized CDN assets directly; keep bundled/local image semantics. Avoid introducing paid Cloudflare Images. |

## Rendering and security decisions

See `docs/performance/optimization-route-decisions.csv` for every page and handler. Public movie/TV/crew content already uses ISR; personalized shells are already statically built with client RLS reads. Root layout does not call cookies/headers/auth. Middleware excludes public catalogue/API/assets and refreshes cookie-backed sessions only. Removing it broadly would risk auth refresh and is not justified.

Private list/log/profile metadata must recheck current access. API handlers verify bearer tokens server-side; direct browser database reads use the publishable key and existing RLS. Service role, TMDB secret and VAPID private key remain server-only. No blanket static export, shared auth cache, JWT verification change, permissive RLS replacement, new Supabase project, paid service or DNS change is part of this work.
