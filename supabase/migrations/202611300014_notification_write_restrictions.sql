-- Clients may manage their own inbox state, but notification identity and
-- creation are server-controlled through create_notification() or service role.

drop policy if exists "Users manage their notifications" on public.notifications;
create policy "Users read their notifications" on public.notifications
for select to authenticated
using (user_id = (select auth.uid()));
create policy "Users update their notification state" on public.notifications
for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));
create policy "Users delete their notifications" on public.notifications
for delete to authenticated
using (user_id = (select auth.uid()));

revoke insert, update, delete on public.notifications from authenticated;
grant update (read, data) on public.notifications to authenticated;
grant delete on public.notifications to authenticated;
