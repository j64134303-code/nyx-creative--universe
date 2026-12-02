-- Increase the private NYX project-assets bucket to 50 MB per file.
-- This is a new migration so it applies even when the original 20 MB migration
-- has already been run in the Supabase project.
update storage.buckets
set file_size_limit = 52428800
where id = 'nyx-project-assets';
