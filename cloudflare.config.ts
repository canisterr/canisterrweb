import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "canisterr-preview",
    workersDev: true,
    domains: ["www.canisterr.com"],
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-29",
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      // Public values are part of the browser build already. Private values
      // are declared by name only and supplied through Cloudflare Secrets.
      NEXT_PUBLIC_SUPABASE_URL: bindings.text(process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""),
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: bindings.text(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? ""),
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: bindings.text(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? process.env.VAPID_PUBLIC_KEY ?? ""),
      VAPID_PUBLIC_KEY: bindings.text(process.env.VAPID_PUBLIC_KEY ?? process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""),
      VAPID_SUBJECT: bindings.text(process.env.VAPID_SUBJECT ?? "mailto:support@canisterr.com"),
      CANISTERR_DIRECT_IMAGES: bindings.text("true"),
      CANISTERR_ADMIN_UIDS: bindings.text(process.env.CANISTERR_ADMIN_UIDS ?? ""),
      SUPABASE_SERVICE_ROLE_KEY: bindings.secret(),
      TMDB_API_KEY: bindings.secret(),
      CANISTERR_ADMIN_EMAILS: bindings.secret(),
      VAPID_PRIVATE_KEY: bindings.secret(),
    },
  }),
});
