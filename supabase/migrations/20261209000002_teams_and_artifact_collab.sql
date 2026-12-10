-- Teams & Real-Time Artifact Collaboration Schema
-- Extends Karli with shared team workspaces, categorized artifacts, live comments,
-- and strict Row Level Security so teammates can collaborate in real time.

-- ---------------------------------------------------------------------------
-- 1. teams: Shared collaborative workspaces
-- ---------------------------------------------------------------------------
create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  invite_code text not null unique,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists teams_created_by_idx on public.teams (created_by);
create index if not exists teams_invite_code_idx on public.teams (invite_code);

create trigger teams_set_updated_at
  before update on public.teams
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. team_members: Membership & roles (owner, editor, viewer)
-- ---------------------------------------------------------------------------
create table if not exists public.team_members (
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  display_name text not null,
  email text,
  role text not null default 'editor' check (role in ('owner', 'editor', 'viewer')),
  color text not null default '#0e9f84',
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create index if not exists team_members_user_idx on public.team_members (user_id);

-- ---------------------------------------------------------------------------
-- 3. Extend artifacts with category, team workspace, creator name & share code
-- ---------------------------------------------------------------------------
alter table public.artifacts
  add column if not exists category text check (category in ('docs', 'slides', 'sheets', 'design', 'design-system', 'data', 'whiteboard', 'video-editing', 'app')),
  add column if not exists team_id uuid references public.teams (id) on delete set null,
  add column if not exists created_by_name text,
  add column if not exists shared_with_team boolean not null default false,
  add column if not exists share_code text unique,
  add column if not exists access_level text not null default 'only-you' check (access_level in ('only-you', 'team', 'anyone-with-link')),
  add column if not exists people_with_access jsonb not null default '[]'::jsonb,
  add column if not exists design_system_id uuid references public.artifacts (id) on delete set null;

create index if not exists artifacts_team_idx on public.artifacts (team_id, updated_at desc);
create index if not exists artifacts_share_code_idx on public.artifacts (share_code) where share_code is not null;

-- ---------------------------------------------------------------------------
-- 4. artifact_comments: Real-time threaded notes & selection highlights
-- ---------------------------------------------------------------------------
create table if not exists public.artifact_comments (
  id uuid primary key default gen_random_uuid(),
  artifact_id uuid not null references public.artifacts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  author_name text not null,
  author_color text not null default '#0e9f84',
  quote text,
  body text not null,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists artifact_comments_artifact_idx on public.artifact_comments (artifact_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security (RLS)
-- ---------------------------------------------------------------------------
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.artifact_comments enable row level security;

create policy "Team members can view their teams"
  on public.teams for select
  using (
    created_by = auth.uid()
    or exists (
      select 1 from public.team_members tm
      where tm.team_id = teams.id and tm.user_id = auth.uid()
    )
  );

create policy "Users can create teams"
  on public.teams for insert
  with check (created_by = auth.uid());

create policy "Team owners can update or delete teams"
  on public.teams for update
  using (created_by = auth.uid());

create policy "Team owners can delete teams"
  on public.teams for delete
  using (created_by = auth.uid());

create policy "Team members can view fellow members"
  on public.team_members for select
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.team_members self_tm
      where self_tm.team_id = team_members.team_id and self_tm.user_id = auth.uid()
    )
  );

create policy "Users can join teams or owners can manage members"
  on public.team_members for insert
  with check (
    user_id = auth.uid()
    or exists (
      select 1 from public.teams t
      where t.id = team_members.team_id and t.created_by = auth.uid()
    )
  );

create policy "Owners or self can remove team membership"
  on public.team_members for delete
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.teams t
      where t.id = team_members.team_id and t.created_by = auth.uid()
    )
  );

-- Allow team members to read & collaboratively edit team-shared artifacts
create policy "Team members can read team artifacts"
  on public.artifacts for select
  using (
    user_id = auth.uid()
    or (
      team_id is not null
      and shared_with_team = true
      and exists (
        select 1 from public.team_members tm
        where tm.team_id = artifacts.team_id and tm.user_id = auth.uid()
      )
    )
  );

create policy "Team editors can update team artifacts"
  on public.artifacts for update
  using (
    user_id = auth.uid()
    or (
      team_id is not null
      and shared_with_team = true
      and exists (
        select 1 from public.team_members tm
        where tm.team_id = artifacts.team_id
          and tm.user_id = auth.uid()
          and tm.role in ('owner', 'editor')
      )
    )
  );

create policy "Artifact viewers and team members can read comments"
  on public.artifact_comments for select
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.artifacts a
      left join public.team_members tm on tm.team_id = a.team_id and tm.user_id = auth.uid()
      where a.id = artifact_comments.artifact_id
        and (a.user_id = auth.uid() or (a.shared_with_team = true and tm.user_id is not null))
    )
  );

create policy "Artifact collaborators can add comments"
  on public.artifact_comments for insert
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.artifacts a
      left join public.team_members tm on tm.team_id = a.team_id and tm.user_id = auth.uid()
      where a.id = artifact_comments.artifact_id
        and (a.user_id = auth.uid() or (a.shared_with_team = true and tm.user_id is not null))
    )
  );

create policy "Comment authors can update or delete their comments"
  on public.artifact_comments for all
  using (user_id = auth.uid());

-- Enable Realtime replication for collaborative tables
alter publication supabase_realtime add table public.artifacts;
alter publication supabase_realtime add table public.artifact_comments;
alter publication supabase_realtime add table public.team_members;
