# Canisterr authentication email templates

These branded HTML and plain-text files are design references for signup
confirmation and password recovery. The app now uses Supabase Auth; its active
email templates and redirect allowlist are configured in the Supabase project
under **Authentication → Email Templates** and **URL Configuration**.

The app sends reset links through Supabase Auth and redirects them to
`/auth/callback?next=/auth/reset-password`. Configure this callback path and the
production site URL in Supabase before enabling password recovery in production.
Any custom SMTP provider must be configured in Supabase Auth and must keep its
credentials server-side.

These files are not automatically sent by the app. Configure each template with
the Supabase-provided confirmation or recovery URL; do not hard-code a sample
link. Never place email addresses, passwords, tokens, or recovery codes in logs
or analytics.
