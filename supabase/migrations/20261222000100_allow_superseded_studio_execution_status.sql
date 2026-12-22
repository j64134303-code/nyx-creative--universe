-- Semantic replanning marks replaced ledger stages as superseded.
-- Keep the database constraint aligned with the shared execution supervisor.
alter table public.nyx_studio_execution_ledger
  drop constraint if exists nyx_studio_execution_ledger_status_check;

alter table public.nyx_studio_execution_ledger
  add constraint nyx_studio_execution_ledger_status_check
  check (status = any (array[
    'planned'::text,
    'dispatched'::text,
    'succeeded'::text,
    'failed'::text,
    'skipped'::text,
    'superseded'::text
  ]));
