create table if not exists public.nyx_studio_execution_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null,
  production_run_id text not null,
  execution_id text not null,
  studio_id text not null,
  operation text not null,
  status text not null default 'planned'
    check (status in ('planned','dispatched','succeeded','failed','skipped')),
  execution_mode text,
  error_code text,
  error_message text,
  asset_ids uuid[] not null default '{}',
  handoff_ready boolean not null default false,
  details jsonb not null default '{}'::jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, execution_id)
);
create index if not exists nyx_studio_execution_ledger_run_idx
  on public.nyx_studio_execution_ledger (project_id, production_run_id, created_at);
create index if not exists nyx_studio_execution_ledger_studio_idx
  on public.nyx_studio_execution_ledger (project_id, studio_id, status);
alter table public.nyx_studio_execution_ledger enable row level security;
grant select, insert, update on public.nyx_studio_execution_ledger to authenticated;
drop policy if exists "Users read their NYX execution ledger" on public.nyx_studio_execution_ledger;
create policy "Users read their NYX execution ledger"
  on public.nyx_studio_execution_ledger for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "Users create their NYX execution ledger" on public.nyx_studio_execution_ledger;
create policy "Users create their NYX execution ledger"
  on public.nyx_studio_execution_ledger for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "Users update their NYX execution ledger" on public.nyx_studio_execution_ledger;
create policy "Users update their NYX execution ledger"
  on public.nyx_studio_execution_ledger for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
