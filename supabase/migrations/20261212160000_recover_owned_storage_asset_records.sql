-- Restore project-asset index rows for files that already exist in private
-- storage but were never registered in nyx_project_assets by older workflows.
-- Never move, delete, or expose the underlying objects. Only recover objects
-- whose path owner and project owner both match.
INSERT INTO public.nyx_project_assets (
  project_id,
  user_id,
  studio_id,
  asset_type,
  storage_bucket,
  storage_path,
  file_name,
  mime_type,
  size_bytes,
  metadata,
  created_at,
  updated_at
)
SELECT
  p.id,
  p.user_id,
  CASE
    WHEN lower(regexp_replace(file_part, '^[0-9a-fA-F-]{36}-', '')) LIKE 'nyx-campaign%' THEN 'marketing'
    WHEN lower(file_part) LIKE 'nyx-character-bounce-animation%' THEN 'animation'
    WHEN lower(file_part) LIKE 'nyx-impact%' THEN 'audio'
    WHEN lower(file_part) LIKE 'nyx-hip-hop%' THEN 'music'
    WHEN lower(file_part) LIKE '%manuscript%' THEN 'books'
    WHEN lower(file_part) LIKE '%research.md' THEN 'research'
    WHEN lower(file_part) LIKE 'source-video-%' THEN 'film'
    ELSE 'film'
  END,
  CASE
    WHEN lower(COALESCE(o.metadata->>'mimetype', '')) LIKE 'video/%' THEN 'video'
    WHEN lower(COALESCE(o.metadata->>'mimetype', '')) LIKE 'audio/%' THEN 'audio'
    WHEN lower(COALESCE(o.metadata->>'mimetype', '')) LIKE 'image/%' THEN 'image'
    ELSE 'document'
  END,
  o.bucket_id,
  o.name,
  regexp_replace(file_part, '^[0-9a-fA-F-]{36}-', ''),
  COALESCE(NULLIF(o.metadata->>'mimetype', ''), 'application/octet-stream'),
  NULLIF(o.metadata->>'size', '')::bigint,
  jsonb_build_object(
    'recoveredFromStorageIndex', true,
    'recoveredAt', now(),
    'recoveryReason', 'Existing private storage object had no nyx_project_assets row',
    'storageMetadata', COALESCE(o.metadata, '{}'::jsonb),
    'qualityStatus', 'needs_review',
    'handoffReady', false
  ),
  o.created_at,
  now()
FROM storage.objects o
CROSS JOIN LATERAL (
  SELECT split_part(o.name, '/', 3) AS file_part
) f
JOIN public.nyx_projects p
  ON p.id::text = split_part(o.name, '/', 2)
 AND p.user_id = o.owner_id::uuid
WHERE o.bucket_id = 'nyx-project-assets'
  AND split_part(o.name, '/', 1) = o.owner_id
  AND split_part(o.name, '/', 2) <> ''
  AND f.file_part <> ''
  AND NOT EXISTS (
    SELECT 1
    FROM public.nyx_project_assets a
    WHERE a.storage_bucket = o.bucket_id
      AND a.storage_path = o.name
  );
