-- NYX Brain v2 execution, workflow, event and deliverable ledger.
-- Additive only: existing projects, conversations, studio tasks and assets remain intact.

create table if not exists public.nyx_brain_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid,
  request_text text not null,
  intent jsonb not null default '{}'::jsonb,
  work_plan jsonb not null default '{}'::jsonb,
  status text not null default 'draft'
    check (status in ('draft','planned','running','waiting_approval','partially_completed','completed','blocked','failed','cancelled')),
  brain_version text not null default '2.0.0',
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint nyx_brain_run_project_owner_fk
    foreign key (project_id,user_id) references public.nyx_projects(id,user_id) on delete cascade
);

create index if not exists nyx_brain_runs_user_updated_idx
  on public.nyx_brain_runs(user_id,updated_at desc);
create index if not exists nyx_brain_runs_project_created_idx
  on public.nyx_brain_runs(project_id,created_at desc);

create table if not exists public.nyx_brain_operations (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.nyx_brain_runs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  operation_key text not null,
  studio_id text not null check (studio_id in ('film','music','books','voice','games','marketing','characters','audio','animation','comedy','audiobooks','research')),
  capability_id text not null,
  action text not null,
  objective text not null,
  status text not null default 'pending'
    check (status in ('pending','ready','running','waiting_approval','completed','blocked','failed','skipped','cancelled')),
  required_dependencies text[] not null default '{}',
  optional_dependencies text[] not null default '{}',
  input_data jsonb not null default '{}'::jsonb,
  output_contract jsonb not null default '{}'::jsonb,
  result jsonb,
  error jsonb,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  idempotency_key text not null,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(run_id,operation_key),
  unique(user_id,idempotency_key)
);

create index if not exists nyx_brain_operations_run_status_idx
  on public.nyx_brain_operations(run_id,status,created_at);
create index if not exists nyx_brain_operations_user_updated_idx
  on public.nyx_brain_operations(user_id,updated_at desc);

create table if not exists public.nyx_brain_events (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.nyx_brain_runs(id) on delete cascade,
  operation_id uuid references public.nyx_brain_operations(id) on delete set null,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists nyx_brain_events_run_created_idx
  on public.nyx_brain_events(run_id,created_at,id);

create table if not exists public.nyx_brain_deliverables (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.nyx_brain_runs(id) on delete cascade,
  operation_id uuid references public.nyx_brain_operations(id) on delete set null,
  project_asset_id uuid references public.nyx_project_assets(id) on delete set null,
  user_id uuid not null references auth.users(id) on delete cascade,
  studio_id text not null,
  deliverable_kind text not null,
  title text not null,
  mime_type text not null,
  storage_bucket text not null,
  storage_path text not null,
  byte_size bigint not null check(byte_size >= 0),
  provenance jsonb not null default '{}'::jsonb,
  verification jsonb not null default '{}'::jsonb,
  preview_metadata jsonb not null default '{}'::jsonb,
  import_metadata jsonb not null default '{}'::jsonb,
  download_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint nyx_brain_deliverable_asset_unique unique(project_asset_id)
);
create index if not exists nyx_brain_deliverables_run_created_idx
  on public.nyx_brain_deliverables(run_id,created_at);
create index if not exists nyx_brain_deliverables_user_created_idx
  on public.nyx_brain_deliverables(user_id,created_at desc);

alter table public.nyx_brain_runs enable row level security;
alter table public.nyx_brain_operations enable row level security;
alter table public.nyx_brain_events enable row level security;
alter table public.nyx_brain_deliverables enable row level security;

drop policy if exists "NYX Brain owners manage runs" on public.nyx_brain_runs;
create policy "NYX Brain owners manage runs" on public.nyx_brain_runs
  for all to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);
drop policy if exists "NYX Brain owners manage operations" on public.nyx_brain_operations;
create policy "NYX Brain owners manage operations" on public.nyx_brain_operations
  for all to authenticated using(auth.uid()=user_id and exists(
    select 1 from public.nyx_brain_runs r where r.id=run_id and r.user_id=auth.uid()
  )) with check(auth.uid()=user_id and exists(
    select 1 from public.nyx_brain_runs r where r.id=run_id and r.user_id=auth.uid()
  ));
drop policy if exists "NYX Brain owners read events" on public.nyx_brain_events;
create policy "NYX Brain owners read events" on public.nyx_brain_events
  for select to authenticated using(auth.uid()=user_id and exists(
    select 1 from public.nyx_brain_runs r where r.id=run_id and r.user_id=auth.uid()
  ));
drop policy if exists "NYX Brain owners add events" on public.nyx_brain_events;
create policy "NYX Brain owners add events" on public.nyx_brain_events
  for insert to authenticated with check(auth.uid()=user_id and exists(
    select 1 from public.nyx_brain_runs r where r.id=run_id and r.user_id=auth.uid()
  ));
drop policy if exists "NYX Brain owners manage deliverables" on public.nyx_brain_deliverables;
create policy "NYX Brain owners manage deliverables" on public.nyx_brain_deliverables
  for all to authenticated using(auth.uid()=user_id and exists(
    select 1 from public.nyx_brain_runs r where r.id=run_id and r.user_id=auth.uid()
  )) with check(auth.uid()=user_id and exists(
    select 1 from public.nyx_brain_runs r where r.id=run_id and r.user_id=auth.uid()
  ) and (
    project_asset_id is null or exists(
      select 1 from public.nyx_project_assets a where a.id=project_asset_id and a.user_id=auth.uid()
    )
  ));

drop trigger if exists nyx_brain_runs_updated_at on public.nyx_brain_runs;
create trigger nyx_brain_runs_updated_at before update on public.nyx_brain_runs
  for each row execute function public.nyx_set_updated_at();
drop trigger if exists nyx_brain_operations_updated_at on public.nyx_brain_operations;
create trigger nyx_brain_operations_updated_at before update on public.nyx_brain_operations
  for each row execute function public.nyx_set_updated_at();


-- Explicit Data API privileges for authenticated creators; row access remains
-- restricted by the owner-scoped RLS policies above.
grant select, insert, update, delete on public.nyx_brain_runs to authenticated;
grant select, insert, update, delete on public.nyx_brain_operations to authenticated;
grant select, insert on public.nyx_brain_events to authenticated;
grant usage, select on sequence public.nyx_brain_events_id_seq to authenticated;
grant select, insert, update, delete on public.nyx_brain_deliverables to authenticated;
