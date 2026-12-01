import { supabase } from "./supabase";

const BUCKET = "nyx-chat-attachments";
const MAX_BYTES = 50 * 1024 * 1024;

async function extractVideoFrames(file) {
  const localUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "metadata";
  video.src = localUrl;
  try {
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error("This video could not be decoded in the browser."));
      setTimeout(() => reject(new Error("Video preview timed out.")), 12000);
    });
    if (!Number.isFinite(video.duration) || video.duration <= 0) return [];
    const times = [...new Set([0.1, 0.5, 0.9].map(part => Math.min(Math.max(0, video.duration * part), Math.max(0, video.duration - 0.05))))];
    const frames = [];
    for (const time of times) {
      await new Promise((resolve, reject) => {
        video.onseeked = resolve;
        video.onerror = () => reject(new Error("Could not read a video frame."));
        video.currentTime = time;
      });
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) continue;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.78));
      if (blob) frames.push({ blob, seconds: Number(time.toFixed(2)) });
    }
    return frames;
  } catch {
    return [];
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(localUrl);
  }
}

async function uploadVideoFrame(frame, ownerId, folderId, videoName, index) {
  const path = ownerId + "/" + folderId + "/" + crypto.randomUUID() + "-frame-" + index + ".jpg";
  const { error } = await supabase.storage.from(BUCKET).upload(path, frame.blob, { contentType: "image/jpeg", upsert: false });
  if (error) return null;
  const { data, error: signedError } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 10);
  return signedError ? null : { url: data?.signedUrl, seconds: frame.seconds, name: videoName };
}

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
    let frames = [];
    if (file.type.startsWith("video/")) {
      const extracted = await extractVideoFrames(file);
      const frameResults = await Promise.all(extracted.map((frame, index) => uploadVideoFrame(frame, ownerId, folderId, file.name, index + 1)));
      frames = frameResults.filter(Boolean);
    }
    uploaded.push({
      name: file.name,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      bucket: BUCKET,
      path,
      url: signed.signedUrl,
      frames,
      kind: file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "file"
    });
  }
  return uploaded;
}

export function attachmentDisplay(items = []) {
  return items.map(({ name, mimeType, size, kind, path, frames }) => ({ name, mimeType, size, kind, path, frames: (frames || []).map(frame => ({ seconds: frame.seconds, path: null })) }));
}
