import { supabase } from "./supabase";

const BUCKET = "nyx-chat-attachments";
const MAX_BYTES = 50 * 1024 * 1024;

export async function uploadMessageAttachments(items, conversationId) {
  if (!items?.length) return [];
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth?.user) throw new Error("Please sign in before attaching files.");
  const ownerId = auth.user.id;
  const folderId = String(conversationId || crypto.randomUUID()).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 100);
  const uploaded = [];

  for (const item of items) {
    const file = item.file || item;
    if (!(file instanceof File)) throw new Error("An attachment could not be read. Please select it again.");
    if (file.size > MAX_BYTES) throw new Error(file.name + " is larger than NYX's 50 MB limit.");
    const safeName = String(file.name || "attachment").normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-100);
    const path = ownerId + "/" + folderId + "/" + crypto.randomUUID() + "-" + (safeName || "attachment");
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
      contentType: file.type || "application/octet-stream",
      upsert: false
    });
    if (error) throw new Error("Could not upload " + file.name + ": " + error.message);
    const { data: signed, error: signedError } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 10);
    if (signedError || !signed?.signedUrl) throw new Error("Uploaded " + file.name + ", but NYX could not prepare it for analysis.");
    uploaded.push({
      name: file.name,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      bucket: BUCKET,
      path,
      url: signed.signedUrl,
      kind: file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "file"
    });
  }
  return uploaded;
}

export function attachmentDisplay(items = []) {
  return items.map(({ name, mimeType, size, kind, path }) => ({ name, mimeType, size, kind, path }));
}
