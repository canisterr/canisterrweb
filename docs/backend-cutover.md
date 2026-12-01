# Supabase deployment and data cutover

The application uses Supabase Auth, Postgres, and Storage for authentication and
application data. Database changes are recorded in `supabase/migrations/`.

## Data status

The configured Supabase database was created without importing the previous
backend's user records or content. Export and migrate any data that still needs
to be retained before decommissioning the previous cloud project. Do not assume
that deploying this code copies or preserves that data.

## Deployment configuration

Set these values in the deployment environment:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server only)
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT`

Apply the migrations under `supabase/migrations/` to the production database.
Then verify signup, email verification, password recovery, logs, lists and
collaboration, games, notifications and push, sharing, import/export, and
account deletion on the deployed app.

## Retiring the previous cloud project

Before disabling or deleting the previous project, export any user data and
files that must be retained, verify the Supabase import, and confirm the
production deployment no longer depends on that project. Revoke any old service
account keys and remove them from deployment secrets. Deleting a cloud project
can permanently remove its databases, authentication records, and storage.
