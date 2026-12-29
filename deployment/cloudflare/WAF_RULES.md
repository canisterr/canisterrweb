# Cloudflare edge protection — review before enabling

These are recommendations for the existing canisterr.com zone, not applied account changes. Validate expressions in the dashboard and inspect real traffic first. No paid feature, DNS change or Worker deployment is authorized by this file.

## Scanner requests

Create a zone custom rule with action **Block** for paths Canisterr never serves:

```text
(starts_with(lower(http.request.uri.path), "/.git") or
 starts_with(lower(http.request.uri.path), "/.env") or
 starts_with(lower(http.request.uri.path), "/wp-admin") or
 starts_with(lower(http.request.uri.path), "/wp-login.php") or
 starts_with(lower(http.request.uri.path), "/phpmyadmin") or
 lower(http.request.uri.path) eq "/xmlrpc.php")
```

Exclude legitimate `/.well-known/` endpoints from any broader dot-path rule. Do not block all bots or all non-browser user agents: crawlers, link previews and scheduled jobs are legitimate. This rule prevents some probes reaching application code; it does not prove files are otherwise safe to publish.

Optional rule, only if every legitimate service in this zone uses HTTP/HTTPS standard ports:

```text
not cf.edge.server_port in {80 443}
```

Review any other services/subdomains first. [Port field documentation](https://developers.cloudflare.com/ruleset-engine/rules-language/fields/reference/cf.edge.server_port/).

## Distributed rate limiting

Use Cloudflare's available zone rate-limiting rule, before Worker execution, rather than treating a module Map as an abuse boundary. Suggested initial scope:

```text
(starts_with(http.request.uri.path, "/api/tmdb/") or
 http.request.uri.path eq "/api/search-movies" or
 starts_with(http.request.uri.path, "/api/games/"))
```

Choose IP as the available characteristic and **Block**, not an HTML challenge that breaks JSON clients. A starting observation/tuning budget is 60 requests per 10 seconds per IP, with the shortest supported mitigation window. This is a proposal, not a tested production threshold: imports, shared networks and rapid game searches require testing. If the Free dashboard does not support this period/characteristic, use its supported options; never upgrade automatically. Provider counters may have regional/enforcement delay characteristics and are not a strict globally serialized quota.

If the account permits only one rule, prioritize the most expensive measured path (grid generation) rather than assuming one rule covers every abuse case. Do not exempt a request merely because it has an Authorization header; attackers can supply an invalid one. Keep auth callback and protected cron paths outside generic browser challenge rules.

Inspect Security Events, cache status, response codes, URL cardinality and legitimate traffic before tightening limits. Direct requests to a workers.dev hostname may bypass zone rules; verify Worker access/routes before production and do not publish an unrestricted alternate origin. No worker-host routing or account setting was changed here.

## Caching and dashboard boundaries

- Do not enable Cache Everything on `/api/*`, profiles, logs or private lists. Respect private/no-store, Set-Cookie and RSC variants.
- Keep Workers Free, no automatic paid upgrades, no Images/R2/DO/KV/Queue provisioning without approval.
- Keep secrets as server runtime secrets. Never upload `.env.local`, `.git`, backups or source maps containing server data to static assets.
- Do not switch the domain to a Worker until session/proxy, caching, scheduler and actual CPU tests pass.
