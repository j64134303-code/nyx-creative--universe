-- Correct the studio classification of assets recovered from UUID-prefixed
-- storage names. Keep all recovered files review-only until the owning studio
-- explicitly verifies them.
UPDATE public.nyx_project_assets
SET studio_id = CASE
  WHEN lower(file_name) LIKE 'nyx-campaign%' THEN 'marketing'
  WHEN lower(file_name) LIKE 'nyx-character-bounce-animation%' THEN 'animation'
  WHEN lower(file_name) LIKE 'nyx-impact%' THEN 'audio'
  WHEN lower(file_name) LIKE 'nyx-hip-hop%' THEN 'music'
  WHEN lower(file_name) LIKE '%manuscript%' THEN 'books'
  WHEN lower(file_name) LIKE '%research.md' THEN 'research'
  WHEN lower(file_name) LIKE 'source-video-%' THEN 'film'
  ELSE studio_id
END
WHERE metadata->>'recoveredFromStorageIndex' = 'true';
