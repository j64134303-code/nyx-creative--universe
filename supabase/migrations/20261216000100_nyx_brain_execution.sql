-- NYX Brain v2 execution records. Additive only: legacy project, task,
-- asset, conversation and execution-ledger data remains untouched.

create table if not exists public.nyx_brain_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid,
  status text not null default 'planned'
    check (status in ('planned','running','waiting_approval','partially_completed','completed','blocked','failed','cancelled')),
  goal text not null,
  intent jsonb not null check (jsonb_typeof(intent) = 'object'),
  work_plan jsonb not null check (jsonb_typeof(work_plan) = 'object'),
  brain_version text not null default '2.0.0',
  plan_version integer not null default 1 check (plan_version > 0),
  error_code text,
  error_message text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  started_at timestamptz,
  finished_at timestamptz,
  constraint nyx_brain_run_project_owner_fk
    foreign key (project_id, user_id)
    references public.nyx_projects(id, user_id)
    on delete cascade,
  unique (id, user_id)
);

create index if not exists nyx_brain_runs_user_updated_idx
  on public.nyx_brain_runs (user_id, updated_at desc);
create index if not exists nyx_brain_runs_project_created_idx
  on public.nyx_brain_runs (project_id, created_at desc)
  where project_id is not null;

create table if not exists public.nyx_brain_operations (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid,
  operation_key text not null,
  studio_id text not null check (studio_id in (
    'film','music','books','voice','games','marketing',
    'characters','audio','animation','comedy','audiobooks','research'
  )),
  capability_id text not null,
  action text not null,
  status text not null default 'pending'
    check (status in ('pending','ready','running','waiting_approval','completed','blocked','failed','skipped','cancelled')),
  required_dependencies text[] not null default '{}',
  optional_dependencies text[] not null default '{}',
  input jsonb not null default '{}'::jsonb,
  output jsonb,
  asset_ids uuid[] not null default '{}',
  quality_report jsonb,
  error_code text,
  error_message text,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  started_at timestamptz,
  finished_at timestamptz,
  constraint nyx_brain_operation_run_owner_fk
    foreign key (run_id, user_id)
    references public.nyx_brain_runs(id, user_id)
    on delete cascade,
  constraint nyx_brain_operation_project_owner_fk
    foreign key (project_id, user_id)
    references public.nyx_projects(id, user_id)
    on delete cascade,
  unique (run_id, operation_key),
  unique (id, user_id)
);

create index if not exists nyx_brain_operations_run_status_idx
  on public.nyx_brain_operations (run_id, status, created_at);
create index if not exists nyx_brain_operations_user_updated_idx
  on public.nyx_brain_operations (user_id, updated_at desc);
create index if not exists nyx_brain_operations_project_studio_idx
  on public.nyx_brain_operations (project_id, studio_id, status)
  where project_id is not null;

create table if not exists public.nyx_brain_events (
  id bigint generated always as identity primary key,
  run_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  operation_key text,
  event_type text not null check (event_type in (
    'run_created','plan_validated','plan_rejected','approval_requested',
    'approval_granted','operation_started','operation_completed',
    'operation_failed','operation_blocked','handoff_created',
    'verification_passed','verification_failed','run_completed',
    'run_partially_completed','run_blocked','run_failed','run_cancelled'
  )),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  constraint nyx_brain_event_run_owner_fk
    foreign key (run_id, user_id)
    references public.nyx_brain_runs(id, user_id)
    on delete cascade
);

create index if not exists nyx_brain_events_run_created_idx
  on public.nyx_brain_events (run_id, created_at);
create index if not exists nyx_brain_events_user_created_idx
  on public.nyx_brain_events (user_id, created_at desc);

alter table public.nyx_brain_runs enable row level security;
alter table public.nyx_brain_operations enable row level security;
alter table public.nyx_brain_events enable row level security;

grant select, insert, update on public.nyx_brain_runs to authenticated;
grant select, insert, update on public.nyx_brain_operations to authenticated;
grant select, insert on public.nyx_brain_events to authenticated;
grant usage, select on sequence public.nyx_brain_events_id_seq to authenticated;

drop policy if exists "Creators manage their NYX Brain runs" on public.nyx_brain_runs;
create policy "Creators manage their NYX Brain runs"
  on public.nyx_brain_runs for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Creators manage their NYX Brain operations" on public.nyx_brain_operations;
create policy "Creators manage their NYX Brain operations"
  on public.nyx_brain_operations for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Creators read their NYX Brain events" on public.nyx_brain_events;
create policy "Creators read their NYX Brain events"
  on public.nyx_brain_events for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Creators append their NYX Brain events" on public.nyx_brain_events;
create policy "Creators append their NYX Brain events"
  on public.nyx_brain_events for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop trigger if exists nyx_brain_runs_updated_at on public.nyx_brain_runs;
create trigger nyx_brain_runs_updated_at
  before update on public.nyx_brain_runs
  for each row execute function public.nyx_set_updated_at();

drop trigger if exists nyx_brain_operations_updated_at on public.nyx_brain_operations;
create trigger nyx_brain_operations_updated_at
  before update on public.nyx_brain_operations
  for each row execute function public.nyx_set_updated_at();
