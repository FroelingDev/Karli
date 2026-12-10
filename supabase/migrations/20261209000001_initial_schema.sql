-- Karli initial database schema
-- Enforces strict Row Level Security (auth.uid() = user_id) on every table.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Helper: auto-update updated_at timestamps
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. hosts: Registered computers or VPS nodes running apps/daemon
-- ---------------------------------------------------------------------------
create table public.hosts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  os text not null check (os in ('macos', 'windows', 'linux')),
  arch text not null default 'arm64',
  public_key text not null, -- Base64 X25519 public key for E2EE channels
  detected_agents jsonb not null default '[]'::jsonb,
  capabilities jsonb not null default '{}'::jsonb,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index hosts_user_id_idx on public.hosts (user_id);

create trigger hosts_set_updated_at
  before update on public.hosts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. devices: Paired desktop & mobile clients
-- ---------------------------------------------------------------------------
create table public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  platform text not null check (platform in ('ios', 'android', 'macos', 'windows', 'linux', 'web')),
  public_key text not null, -- Base64 X25519 public key for E2EE channels
  push_token text,
  revoked_at timestamptz,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index devices_user_id_idx on public.devices (user_id);
create index devices_active_push_idx on public.devices (user_id)
  where revoked_at is null and push_token is not null;

create trigger devices_set_updated_at
  before update on public.devices
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. threads: Persistent Karli conversations
-- ---------------------------------------------------------------------------
create table public.threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  host_id uuid references public.hosts (id) on delete set null,
  active_driver text not null default 'claude-code',
  title text not null default 'New conversation',
  summary text,
  last_seq bigint not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index threads_user_updated_idx on public.threads (user_id, updated_at desc);
create index threads_host_id_idx on public.threads (host_id);

create trigger threads_set_updated_at
  before update on public.threads
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. events: Append-only ordered event log per thread (supports E2EE payloads)
-- ---------------------------------------------------------------------------
create table public.events (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.threads (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  seq bigint not null,
  kind text not null check (
    kind in (
      'user_message',
      'karli_message',
      'tool_status',
      'artifact_updated',
      'approval_request',
      'approval_response',
      'schedule_fired',
      'system_notice'
    )
  ),
  encrypted boolean not null default false,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  unique (thread_id, seq)
);

create index events_thread_seq_idx on public.events (thread_id, seq asc);
create index events_user_id_idx on public.events (user_id);

-- ---------------------------------------------------------------------------
-- 5. artifacts: First-class versioned interactive artifacts (ui-sdk powered)
-- ---------------------------------------------------------------------------
create table public.artifacts (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.threads (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  kind text not null check (kind in ('react-ui-sdk', 'html', 'markdown', 'svg', 'mermaid', 'code', 'preview-url')),
  version integer not null default 1,
  encrypted boolean not null default false,
  source_code text not null,
  ui_state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index artifacts_thread_idx on public.artifacts (thread_id, updated_at desc);
create index artifacts_user_idx on public.artifacts (user_id);

create trigger artifacts_set_updated_at
  before update on public.artifacts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. schedules: Recurring & one-shot jobs synced with host daemon
-- ---------------------------------------------------------------------------
create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  host_id uuid not null references public.hosts (id) on delete cascade,
  thread_id uuid references public.threads (id) on delete set null,
  name text not null,
  cron_expression text,
  run_at timestamptz,
  timezone text not null default 'UTC',
  goal text not null,
  misfire_policy text not null default 'run_once' check (misfire_policy in ('run_once', 'skip')),
  enabled boolean not null default true,
  last_run_at timestamptz,
  next_run_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint schedules_has_trigger check (cron_expression is not null or run_at is not null)
);

create index schedules_host_due_idx on public.schedules (host_id, enabled, next_run_at);
create index schedules_user_idx on public.schedules (user_id);
create index schedules_thread_id_idx on public.schedules (thread_id);

create trigger schedules_set_updated_at
  before update on public.schedules
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security (RLS)
-- ---------------------------------------------------------------------------
alter table public.hosts enable row level security;
alter table public.devices enable row level security;
alter table public.threads enable row level security;
alter table public.events enable row level security;
alter table public.artifacts enable row level security;
alter table public.schedules enable row level security;

create policy "Users manage their own hosts"
  on public.hosts for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage their own devices"
  on public.devices for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage their own threads"
  on public.threads for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage their own events"
  on public.events for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage their own artifacts"
  on public.artifacts for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage their own schedules"
  on public.schedules for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Storage: User-scoped private attachments bucket
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('karli-attachments', 'karli-attachments', false)
on conflict (id) do nothing;

create policy "Users read their own attachments"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'karli-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users upload their own attachments"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'karli-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users update their own attachments"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'karli-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'karli-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users delete their own attachments"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'karli-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
