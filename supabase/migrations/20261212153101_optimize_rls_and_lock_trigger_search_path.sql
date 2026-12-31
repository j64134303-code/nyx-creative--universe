-- Evaluate the authenticated user once per statement instead of once per row.
-- The policy predicates and ownership rules remain unchanged.
DO $$
DECLARE
  policy_row record;
  statement text;
BEGIN
  FOR policy_row IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (
        COALESCE(qual, '') LIKE '%auth.uid()%'
        OR COALESCE(with_check, '') LIKE '%auth.uid()%'
      )
  LOOP
    statement := format('ALTER POLICY %I ON %I.%I', policy_row.policyname, policy_row.schemaname, policy_row.tablename);
    IF policy_row.qual IS NOT NULL THEN
      statement := statement || format(' USING (%s)', replace(policy_row.qual, 'auth.uid()', '(select auth.uid())'));
    END IF;
    IF policy_row.with_check IS NOT NULL THEN
      statement := statement || format(' WITH CHECK (%s)', replace(policy_row.with_check, 'auth.uid()', '(select auth.uid())'));
    END IF;
    EXECUTE statement;
  END LOOP;
END
$$;

-- Pin the shared timestamp trigger function to pg_catalog.
ALTER FUNCTION public.nyx_set_updated_at() SET search_path = pg_catalog;

-- Some upgraded installations have this legacy trigger function, while a
-- clean install does not. Harden it when present without making fresh installs
-- depend on an object that is not part of the current schema.
DO $$
BEGIN
  IF to_regprocedure('public.nyx_update_project_timestamp()') IS NOT NULL THEN
    EXECUTE 'ALTER FUNCTION public.nyx_update_project_timestamp() SET search_path = pg_catalog';
  END IF;
END
$$;

-- The primary key already enforces uniqueness on user_id; remove its
-- redundant identical index, which is not a separate constraint.
DROP INDEX IF EXISTS public.nyx_memory_settings_user_id_unique;
