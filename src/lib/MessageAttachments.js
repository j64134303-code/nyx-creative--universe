import { supabase } from "./supabase";

const BUCKET = "nyx-chat-attachments";
const MAX_BYTES = 50 * 1024 * 1024;
const SIGNED_URL_SECONDS = 60 * 30;

function waitForMediaEvent(video, eventName, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener(eventName, onReady);
      video.removeEventListener("error", onError);
    };
    const onReady = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error("The browser could not decode this video.")); };
    video.addEventListener(eventName, onReady, { once: true });
    video.addEventListener("error", onError, { once: true });
    timer = setTimeout(() => {
      cleanup();
      reject(new Error("Video frame extraction timed out."));
    }, timeoutMs);
  });
}

async function seekVideo(video, time) {
  if (Math.abs(video.currentTime - time) < 0.02) {
    if (video.readyState < 2) await waitForMediaEvent(video, "loadeddata");
    return;
  }
  const ready = waitForMediaEvent(video, "seeked");
  video.currentTime = time;
  await ready;
  if (video.readyState < 2) await waitForMediaEvent(video, "loadeddata");
}

async function extractVideoFrames(file) {
  const localUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = localUrl;
  try {
    const metadataReady = waitForMediaEvent(video, "loadedmetadata");
    video.load();
    await metadataReady;
    if (!Number.isFinite(video.duration) || video.duration <= 0 || !video.videoWidth || !video.videoHeight) {
      throw new Error("The video has no readable duration or dimensions.");
    }

    const duration = video.duration;
    const candidates = duration < 1
      ? [0]
      : [Math.min(0.2, duration / 4), duration / 2, Math.max(0, duration - Math.min(0.2, duration / 10))];
    const times = [...new Set(candidates.map(value => Math.max(0, Math.min(value, duration - 0.04))))];
    const frames = [];

    for (const time of times) {
      try {
        await seekVideo(video, time);
        if (!video.videoWidth || !video.videoHeight) continue;
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) continue;
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.82));
        if (blob) frames.push({ blob, seconds: Number(time.toFixed(2)) });
      } catch (error) {
        console.warn("NYX could not extract a video frame at", time, error);
      }
    }
    if (!frames.length) throw new Error("The browser could not extract any readable frames from this video.");
    return frames;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(localUrl);
  }
}

async function uploadVideoFrame(frame, ownerId, folderId, videoName, index) {
  const path = ownerId + "/" + folderId + "/" + crypto.randomUUID() + "-frame-" + index + ".jpg";
  const { error } = await supabase.storage.from(BUCKET).upload(path, frame.blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw new Error("Could not upload a video preview frame: " + error.message);
  const { data, error: signedError } = await supabase.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
  if (signedError || !data?.signedUrl) throw new Error("Could not prepare a video preview frame for analysis.");
  return { url: data.signedUrl, path, seconds: frame.seconds, name: videoName };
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
    const { data: signed, error: signedError } = await supabase.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
    if (signedError || !signed?.signedUrl) throw new Error("Uploaded " + file.name + ", but NYX could not prepare it for analysis.");

    let frames = [];
    let analysisWarning = "";
    if (file.type.startsWith("video/")) {
      try {
        const extracted = await extractVideoFrames(file);
        const frameResults = await Promise.allSettled(extracted.map((frame, index) => uploadVideoFrame(frame, ownerId, folderId, file.name, index + 1)));
        frames = frameResults.filter(result => result.status === "fulfilled").map(result => result.value);
        if (!frames.length) throw new Error("The video was uploaded, but none of its preview frames could be uploaded for analysis.");
      } catch (error) {
        analysisWarning = error instanceof Error ? error.message : "Video frames could not be prepared.";
        console.warn("NYX video visual analysis preparation failed:", analysisWarning);
      }
    }

    uploaded.push({
      name: file.name,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      bucket: BUCKET,
      path,
      url: signed.signedUrl,
      frames,
      analysisWarning,
      kind: file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "file"
    });
  }
  return uploaded;
}

export async function refreshMessageAttachments(items = []) {
  const refreshed = [];
  for (const file of items) {
    if (!file?.path) continue;
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(file.path, SIGNED_URL_SECONDS);
    if (error || !data?.signedUrl) continue;
    const frames = [];
    for (const frame of file.frames || []) {
      if (!frame?.path) continue;
      const { data: frameData, error: frameError } = await supabase.storage.from(BUCKET).createSignedUrl(frame.path, SIGNED_URL_SECONDS);
      if (!frameError && frameData?.signedUrl) frames.push({ ...frame, url: frameData.signedUrl });
    }
    refreshed.push({ ...file, url: data.signedUrl, frames, status: "Uploaded" });
  }
  return refreshed;
}

export function attachmentDisplay(items = []) {
  return items.map(({ name, mimeType, size, kind, path, frames, analysisWarning }) => ({
    name, mimeType, size, kind, path, analysisWarning: analysisWarning || "",
    frames: (frames || []).map(frame => ({ seconds: frame.seconds, path: frame.path || null }))
  }));
}
