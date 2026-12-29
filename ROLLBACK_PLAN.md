# Rollback plan

No production deployment, database migration, DNS change, scheduler change or billing upgrade has been performed by this task.

## Application

- Keep the pre-optimization deployment and build artifacts available. Before any approved rollout, record its provider deployment/version ID and environment configuration.
- Work remains isolated on `codex/cloudflare-cost-optimization`; changing branches or reviewing the diff does not change production.
- After a rollout, use the hosting provider's previous-version/traffic rollback. Do not force-push or hard-reset a shared branch. If a code rollback is required, create a reviewed revert commit for the optimization changes while retaining separately reviewed security patches.
- A rollback to the original Next 16.2.2 source is useful for local comparison but includes known advisories; do not make it the permanent production solution. Keep the security-only revision/build ready before rollout.
- Keep existing `next build`/`next start`, domain, auth callback allowlists and Vercel cron definitions available until Cloudflare is approved and stable. Revert traffic/DNS only through an authorized operator; avoid running duplicate scheduled jobs.

## Database

- The new migration is additive: two read RPCs and indexes. Old application code can continue working with them present, so application rollback does not need a schema rollback.
- Do not delete user data, cache tables, policies, snapshots or storage objects as a rollback step. Do not drop existing computation-cache infrastructure.
- If an aggregate/index causes a verified issue after an approved migration, disable the new caller through an application rollback first. Any later DROP FUNCTION/DROP INDEX operation is a separately reviewed database change, preferably concurrent index removal where supported.
- Confirm current RLS and service-role-only function grants after a rollback. Never temporarily grant anon/authenticated access to an aggregate to restore availability.

## Verification

Recheck login/session refresh, current viewer privacy, log/list mutations, game progress, public metadata/cache headers, job ownership and runtime errors. Confirm no new paid resource, automatic upgrade or duplicate scheduler remains enabled. Record observed metrics; do not infer recovery from an HTTP 200 login shell alone.
