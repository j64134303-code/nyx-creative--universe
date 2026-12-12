-- Keep the private NYX project bucket compatible with EPUB exports.
-- Idempotent: preserve all existing MIME types and add the EPUB package type.
update storage.buckets
set allowed_mime_types = array(
  select distinct mime_type
  from unnest(coalesce(allowed_mime_types, array[]::text[]) || array['application/epub+zip']::text[]) as allowed(mime_type)
  order by mime_type
)
where id = 'nyx-project-assets';
