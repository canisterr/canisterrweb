# Connect the requested www hostname

The user has requested `www.canisterr.com` on the existing Worker. Its internal
name stays `canisterr-preview`; renaming or creating a second app is unnecessary.

The configuration now declares `domains: ["www.canisterr.com"]`. The deploy
guard accepts that exact hostname only, while continuing to reject other Worker
names, wildcard routes, additional domains, event triggers and new storage
bindings. This keeps later deployments aligned with the dashboard connection.

The user confirmed the dashboard connection with a screenshot showing
`www.canisterr.com` listed as **Production**. The matching repository configuration
preserves this connection on future deployments. The root hostname, mail and
other DNS records are outside this change.

Do not enable paid services, replace existing cron
jobs or delete the prior hosting project. Verify HTTPS, login/session refresh,
movie and TV pages, private lists, existing data, logs and games on the real
hostname. Local tests and the landing-page check alone do not certify all flows
or free-tier CPU sustainability.

Cloudflare reference: https://developers.cloudflare.com/workers/configuration/routing/custom-domains/
