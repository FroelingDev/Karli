-- Karli Realtime setup:
-- 1. Enable Postgres Changes replication for user-scoped sync tables (RLS enforced).
-- 2. Enforce Realtime Private Channel Authorization on `realtime.messages`
--    for E2EE Broadcast + Presence topics (`karli:user:<user_id>:host:<host_id>`).

alter publication supabase_realtime add table
  public.hosts,
  public.threads,
  public.events,
  public.artifacts,
  public.schedules;

-- RLS is enabled by default on realtime.messages by Supabase.
create policy "Users listen to their own host channels"
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and (select realtime.topic()) like 'karli:user:' || (select auth.uid())::text || ':host:%'
  );

create policy "Users publish to their own host channels"
  on realtime.messages
  for insert
  to authenticated
  with check (
    realtime.messages.extension in ('broadcast', 'presence')
    and (select realtime.topic()) like 'karli:user:' || (select auth.uid())::text || ':host:%'
  );
