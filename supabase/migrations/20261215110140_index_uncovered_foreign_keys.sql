-- Legacy chat tables are not present in every fresh installation.
-- Add their indexes only when the corresponding table exists.
do $$
begin
  if to_regclass('public.conversations') is not null then
    execute 'create index if not exists conversations_project_id_idx on public.conversations (project_id)';
    execute 'create index if not exists conversations_user_id_idx on public.conversations (user_id)';
  end if;

  if to_regclass('public.messages') is not null then
    execute 'create index if not exists messages_conversation_id_idx on public.messages (conversation_id)';
    execute 'create index if not exists messages_user_id_idx on public.messages (user_id)';
  end if;
end;
$$;

create index if not exists nyx_conversations_project_user_fk_idx on public.nyx_conversations (project_id, user_id);
create index if not exists nyx_core_memory_project_user_fk_idx on public.nyx_core_memory (project_id, user_id);
create index if not exists nyx_project_assets_project_user_fk_idx on public.nyx_project_assets (project_id, user_id);
create index if not exists nyx_project_assets_user_id_idx on public.nyx_project_assets (user_id);
create index if not exists nyx_research_sources_project_user_fk_idx on public.nyx_research_sources (project_id, user_id);
create index if not exists nyx_research_sources_user_id_idx on public.nyx_research_sources (user_id);
create index if not exists nyx_studio_execution_ledger_user_id_idx on public.nyx_studio_execution_ledger (user_id);
create index if not exists nyx_studio_tasks_parent_task_id_idx on public.nyx_studio_tasks (parent_task_id);
create index if not exists nyx_studio_tasks_project_user_fk_idx on public.nyx_studio_tasks (project_id, user_id);
create index if not exists nyx_tiktok_oauth_states_user_id_idx on public.nyx_tiktok_oauth_states (user_id);

do $$
begin
  if to_regclass('public.projects') is not null then
    execute 'create index if not exists projects_user_id_idx on public.projects (user_id)';
  end if;
end;
$$;

do $$
begin
  if to_regclass('public.research_references') is not null then
    execute 'create index if not exists research_references_conversation_id_idx on public.research_references (conversation_id)';
    execute 'create index if not exists research_references_project_id_idx on public.research_references (project_id)';
    execute 'create index if not exists research_references_user_id_idx on public.research_references (user_id)';
  end if;
end;
$$;
