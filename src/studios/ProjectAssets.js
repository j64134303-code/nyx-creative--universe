import { inspectStudioArtifactFile } from "./StudioArtifactQuality.js";
import { supabase } from "../lib/supabase";

const BUCKET = "nyx-project-assets";
const MAX_FILE_BYTES = 50 * 1024 * 1024;

function safeFileName(name) {
  return String(name || "asset")
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .slice(-120) || "asset";
}

async function getOwner() {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) {
    throw new Error("Please sign in before managing project assets.");
  }
  return data.user;
}

async function assertProjectOwner(projectId, userId) {
  if (!projectId) throw new Error("Select a shared project first.");
  const { data, error } = await supabase
    .from("nyx_projects")
    .select("id")
    .eq("id", projectId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !data) {
    throw new Error("NYX could not verify access to this project.");
  }
}

export async function saveProjectAsset({
  projectId,
  studioId,
  file,
  assetType = "file",
  metadata = {}
}) {
  if (!(file instanceof File)) throw new Error("Choose a file to upload.");
  if (file.size > MAX_FILE_BYTES) {
    throw new Error("This file is larger than NYX's 50 MB upload limit.");
  }
  const quality = await inspectStudioArtifactFile(file, studioId, metadata);
  if (!quality.valid) {
    throw new Error("NYX quality check failed (" + quality.errors.join(", ") + "). The file was not uploaded or handed to another studio.");
  }
  metadata = { ...metadata, qualityStatus: quality.status, qualityChecks: quality.checks, qualityEvidence: quality.evidence, qualityVerifiedAt: new Date().toISOString() };

  const user = await getOwner();
  await assertProjectOwner(projectId, user.id);

  const fileName = safeFileName(file.name);
  const storagePath = `${user.id}/${projectId}/${crypto.randomUUID()}-${fileName}`;

  let uploadError = null;
  let uploaded = false;
  let lastNetworkError = null;
  for (let attempt = 0; attempt < 3 && !uploaded; attempt += 1) {
    try {
      const result = await supabase.storage
        .from(BUCKET)
        .upload(storagePath, file, {
          contentType: file.type || "application/octet-stream",
          // The path is unique to this save attempt, so upsert is safe on a
          // retry after a response was lost but the object reached storage.
          upsert: attempt > 0
        });
      uploadError = result.error || null;
      if (!uploadError) {
        uploaded = true;
        break;
      }
      const message = String(uploadError.message || "");
      if (!/fetch|network|timeout|connection|load failed/i.test(message) || attempt === 2) break;
      lastNetworkError = uploadError;
    } catch (error) {
      lastNetworkError = error;
      if (!/fetch|network|timeout|connection|load failed/i.test(String(error?.message || error)) || attempt === 2) break;
    }
    await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
  }
  if (!uploaded) {
    const detail = uploadError?.message || lastNetworkError?.message || "network request failed";
    throw new Error("NYX could not upload the " + (studioId || "studio") + " deliverable after 3 attempts: " + detail);
  }

  const { data, error: recordError } = await supabase
    .from("nyx_project_assets")
    .insert({
      project_id: projectId,
      user_id: user.id,
      studio_id: studioId || null,
      asset_type: assetType,
      storage_bucket: BUCKET,
      storage_path: storagePath,
      file_name: file.name,
      mime_type: file.type || "application/octet-stream",
      size_bytes: file.size,
      metadata
    })
    .select("*")
    .single();

  if (recordError) {
    await supabase.storage.from(BUCKET).remove([storagePath]);
    throw new Error(recordError.message || "NYX could not save the asset record.");
  }

  return data;
}

/** Create a fresh short-lived URL for a private project asset by its saved record ID. */
export async function refreshProjectAssetSignedUrl(asset) {
  if (!asset?.id) throw new Error("A saved project asset is required to refresh its secure URL.");
  const user = await getOwner();
  const { data: record, error: lookupError } = await supabase
    .from("nyx_project_assets")
    .select("id, project_id, storage_bucket, storage_path, asset_type, studio_id, metadata, file_name, mime_type, created_at")
    .eq("id", asset.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (lookupError || !record) throw new Error("NYX could not verify the saved character reference in Project Files.");
  await assertProjectOwner(record.project_id, user.id);
  if (record.asset_type !== "image") throw new Error("The selected character reference is not a saved image.");
  const { data: signed, error: signedError } = await supabase.storage
    .from(record.storage_bucket || BUCKET)
    .createSignedUrl(record.storage_path, 60 * 10);
  if (signedError || !signed?.signedUrl) {
    throw new Error("NYX could not create a fresh secure URL for the saved character image: " + (signedError?.message || "signed URL unavailable"));
  }
  return { ...record, signedUrl: signed.signedUrl };
}

export async function listProjectAssets({ projectId, studioId } = {}) {
  const user = await getOwner();
  await assertProjectOwner(projectId, user.id);

  let query = supabase
    .from("nyx_project_assets")
    .select("*")
    .eq("project_id", projectId)
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);

  if (studioId) query = query.eq("studio_id", studioId);

  const { data, error } = await query;
  if (error) throw new Error(error.message || "NYX could not load project assets.");

  return Promise.all((data || []).map(async asset => {
    const { data: signed, error: signedError } = await supabase.storage
      .from(asset.storage_bucket || BUCKET)
      .createSignedUrl(asset.storage_path, 60 * 10);

    return {
      ...asset,
      signedUrl: signedError ? null : signed?.signedUrl || null
    };
  }));
}

export async function verifyResearchMediaPlayback(asset) {
  const user = await getOwner();
  if (!asset?.id) throw new Error("NYX did not return a saved video asset to verify.");
  const { data: record, error: lookupError } = await supabase
    .from("nyx_project_assets")
    .select("id, project_id, storage_bucket, storage_path, metadata, mime_type, file_name")
    .eq("id", asset.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (lookupError || !record) throw new Error("The downloaded video is saved, but NYX could not reopen its Project Files record for playback verification.");
  await assertProjectOwner(record.project_id, user.id);
  const bucket = record.storage_bucket || BUCKET;
  const { data: signed, error: signedError } = await supabase.storage
    .from(bucket)
    .createSignedUrl(record.storage_path, 60 * 5);
  if (signedError || !signed?.signedUrl) throw new Error("The video is saved, but NYX could not create a secure playback URL: " + (signedError?.message || "signed URL unavailable"));
  let durationSeconds;
  try {
    // Browser metadata and seek requests verify playback without downloading the full file.
    durationSeconds = await verifyPlayableVideoUrl(signed.signedUrl);
  } catch (error) {
    const failure = String(error?.message || "The stored video could not be decoded.").slice(0, 400);
    await supabase.from("nyx_project_assets").update({
      metadata: { ...(record.metadata || {}), playbackVerified: false, playbackVerification: "browser-decode-failed", playbackError: failure }
    }).eq("id", record.id).eq("user_id", user.id);
    throw new Error("The video was downloaded and saved, but browser playback verification failed: " + failure);
  }
  const metadata = {
    ...(record.metadata || {}),
    playbackVerified: true,
    playbackVerification: "stored-file-browser-decoded-and-seeked",
    playbackVerifiedAt: new Date().toISOString(),
    durationSeconds
  };
  const { data: updated, error: updateError } = await supabase
    .from("nyx_project_assets")
    .update({ metadata })
    .eq("id", record.id)
    .eq("user_id", user.id)
    .select("*")
    .single();
  if (updateError || !updated) throw new Error("The video plays, but NYX could not save its playback-verification status.");
  return { ...updated, signedUrl: signed.signedUrl, durationSeconds };
}

/** Finalize a NYX Brain media operation only after the saved video passes browser decode and seek checks. */
export async function verifyBrainMediaPlayback(asset, { runId, operationKey } = {}) {
  if (!runId || !operationKey) throw new Error("NYX needs the execution run and operation to complete media verification.");
  const verified = await verifyResearchMediaPlayback(asset);
  const frames = await sampleVideoFrames(verified.signedUrl, verified.durationSeconds);
  const { data, error } = await supabase.functions.invoke("nyx-brain", {
    body: { action: "confirm_media_playback", assetId: verified.id, runId, operationKey, frames }
  });
  if (error) throw new Error(error.message || "The video plays, but NYX could not finalize its Brain operation.");
  if (!data?.success || data.playbackVerified !== true || data.contentVerified !== true) {
    throw new Error(data?.error || "The saved video plays, but NYX could not visually confirm that it contains the requested subject.");
  }
  return { ...verified, brainVerification: data };
}


async function sampleVideoFrames(url, durationSeconds) {
  if (!url || !Number.isFinite(Number(durationSeconds)) || Number(durationSeconds) <= 0) {
    throw new Error("NYX needs a playable saved video before checking its visual content.");
  }
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  const waitFor = (eventName, timeoutMs = 12000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error("NYX could not sample the saved video's frames.")), timeoutMs);
    const finish = error => {
      clearTimeout(timer);
      video.removeEventListener(eventName, onReady);
      video.removeEventListener("error", onError);
      if (error) reject(error); else resolve();
    };
    const onReady = () => finish();
    const onError = () => finish(new Error("The saved video could not be decoded for visual inspection."));
    video.addEventListener(eventName, onReady, { once: true });
    video.addEventListener("error", onError, { once: true });
  });
  try {
    await waitFor("loadedmetadata");
    const duration = Number(video.duration);
    if (!Number.isFinite(duration) || duration <= 0) throw new Error("The saved video has no usable duration.");
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 512 / Math.max(video.videoWidth || 512, video.videoHeight || 512));
    canvas.width = Math.max(1, Math.round((video.videoWidth || 512) * scale));
    canvas.height = Math.max(1, Math.round((video.videoHeight || 512) * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("NYX could not prepare a frame for visual inspection.");
    const points = [...new Set([Math.min(0.1, duration * 0.05), duration * 0.5, Math.max(0.1, duration * 0.9)])];
    const frames = [];
    for (const timestampSeconds of points) {
      const target = Math.min(Math.max(0, timestampSeconds), Math.max(0, duration - 0.08));
      if (Math.abs(video.currentTime - target) > 0.03) {
        const seeked = waitFor("seeked");
        video.currentTime = target;
        await seeked;
      }
      if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
        await waitFor("loadeddata");
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageDataUrl = canvas.toDataURL("image/jpeg", 0.62);
      if (imageDataUrl.length > 620000) throw new Error("A sampled video frame is too large for NYX visual inspection.");
      frames.push({ timestampSeconds: target, imageDataUrl });
    }
    return frames;
  } catch (error) {
    const message = String(error?.message || "The video could not be visually inspected.");
    if (/tainted|cross-origin|security/i.test(message)) {
      throw new Error("The video plays, but its storage host blocks secure frame inspection. NYX cannot confirm the visible subject.");
    }
    throw error;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
}

async function verifyPlayableVideoUrl(url) {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    let duration = 0, seeked = false, frameReady = false, settled = false;
    const timeout = setTimeout(() => finish(new Error("The stored video could not be decoded and seeked by the browser.")), 15000);
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (error) reject(error); else resolve(value);
    };
    const complete = () => {
      if (seeked && frameReady && video.videoWidth > 0 && video.videoHeight > 0) finish(null, duration);
    };
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () => {
      duration = Number(video.duration);
      if (!Number.isFinite(duration) || duration <= 0) {
        finish(new Error("The stored video has no readable duration."));
        return;
      }
      const target = Math.min(Math.max(0.05, duration * 0.25), Math.max(0.05, duration - 0.05));
      try { video.currentTime = target; }
      catch { finish(new Error("The stored video cannot seek to a playable frame.")); }
    };
    video.onloadeddata = () => { frameReady = video.readyState >= 2; complete(); };
    video.oncanplay = () => { frameReady = video.readyState >= 2; complete(); };
    video.onseeked = () => { seeked = true; complete(); };
    video.onerror = () => finish(new Error("The stored video is not playable in this browser or uses an unsupported codec."));
    video.src = url;
    video.load();
  });
}

export async function deleteProjectAsset(asset) {
  const user = await getOwner();
  if (!asset?.id || !asset?.storage_path) throw new Error("Invalid project asset.");

  const { data: record, error: lookupError } = await supabase
    .from("nyx_project_assets")
    .select("id, storage_bucket, storage_path, project_id")
    .eq("id", asset.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (lookupError || !record) throw new Error("NYX could not verify this asset.");

  await assertProjectOwner(record.project_id, user.id);

  const { error: storageError } = await supabase.storage
    .from(record.storage_bucket || BUCKET)
    .remove([record.storage_path]);

  if (storageError) throw new Error(storageError.message || "NYX could not remove the file.");

  const { error: deleteError } = await supabase
    .from("nyx_project_assets")
    .delete()
    .eq("id", record.id)
    .eq("user_id", user.id);

  if (deleteError) throw new Error(deleteError.message || "File removed, but its record could not be deleted.");
}


/** Import a direct downloadable video file; never resolve or scrape player/post pages. */
export async function importDirectVideoUrl({ projectId, studioId = "film", url, sourceUrl = "", sourceTitle = "", description = "", creator = "", license = "", licenseUrl = "", attribution = "", locationEvidence = "", contentEvidence = "" }) {
  let parsed;
  try { parsed = new URL(String(url || "").trim()); } catch { throw new Error("Paste a direct video-file download URL, not a TikTok post link."); }
  if (parsed.protocol !== "https:") throw new Error("Only secure HTTPS video downloads are supported.");
  const host = parsed.hostname.toLowerCase();
  const allowedHost = /(^|\.)(tiktokcdn\.com|tiktokv\.com|byteoversea\.com|ibytedtos\.com)$/i.test(host);
  const mediaPath = /\.(mp4|webm|mov)(?:$)/i.test(parsed.pathname);
  if (!allowedHost && !mediaPath) throw new Error("This is not a direct video-file URL. Use the creator-enabled official download link.");
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45000);
  let response;
  try {
    response = await fetch(parsed.toString(), { credentials: "omit", signal: controller.signal });
    if (!response.ok) throw new Error("The video host refused the download (HTTP " + response.status + ").");
    const declaredSize = Number(response.headers.get("content-length") || 0);
    if (declaredSize > MAX_FILE_BYTES) throw new Error("This video exceeds NYX's 50 MB project-file limit.");
    const blob = await response.blob();
    const responseType = String(blob.type || response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const isRecognisedVideo = responseType.startsWith("video/") || responseType === "application/octet-stream" || !responseType;
    const isDirectVideoUrl = mediaPath || allowedHost;
    if (!blob.size || !isDirectVideoUrl || !isRecognisedVideo) {
      throw new Error("The video host did not return a playable video file" + (responseType ? " (received " + responseType + ")." : "."));
    }
    if (blob.size > MAX_FILE_BYTES) throw new Error("This video exceeds NYX's 50 MB project-file limit.");
    const extension = /\.(mp4|webm|mov)(?:$)/i.exec(parsed.pathname)?.[1] || (responseType.includes("webm") ? "webm" : "mp4");
    const inferredMime = extension.toLowerCase() === "webm" ? "video/webm" : extension.toLowerCase() === "mov" ? "video/quicktime" : "video/mp4";
    const playableDuration = await verifyPlayableVideoBlob(blob);
    const file = new File([blob], "source-video-" + Date.now() + "." + extension, { type: responseType.startsWith("video/") ? responseType : inferredMime });
    const licenceCleared = /CC0|CC BY(?:-SA)? 4\.0|CC BY(?:-SA)? 3\.0|Public domain/i.test(license);
    return await saveProjectAsset({
      projectId, studioId, file, assetType: "video",
      metadata: {
        importedFrom: "direct-download-video-url",
        sourceUrl: String(sourceUrl || "").slice(0, 2000),
        sourceTitle: String(sourceTitle || "").slice(0, 300),
        description: String(description || "").slice(0, 1200),
        downloadUrl: parsed.origin + parsed.pathname,
        creator: String(creator || "").slice(0, 200),
        license: String(license || "").slice(0, 200),
        licenseUrl: String(licenseUrl || "").slice(0, 1000),
        attribution: String(attribution || "").slice(0, 1000),
        locationEvidence: String(locationEvidence || "").slice(0, 500),
        contentEvidence: String(contentEvidence || "").slice(0, 500),
        durationSeconds: playableDuration,
        playbackVerified: true,
        playbackVerification: "browser-decoded-and-seeked",
        playbackVerifiedAt: new Date().toISOString(),
        sourceAttributionRequired: true,
        draftUseOnly: !licenceCleared,
        publicationReuseStatus: licenceCleared ? "source-licence-cleared" : "permission-not-established",
        privateDraftNotice: licenceCleared ? "" : "Imported for private working-draft editing only. Public reuse permission is not established; verify rights before publication."
      }
    });
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("The video download timed out after 45 seconds. No file was saved; try a smaller clip or another source.");
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
/** Import research media through NYX's authenticated server-side downloader. */
export async function importResearchMedia({ projectId, studioId = "film", mediaType, source }) {
  if (!projectId || !source?.downloadUrl || !source?.url) throw new Error("A saved project and direct media source are required.");
  const { data, error } = await supabase.functions.invoke("nyx-core", {
    body: {
      action: "research_import_media", projectId, studioId,
      message: "Import this researched " + mediaType + " into the project library.",
      mediaType, downloadUrl: source.downloadUrl, sourceUrl: source.url,
      sourceTitle: source.title, provider: source.platform, creator: source.creator,
      license: source.license, licenseUrl: source.licenseUrl, attribution: source.attribution,
      locationEvidence: source.locationEvidence, contentEvidence: source.contentEvidence,
      reuseStatus: source.reuseStatus || "unverified", memeOverlay: source.memeOverlay === true
    }
  });
  if (error) {
    let detail = error.message || "NYX could not import this research media.";
    const response = error.context;
    if (response && typeof response.clone === "function") {
      try {
        const raw = await response.clone().text();
        if (raw) {
          try {
            const body = JSON.parse(raw);
            detail = body?.error || body?.message || raw.slice(0, 400);
          } catch { detail = raw.slice(0, 400); }
        }
      } catch { /* Keep the original SDK error if its response body is unavailable. */ }
    }
    throw new Error(String(detail).replace(/Bearer\s+\S+/gi, "Bearer [redacted]").slice(0, 500));
  }
  if (!data?.success || !data?.asset) throw new Error(data?.error || "NYX did not confirm that the file was saved.");
  return data.asset;
}

export async function verifyPlayableVideoBlob(blob) {
  if (!(blob instanceof Blob) || !blob.size) throw new Error("The video file is empty.");
  const url = URL.createObjectURL(blob);
  try { return await verifyPlayableVideoUrl(url); }
  finally { URL.revokeObjectURL(url); }
}

