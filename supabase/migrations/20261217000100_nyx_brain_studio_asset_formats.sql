-- Allow the new Brain's vector character references and PCM WAV exports.
-- The bucket remains private; this only expands accepted file signatures/types.
update storage.buckets
set allowed_mime_types = array(
  select distinct mime
  from unnest(
    coalesce(allowed_mime_types,array[]::text[]) ||
    array['image/svg+xml','audio/wav']
  ) as mime
  order by mime
)
where id='nyx-project-assets';
