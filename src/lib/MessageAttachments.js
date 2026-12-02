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

function captureVideoFrame(video, time) {
  if (!video.videoWidth || !video.videoHeight || video.readyState < 2) return null;
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) return null;
  try {
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
  } catch {
    return null;
  }
  return new Promise(resolve => canvas.toBlob(blob => resolve(blob ? { blob, seconds: Number(time.toFixed(2)) } : null), "image/jpeg", 0.82));
}

async function waitForPresentedFrame(video, timeoutMs = 5000) {
  if (typeof video.requestVideoFrameCallback === "function") {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for a decoded video frame.")), timeoutMs);
      video.requestVideoFrameCallback(() => { clearTimeout(timer); resolve(); });
    });
    return;
  }
  await new Promise(resolve => setTimeout(resolve, 250));
}

async function extractVideoFrames(file) {
  const localUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.setAttribute("playsinline", "");
  video.preload = "auto";
  video.src = localUrl;
  const frames = [];
  const errors = [];
  const addCurrentFrame = async () => {
    const frame = await captureVideoFrame(video, Number(video.currentTime || 0));
    if (frame && !frames.some(existing => Math.abs(existing.seconds - frame.seconds) < 0.15)) frames.push(frame);
  };

  try {
    const metadataReady = waitForMediaEvent(video, "loadedmetadata");
    video.load();
    await metadataReady;
    if (!Number.isFinite(video.duration) || video.duration <= 0 || !video.videoWidth || !video.videoHeight) {
      throw new Error("The browser could not read this video's duration or dimensions. It may use an unsupported codec.");
    }
    if (video.readyState < 2) await waitForMediaEvent(video, "loadeddata");

    // Adapt the number of samples to clip length and spread them evenly
    // across the full duration. This gives longer clips a more useful
    // chronological overview without flooding the upload with thumbnails.
    const duration = video.duration;
    const sampleCount = duration <= 8 ? 4
      : duration <= 20 ? 6
      : duration <= 60 ? 8
      : 10;
    const targets = [...new Set(Array.from({ length: sampleCount }, (_, index) => {
      const fraction = sampleCount === 1 ? 0.5 : index / (sampleCount - 1);
      return Number(Math.max(0, Math.min(
        duration * (0.05 + fraction * 0.9),
        Math.max(0, duration - 0.05)
      )).toFixed(2));
    }))];

    for (const time of targets) {
      if (frames.length >= sampleCount) break;
      try {
        await seekVideo(video, time);
        await addCurrentFrame();
      } catch (error) {
        errors.push(error instanceof Error ? error.message : "A video seek failed.");
      }
    }

    // Some Android browsers expose metadata but fail to render after seeking.
    // A muted playback pass gives the decoder another path to present frames.
    if (frames.length < Math.min(3, sampleCount)) {
      try {
        video.currentTime = 0;
        if (video.readyState < 2) await waitForMediaEvent(video, "loadeddata");
        await video.play();
        const playbackTargets = targets;
        for (const target of playbackTargets) {
          if (frames.length >= sampleCount) break;
          const deadline = Date.now() + 8000;
          while (video.currentTime < target && Date.now() < deadline) {
            await waitForPresentedFrame(video, 1500).catch(() => {});
          }
          await addCurrentFrame();
        }
      } catch (error) {
        errors.push(error instanceof Error ? error.message : "Video playback fallback failed.");
      }
    }

    video.pause();
    if (!frames.length) {
      const detail = errors.length ? " " + errors.slice(0, 2).join(" ") : "";
      throw new Error("The browser decoded the file but could not capture a video frame." + detail);
    }
    return frames.slice(0, sampleCount);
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
    const lowerName = String(file.name || "").toLowerCase();
    const extensionMime = /\.mp4$/.test(lowerName) ? "video/mp4"
      : /\.(mov|qt)$/.test(lowerName) ? "video/quicktime"
      : /\.webm$/.test(lowerName) ? "video/webm"
      : /\.(m4v)$/.test(lowerName) ? "video/mp4"
      : /\.(mp3)$/.test(lowerName) ? "audio/mpeg"
      : /\.(m4a)$/.test(lowerName) ? "audio/mp4"
      : /\.(wav)$/.test(lowerName) ? "audio/wav"
      : /\.(ogg|oga)$/.test(lowerName) ? "audio/ogg"
      : "";
    const mimeType = file.type && file.type !== "application/octet-stream" ? file.type : (extensionMime || file.type || "application/octet-stream");
    const kind = mimeType.startsWith("image/") ? "image" : mimeType.startsWith("video/") ? "video" : mimeType.startsWith("audio/") ? "audio" : "file";
    if (file.size > MAX_BYTES) throw new Error(file.name + " is larger than NYX's 50 MB limit.");
    const safeName = String(file.name || "attachment").normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-100);
    const path = ownerId + "/" + folderId + "/" + crypto.randomUUID() + "-" + (safeName || "attachment");
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
      contentType: mimeType,
      upsert: false
    });
    if (error) throw new Error("Could not upload " + file.name + ": " + error.message);
    const { data: signed, error: signedError } = await supabase.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
    if (signedError || !signed?.signedUrl) throw new Error("Uploaded " + file.name + ", but NYX could not prepare it for analysis.");

    let frames = [];
    let analysisWarning = "";
    if (kind === "video") {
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
      mimeType,
      size: file.size,
      bucket: BUCKET,
      path,
      url: signed.signedUrl,
      frames,
      analysisWarning,
      kind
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
