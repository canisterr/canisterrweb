# Movie and TV detail CPU follow-up — 16 December 2026

The historical design commit `e536e6d` changed the movie/TV layouts. The remaining expensive paths in the current checkout were repeated public title resolution and duplicated client activity loading. This follow-up changes data fetching while retaining the existing design and features.

| Work | Before | After |
| --- | --- | --- |
| Public movie/TV route resolution | React memoization within one server render; slug searches and candidate hydration could repeat on later renders | Next persistent cache of successful public resolutions for 1 hour, plus React memoization |
| Observed production-mode movie/TV cache window | 5 minutes in the earlier audit | 1 hour for numeric movie, canonical movie and TV samples |
| TVMaze server fetches | Default uncached fetches | Persistent public search cache 10 minutes; details/cast/crew/browse 6 hours; browser behavior unchanged |
| Authentication | Each detail page subscribed and fetched the profile separately from the shared user provider | Reuse the existing shared provider; wait for auth readiness before activity loading |
| Activity requests | Uncoalesced reads; object/query resets could retrigger requests | Dependencies follow content/viewer identity; concurrent reads for the exact same session share one request |
| Activity after an edit | Ordinary request | Force a fresh request even if an older read is pending |
| Country selector | Repeated Intl.DisplayNames construction during sorting; Node/browser labels differed and broke hydration | Static English labels and deterministic ordering |

For a continuously visited URL, changing a five-minute regeneration window to an hour can reduce scheduled regenerations from roughly 12/hour to 1/hour, about 92%. This applies only to that regeneration work. It is **not** a measured reduction in the project's overall Fluid CPU or invocations. Cold URLs, personalized API requests and other routes still require work. No production Vercel telemetry was available.

Privacy and freshness remain deliberate: cached route resolutions contain public catalogue data only. `/api/content-activity` stays `private, no-store`; completed activity responses are never retained by the new client helper. Concurrent requests are scoped to the exact auth token, content type and ID. Late responses from a previous viewer/page are ignored. Temporary missing public resolutions are not stored in the resolution cache. User ratings and reviews continue to load live.

Verification:

- Production build and TypeScript checking passed.
- 42 tests passed, including seven new request-sharing, account/guest separation, fresh-after-edit, failure retry, public-cache and stable-label regressions.
- Ten local production HTTP checks passed: successful public movie/TV HTML and JSON-LD, repeated cache hits with `s-maxage=3600`, no public `Set-Cookie`, guest activity returning no personalized logs, and honours rejecting an unauthenticated request.
- The first live-catalogue smoke attempt encountered a TMDB timeout; subsequent reachable catalogue samples passed. Local checks do not establish production cache-hit rates or traffic-weighted savings.
- Browser checking caught the country-selector hydration mismatch; a fresh check after the deterministic-label fix had no captured console errors. The browser session was signed out, so this did not test real authenticated mutations. Account isolation and post-edit request behavior are covered by the regression suite.

These changes require no new database migration. They are local changes and must be deployed before live usage can improve. The earlier uncommitted log-detail layout change was preserved.
