-- Private storage for attachments sent in any NYX conversation or studio.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'nyx-chat-attachments',
  'nyx-chat-attachments',
  false,
  52428800,
  array[
    'image/jpeg','image/png','image/webp','image/gif','image/heic',
    'video/mp4','video/webm','video/quicktime',
    'audio/mpeg','audio/mp4','audio/wav','audio/ogg','audio/webm','audio/aac',
    'application/pdf','text/plain','text/markdown','application/json',
    'application/zip','application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "NYX chat attachment owners read" on storage.objects;
create policy "NYX chat attachment owners read" on storage.objects
for select to authenticated using (
  bucket_id = 'nyx-chat-attachments'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "NYX chat attachment owners upload" on storage.objects;
create policy "NYX chat attachment owners upload" on storage.objects
for insert to authenticated with check (
  bucket_id = 'nyx-chat-attachments'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "NYX chat attachment owners delete" on storage.objects;
create policy "NYX chat attachment owners delete" on storage.objects
for delete to authenticated using (
  bucket_id = 'nyx-chat-attachments'
  and (storage.foldername(name))[1] = auth.uid()::text
);
