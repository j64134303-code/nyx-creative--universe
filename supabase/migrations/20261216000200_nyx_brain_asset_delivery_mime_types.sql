-- Extend private NYX project storage for supported studio export formats.
-- Keep the bucket private and retain the existing 50 MB per-file limit.
update storage.buckets
set allowed_mime_types = array(
  select distinct mime
  from unnest(
    coalesce(allowed_mime_types,array[]::text[]) ||
    array[
      'application/epub+zip',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/x-ndjson',
      'application/octet-stream',
      'audio/x-wav',
      'audio/webm',
      'audio/aac',
      'audio/flac',
      'audio/m4a',
      'audio/x-m4a',
      'video/quicktime',
      'video/x-matroska',
      'video/ogg',
      'image/gif',
      'image/avif'
    ]
  ) as mime
  order by mime
)
where id='nyx-project-assets';
