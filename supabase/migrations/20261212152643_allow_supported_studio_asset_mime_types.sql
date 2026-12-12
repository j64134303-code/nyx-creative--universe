-- Keep the private project-assets bucket aligned with file types produced
-- or imported by the NYX studio engines. In particular, HTML game exports
-- were rejected with HTTP 400 because text/html was missing.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY(
  SELECT DISTINCT mime
  FROM unnest(
    COALESCE(allowed_mime_types, ARRAY[]::text[]) ||
    ARRAY[
      'text/html',
      'text/csv',
      'audio/x-wav',
      'audio/webm',
      'audio/aac',
      'audio/flac',
      'video/quicktime'
    ]
  ) AS mime
  ORDER BY mime
)
WHERE id = 'nyx-project-assets';
