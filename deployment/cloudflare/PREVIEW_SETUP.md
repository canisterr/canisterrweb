# Canisterr Cloudflare preview

This is a separate test deployment named **canisterr-preview**. It does not
replace canisterr.com, change DNS, apply SQL, or replace the existing scheduled
jobs. The normal Next.js scripts remain available.

## Cloudflare dashboard settings

Use the `canisterr/canisterrweb` repository and the branch containing this setup.
When these changes are merged into `codex/production-readiness`, select that branch.

| Field | Value |
| --- | --- |
| Project / Worker name | `canisterr-preview` |
| Root directory | `/` |
| Build command | `npm run build:cloudflare` |
| Deploy command | `npm run deploy:cloudflare` |
| Node version | `22` (also pinned in `.nvmrc`) |

Keep automatic branch preview builds off for this first test. This project is
already an isolated preview of Canisterr. Do not attach the live domain.
If the dashboard says its API token is unavailable, replace that build token
using Cloudflare's own **Create new token** control before building.

## Configuration

Under **Settings > Builds > Variables and secrets**, add the public values used
by the existing app:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (the existing public push key)
- `VAPID_PUBLIC_KEY` (same public push key)

Do not enter private keys in these public variables. The build script enables
direct image delivery automatically, with no Cloudflare Images binding.

Under the Worker's runtime **Variables and secrets**, add these as **Secrets**:

- `SUPABASE_SERVICE_ROLE_KEY`
- `TMDB_API_KEY`
- `CANISTERR_ADMIN_EMAILS` (the existing administrator email allowlist)
- `VAPID_PRIVATE_KEY`

The typed Worker config declares these secrets by name; it never reads their
values into the generated configuration. Public Supabase and VAPID values are
copied from the build environment into runtime text bindings. VAPID_SUBJECT
defaults to `mailto:support@canisterr.com`; set the existing subject at build
time if different. No credentials have been uploaded by this implementation.

After deployment, add the exact preview auth callback URL to the existing
Supabase project's redirect allowlist before testing OAuth. Keep the existing
production redirects. Supabase remains the same project and database.

## Local verification

Use Node 22. `npm ci` installs the pinned preview toolchain. Keep local values
in ignored `.env.local` (build) and `.dev.vars` (runtime); the example files
contain placeholders. Then run:

```sh
npm run build:cloudflare
npm run check:cloudflare
npm run preview:cloudflare -- --host 127.0.0.1 --port 3141
```

`check:cloudflare` is a dry run and never deploys. The deploy command uploads the
already-built output and requires an authenticated Cloudflare account.

The two build systems generate different route type declarations in `.next`.
Use `npm run typecheck` when switching between them: it regenerates the normal
Next declarations before checking all source files. Do not run the two builds
concurrently in the same checkout. `npm run build` still builds the original
Next.js application.

## Boundaries before a live move

- The vinext runtime is beta. Passing a local build is not a full production
  compatibility or free-tier certification.
- Static deployment assets cache immutable shells only. Mutable ISR pages,
  including Daily Cut, are removed from that immutable cache and rendered live.
  The existing bounded public-data caches remain per instance; cross-instance
  persistent data caching and invalidation still need a production decision.
- No KV, R2, Durable Objects, Images, Workers Caching or other new storage
  resources are provisioned. This avoids silently introducing paid services.
- No Cloudflare cron is enabled. Existing Vercel and Supabase jobs remain in
  place until a replacement is tested; this preview must not generate a second
  daily edition or duplicate release notifications.
- Hosted login/session refresh, account edits, private lists, game play, push
  delivery and cold/warm Worker CPU still need staging checks. Do not point the
  live domain here until those pass.
