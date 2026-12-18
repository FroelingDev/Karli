-- Per-user managed cloud daemon instances (hosted on Railway).
-- Strict Row Level Security: authenticated users can read ONLY their own row.
-- Provisioning writes are performed exclusively by the Karli Cloud Control Plane
-- using the Supabase service-role key.

create table if not exists public.cloud_instances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  provider text not null default 'railway' check (provider in ('railway')),
  railway_project_id text not null,
  railway_environment_id text not null,
  railway_service_id text not null,
  railway_volume_id text,
  daemon_url text not null,
  daemon_token text not null,
  status text not null default 'provisioning'
    check (status in ('provisioning', 'ready', 'error', 'stopped')),
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists cloud_instances_user_id_idx
  on public.cloud_instances (user_id);

drop trigger if exists cloud_instances_set_updated_at on public.cloud_instances;
create trigger cloud_instances_set_updated_at
  before update on public.cloud_instances
  for each row execute function public.set_updated_at();

alter table public.cloud_instances enable row level security;

drop policy if exists "Users can view their own cloud instance" on public.cloud_instances;
create policy "Users can view their own cloud instance"
  on public.cloud_instances
  for select
  using (auth.uid() = user_id);
