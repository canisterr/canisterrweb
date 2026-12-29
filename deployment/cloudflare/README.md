# Cloudflare configuration

The root `vite.config.mts` and `cloudflare.config.ts` now implement the local
preview. Follow [PREVIEW_SETUP.md](PREVIEW_SETUP.md) for the exact commands,
secrets and remaining staging checks. The `.example` files below are historical
review templates and are not the active configuration.

## Earlier review templates

These templates do not change the current build, hosting, auth, database or DNS. No adapter has been installed into the app. The current official default is **vinext**, which is a beta reimplementation rather than the unchanged Next runtime. The current OpenNext package excluded baseline Next 16.2.2; patched 16.5.3 satisfies its version range but does not certify proxy/runtime/cache behavior. See `CLOUDFLARE_MIGRATION.md` before choosing either.

After explicit approval, create a disposable staging checkout with Node 22, run the pinned vinext compatibility check, then use its official generator:

```sh
npm exec --yes --package=vinext@1.4.9 -- vinext check
# Only AFTER architectural approval, in the staging checkout:
npm exec --yes --package=vinext@1.4.9 -- vinext init --platform=cloudflare --cdn-cache=workers-cache --data-cache=none --image-optimization=none --prerender
```

Review the generator's complete changes, particularly CSS Modules/Tailwind configuration and the package/module changes. Keep `next dev`/`next build` available for rollback; do not replace production scripts. The example config shows the intended free-resource boundaries, not a verified end-to-end build. Use its generated cache setup and verify `unstable_cache`, tag invalidation, ISR, cookies and private responses in workerd. If cross-instance data-cache persistence requires KV, request approval and budget its independent free write/read quotas first. Do not add R2, Images, Durable Objects, Workers Caching, or other services simply because a template suggests them.

Supply public variables during the build, runtime secrets via the provider's secret mechanism, and `CANISTERR_DIRECT_IMAGES=true`. Never copy `.env.local` into an assets directory. No account ID, real project credentials, domain routes or automatic deployment script is included here.

`wrangler.opennext.jsonc.example` and `open-next.config.ts.example` are a documented alternative, blocked until proxy/runtime compatibility and cache backend selection are verified. Merely renaming them is insufficient.
