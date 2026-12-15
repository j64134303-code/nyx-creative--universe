-- Add covering indexes for foreign keys identified by the Supabase performance advisor.
-- These indexes reduce scans during project cleanup, ownership checks and ledger/task joins.
create index if not exists conversations_project_id_idx on public.conversations (project_id);
create index if not exists conversations_user_id_idx on public.conversations (user_id);
create index if not exists messages_conversation_id_idx on public.messages (conversation_id);
create index if not exists messages_user_id_idx on public.messages (user_id);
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
create index if not exists projects_user_id_idx on public.projects (user_id);
create index if not exists research_references_conversation_id_idx on public.research_references (conversation_id);
create index if not exists research_references_project_id_idx on public.research_references (project_id);
create index if not exists research_references_user_id_idx on public.research_references (user_id);
