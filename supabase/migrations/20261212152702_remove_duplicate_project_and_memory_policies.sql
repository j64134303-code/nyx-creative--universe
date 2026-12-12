-- The following policies duplicated the same ownership predicates already
-- enforced by the broader NYX owner-management policies. Removing duplicates
-- preserves the existing access rules while avoiding repeated policy checks.
DROP POLICY IF EXISTS "Users can delete own projects" ON public.nyx_projects;
DROP POLICY IF EXISTS "Users can delete their own projects" ON public.nyx_projects;
DROP POLICY IF EXISTS "Users can create own projects" ON public.nyx_projects;
DROP POLICY IF EXISTS "Users can create their own projects" ON public.nyx_projects;
DROP POLICY IF EXISTS "Users can view own projects" ON public.nyx_projects;
DROP POLICY IF EXISTS "Users can view their own projects" ON public.nyx_projects;
DROP POLICY IF EXISTS "Users can update own projects" ON public.nyx_projects;
DROP POLICY IF EXISTS "Users can update their own projects" ON public.nyx_projects;

DROP POLICY IF EXISTS nyx_memory_settings_delete_own ON public.nyx_memory_settings;
DROP POLICY IF EXISTS nyx_memory_settings_insert_own ON public.nyx_memory_settings;
DROP POLICY IF EXISTS nyx_memory_settings_select_own ON public.nyx_memory_settings;
DROP POLICY IF EXISTS nyx_memory_settings_update_own ON public.nyx_memory_settings;
