# The Daily Cut

## Local development

- Apply `supabase/migrations/202612030001_daily_cut.sql` to the Supabase project before using published editions or the admin status panel.
- Local previews use a conspicuously labelled fixture when no edition exists. Set `DAILY_CUT_USE_MOCKS=true` locally; the Edge Function mock path exits before creating a database client or calling an upstream service.
- For local Edge Function serving, pass these values via Supabase CLI `--env-file` and set `ENVIRONMENT=development`; the mock handler requires that exact environment marker.
- Keep `DAILY_CUT_AI_ENABLED=false` and `DAILY_CUT_WEB_SEARCH_ENABLED=false`. These are the defaults. The frontend never calls an inference provider.
- Set `DAILY_CUT_AI_PROVIDER=openrouter` to select OpenRouter. Its endpoint, model (`openrouter/free`), disabled provider fallbacks, free-model response check, and token limit are enforced in the Edge Function. No paid model IDs, automatic top-ups, SDK retries, or paid provider fallbacks are configured.
- The provider selector can later be changed to `groq`; that path uses the fixed `openai/gpt-oss-20b` model and `GROQ_API_KEY`. No code rewrite is needed.

## Supabase setup (only after the owner chooses to configure it)

1. Review and apply the SQL migration (`supabase db push`). It creates RLS-protected edition, event, generation-log, usage, and hidden-gem tables plus atomic lease, attempt-reservation, token-recording, and publish RPCs. The RPC clamps usage at 3 attempts per IST day and 93 per IST month.
2. Deploy the `generate-daily-cut` Edge Function (`supabase functions deploy generate-daily-cut`). `supabase/config.toml` disables platform JWT verification only for this function because the handler checks `CRON_SECRET` in constant time before any database or upstream access.
3. Store the function secrets in Supabase Edge Function secrets: `CRON_SECRET`, `TMDB_READ_ACCESS_TOKEN` (or the existing TMDB token name supported by the app), `DAILY_CUT_AI_ENABLED=false`, `DAILY_CUT_AI_PROVIDER=openrouter`, and optionally `OPENROUTER_API_KEY`. Use `GROQ_API_KEY` only if selecting Groq later. Never use `NEXT_PUBLIC_` for secrets.
4. The migration schedules the 00:25 UTC (05:55 IST) job, but its request is a no-op until all three Supabase Vault secrets exist: `daily_cut_project_url`, `daily_cut_edge_apikey`, and `daily_cut_cron_secret`. Keep the AI feature flag false. Verify the schedule, function authorization, migration, and secrets before adding those Vault entries.
5. The scheduled function can publish a partial edition from retrieved and verified records with AI disabled. It does not backfill historical dates. The archive reads stored editions only.

## Safety and current limits

- Application caps complement provider account controls; they do not replace them. Keep any provider spending controls and top-up settings disabled at the provider account level.
- OpenRouter is requested only through the free router. A response without a free model ID is rejected. There are no retry loops; HTTP 429 ends that run and the reserved attempt remains consumed.
- Browser/web research remains disabled. Inside-the-Movie and Did You Know stay empty unless verified records with inspectable evidence are supplied; no fictional dates or trivia are synthesized.
- The editorial model only chooses a hero and ordering from verified record IDs. It is not permitted to author claims, descriptions, dates, identifiers, or citations.
- No production deployment, live inference, or billing setting has been changed as part of this implementation.
