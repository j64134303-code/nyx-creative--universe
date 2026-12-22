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

let ownerRefreshPromise = null;

async function getOwner() {
  const firstCheck = await supabase.auth.getUser();
  if (!firstCheck.error && firstCheck.data?.user) return firstCheck.data.user;

  // A saved production can outlive the short-lived access token on mobile.
  // Refresh once, shared across parallel asset writes, then use only the
  // server-confirmed user returned by Auth (never the unverified local session).
  if (!ownerRefreshPromise) {
    ownerRefreshPromise = supabase.auth.refreshSession()
      .then(({ data, error }) => {
        if (error) throw error;
        if (!data?.user) throw new Error("Auth refresh returned no verified user.");
        return data.user;
      })
      .finally(() => { ownerRefreshPromise = null; });
  }

  try {
    return await ownerRefreshPromise;
  } catch (refreshError) {
    const retry = await supabase.auth.getUser();
    if (!retry.error && retry.data?.user) return retry.data.user;
    const detail = refreshError?.message || firstCheck.error?.message || retry.error?.message;
    throw new Error(
      "NYX could not verify your sign-in to manage project assets. " +
      (detail ? "Auth: " + detail : "Please sign in again and resume this saved run.")
    );
  }
}

async function assertProjectOwner(projectId, userId) {
  const normalizedProjectId = String(projectId || "").trim();
  if (!normalizedProjectId) throw new Error("Select a shared project first.");
  if (!userId) throw new Error("NYX could not verify your signed-in account.");

  let lastError = null;
  // A project can be created immediately before a studio run starts. Retry a
  // short, transient empty/error response rather than failing the whole run.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data, error } = await supabase
      .from("nyx_projects")
      .select("id, user_id")
      .eq("id", normalizedProjectId)
      .eq("user_id", userId)
      .limit(1)
      .maybeSingle();

    if (!error && data?.id === normalizedProjectId && data?.user_id === userId) return;
    if (error) lastError = error;
    if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 180 * (attempt + 1)));
  }

  const detail = lastError?.message ? " Database check: " + String(lastError.message).slice(0, 220) : "";
  throw new Error("NYX could not verify access to project " + normalizedProjectId + " for the signed-in account." + detail + " No file was uploaded.");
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
  metadata = { ...metadata, qualityStatus: metadata.qualityStatus === "reference_only" ? "reference_only" : quality.status, qualityChecks: quality.checks, qualityEvidence: quality.evidence, qualityVerifiedAt: new Date().toISOString() };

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

  // Verify the private stored object, not only the in-memory upload Blob.
  // Every studio that saves audio/video now shares the same browser decoder
  // gate before the artifact can be registered as a verified handoff.
  const mediaMime = String(file.type || "").toLowerCase().split(";")[0];
  if (mediaMime.startsWith("audio/") || mediaMime.startsWith("video/")) {
    try {
      const { data: signed, error: signedError } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(storagePath, 60 * 5);
      if (signedError || !signed?.signedUrl) {
        throw new Error(signedError?.message || "NYX could not reopen the stored media file.");
      }
      const durationSeconds = mediaMime.startsWith("audio/")
        ? await verifyPlayableAudioUrl(signed.signedUrl)
        : await verifyPlayableVideoUrl(signed.signedUrl);
      const verifiedMetadata = {
        ...(data.metadata || metadata),
        playbackVerified: true,
        playbackVerification: "stored-project-file-browser-decoded",
        playbackVerifiedAt: new Date().toISOString(),
        playbackDurationSeconds: durationSeconds,
        durationSeconds,
        qualityChecks: [
          ...(Array.isArray(metadata.qualityChecks) ? metadata.qualityChecks : []),
          { id: "stored_media_playback", passed: true, evidence: { durationSeconds, mimeType: mediaMime } }
        ],
        qualityEvidence: {
          ...(metadata.qualityEvidence && typeof metadata.qualityEvidence === "object" ? metadata.qualityEvidence : {}),
          playbackVerified: true,
          durationSeconds,
          mimeType: mediaMime
        }
      };
      const { data: verifiedRecord, error: verifyUpdateError } = await supabase
        .from("nyx_project_assets")
        .update({ metadata: verifiedMetadata })
        .eq("id", data.id)
        .eq("user_id", user.id)
        .select("*")
        .single();
      if (verifyUpdateError || !verifiedRecord) {
        throw new Error(verifyUpdateError?.message || "NYX could not save the stored-media verification record.");
      }
      return { ...verifiedRecord, signedUrl: signed.signedUrl };
    } catch (playbackError) {
      const reason = String(playbackError?.message || "Stored media playback verification failed.").slice(0, 500);
      const failedMetadata = {
        ...(data.metadata || metadata),
        qualityStatus: "failed",
        handoffReady: false,
        playbackVerified: false,
        playbackVerification: "stored-project-file-browser-decode-failed",
        playbackVerificationError: reason,
        qualityChecks: [
          ...(Array.isArray(metadata.qualityChecks) ? metadata.qualityChecks : []),
          { id: "stored_media_playback", passed: false, evidence: { error: reason, mimeType: mediaMime } }
        ]
      };
      const { error: failureUpdateError } = await supabase
        .from("nyx_project_assets")
        .update({ metadata: failedMetadata })
        .eq("id", data.id)
        .eq("user_id", user.id);
      if (failureUpdateError) {
        throw new Error("The media file was uploaded but could not be verified, and NYX could not persist the failed verification state: " + failureUpdateError.message);
      }
      throw new Error("The media file was saved but failed stored-file playback verification: " + reason);
    }
  }

  return data;
}

/** Create a fresh short-lived URL for any private project asset by its saved record ID. */
export async function refreshProjectAssetUrl(asset) {
  if (!asset?.id) throw new Error("A saved project asset is required to refresh its secure URL.");
  const user = await getOwner();
  const { data: record, error: lookupError } = await supabase
    .from("nyx_project_assets")
    .select("id, project_id, storage_bucket, storage_path, asset_type, studio_id, metadata, file_name, mime_type, created_at")
    .eq("id", asset.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (lookupError || !record) throw new Error("NYX could not verify access to this saved project asset.");
  await assertProjectOwner(record.project_id, user.id);
  const { data: signed, error: signedError } = await supabase.storage
    .from(record.storage_bucket || BUCKET)
    .createSignedUrl(record.storage_path, 60 * 10);
  if (signedError || !signed?.signedUrl) {
    throw new Error("NYX could not create a fresh secure URL for this saved project asset: " + (signedError?.message || "signed URL unavailable"));
  }
  return { ...record, signedUrl: signed.signedUrl };
}

export async function refreshProjectAssetSignedUrl(asset) {
  const refreshed = await refreshProjectAssetUrl(asset);
  if (refreshed.asset_type !== "image") throw new Error("The selected character reference is not a saved image.");
  return refreshed;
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

function verifyPlayableImageUrl(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    let settled = false;
    const timeout = setTimeout(() => finish(new Error("The stored image did not decode in the browser before the verification timeout.")), 15000);
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      image.onload = null;
      image.onerror = null;
      image.src = "";
      if (error) reject(error); else resolve(value);
    };
    image.decoding = "async";
    image.onload = () => {
      const width = Number(image.naturalWidth || image.width);
      const height = Number(image.naturalHeight || image.height);
      if (width <= 0 || height <= 0) {
        finish(new Error("The stored image has no readable dimensions."));
        return;
      }
      finish(null, { width, height });
    };
    image.onerror = () => finish(new Error("The stored image could not be decoded by the browser."));
    image.src = url;
  });
}

export async function verifySavedImageAsset(asset, { requireIdentity = false } = {}) {
  const user = await getOwner();
  if (!asset?.id) throw new Error("A saved project image is required for verification.");
  const { data: record, error: lookupError } = await supabase
    .from("nyx_project_assets")
    .select("id, project_id, user_id, storage_bucket, storage_path, studio_id, asset_type, metadata, mime_type, size_bytes, file_name")
    .eq("id", asset.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (lookupError || !record) throw new Error("NYX could not reopen the saved image record.");
  await assertProjectOwner(record.project_id, user.id);
  const mime = String(record.mime_type || "").toLowerCase().split(";")[0];
  if (record.asset_type !== "image" || !["image/png", "image/jpeg", "image/webp"].includes(mime) || Number(record.size_bytes || 0) <= 0) {
    throw new Error("The saved file is not a supported, non-empty project image.");
  }
  const metadataBefore = record.metadata && typeof record.metadata === "object" ? record.metadata : {};
  if (requireIdentity && (
    record.studio_id !== "characters" ||
    metadataBefore.identityReference !== true ||
    !String(metadataBefore.characterName || "").trim() ||
    !metadataBefore.characterBible || typeof metadataBefore.characterBible !== "object" ||
    !Object.keys(metadataBefore.characterBible).length
  )) {
    throw new Error("The saved image is missing its Character Studio identity metadata or canon manifest.");
  }
  const { data: signed, error: signedError } = await supabase.storage
    .from(record.storage_bucket || BUCKET)
    .createSignedUrl(record.storage_path, 60 * 5);
  if (signedError || !signed?.signedUrl) throw new Error("NYX could not create a secure URL to verify the stored image.");
  try {
    const dimensions = await verifyPlayableImageUrl(signed.signedUrl);
    const checks = [
      ...(Array.isArray(metadataBefore.qualityChecks) ? metadataBefore.qualityChecks : []),
      { id: "image_decodable", passed: true, evidence: dimensions },
      ...(requireIdentity ? [
        { id: "identity_metadata_present", passed: true, evidence: { characterName: metadataBefore.characterName } },
        { id: "canon_manifest_saved", passed: true, evidence: { canonKeys: Object.keys(metadataBefore.characterBible).length } }
      ] : [])
    ];
    const metadata = {
      ...metadataBefore,
      qualityStatus: "verified",
      handoffReady: true,
      outputStatus: "verified",
      imageDecoded: true,
      imageVerification: "stored-project-file-browser-decoded",
      imageVerifiedAt: new Date().toISOString(),
      imageWidth: dimensions.width,
      imageHeight: dimensions.height,
      qualityChecks: checks,
      qualityEvidence: {
        ...(metadataBefore.qualityEvidence && typeof metadataBefore.qualityEvidence === "object" ? metadataBefore.qualityEvidence : {}),
        imageDecoded: true,
        identityMetadataPresent: !requireIdentity || Boolean(metadataBefore.characterName),
        canonManifestSaved: !requireIdentity || Boolean(Object.keys(metadataBefore.characterBible || {}).length),
        ...dimensions
      },
      artifactValidation: {
        valid: true, errors: [], studioId: record.studio_id,
        deliverableType: metadataBefore.deliverableType || "image", handoffReady: true,
        mimeType: mime, sizeBytes: Number(record.size_bytes)
      }
    };
    const { data: updated, error: updateError } = await supabase
      .from("nyx_project_assets")
      .update({ metadata })
      .eq("id", record.id)
      .eq("user_id", user.id)
      .select("*")
      .single();
    if (updateError || !updated) throw new Error("The image decoded, but NYX could not save its verification record.");
    return { ...updated, signedUrl: signed.signedUrl, imageWidth: dimensions.width, imageHeight: dimensions.height };
  } catch (verificationError) {
    const reason = String(verificationError?.message || "Image verification failed.").slice(0, 500);
    const failedMetadata = {
      ...metadataBefore,
      qualityStatus: "failed",
      handoffReady: false,
      outputStatus: "needs_review",
      imageDecoded: false,
      imageVerificationError: reason
    };
    await supabase.from("nyx_project_assets").update({ metadata: failedMetadata })
      .eq("id", record.id).eq("user_id", user.id);
    throw new Error("The image was saved but failed stored-file verification: " + reason);
  }
}

function verifyPlayableAudioUrl(url) {
  return new Promise((resolve, reject) => {
    const audio = new Audio();
    let durationSeconds = 0;
    let metadataReady = false;
    let canPlay = false;
    let settled = false;
    const timeout = setTimeout(() => finish(new Error("The stored audio file did not become playable in the browser before the verification timeout.")), 20000);
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      if (error) reject(error); else resolve(value);
    };
    const complete = () => {
      if (metadataReady && canPlay && Number.isFinite(durationSeconds) && durationSeconds > 0 && audio.readyState >= 3) {
        finish(null, durationSeconds);
      }
    };
    audio.preload = "auto";
    audio.onloadedmetadata = () => {
      durationSeconds = Number(audio.duration);
      metadataReady = Number.isFinite(durationSeconds) && durationSeconds > 0;
      if (!metadataReady) {
        finish(new Error("The stored audio file has no readable audio duration."));
        return;
      }
      complete();
    };
    audio.oncanplay = () => {
      canPlay = true;
      complete();
    };
    audio.onerror = () => finish(new Error("The stored audio file could not be decoded for browser playback."));
    audio.src = url;
    audio.load();
  });
}

/** Verify an imported Music audio file by reopening its private stored object and decoding it in-browser. */
export async function verifyImportedMusicAudioAsset(asset) {
  const user = await getOwner();
  if (!asset?.id) throw new Error("A saved imported music asset is required for playback verification.");
  const { data: record, error: lookupError } = await supabase
    .from("nyx_project_assets")
    .select("id, project_id, user_id, storage_bucket, storage_path, studio_id, asset_type, metadata, mime_type, size_bytes, file_name")
    .eq("id", asset.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (lookupError || !record) throw new Error("NYX could not reopen the imported song from Project Files.");
  await assertProjectOwner(record.project_id, user.id);
  if (record.asset_type !== "audio" || record.studio_id !== "music" ||
      !String(record.mime_type || "").toLowerCase().startsWith("audio/") ||
      Number(record.size_bytes || 0) <= 0) {
    throw new Error("The imported Music asset is not a non-empty audio file.");
  }
  const { data: signed, error: signedError } = await supabase.storage
    .from(record.storage_bucket || BUCKET)
    .createSignedUrl(record.storage_path, 60 * 5);
  if (signedError || !signed?.signedUrl) {
    throw new Error("NYX could not create a secure URL to verify the imported song: " + (signedError?.message || "URL unavailable"));
  }
  const durationSeconds = await verifyPlayableAudioUrl(signed.signedUrl);
  const metadata = {
    ...(record.metadata || {}),
    playbackVerified: true,
    playbackVerification: "stored-imported-audio-object-browser-decoded",
    playbackVerifiedAt: new Date().toISOString(),
    playbackDurationSeconds: durationSeconds
  };
  const { data: updated, error: updateError } = await supabase
    .from("nyx_project_assets")
    .update({ metadata })
    .eq("id", record.id)
    .eq("user_id", user.id)
    .select("*")
    .single();
  if (updateError || !updated) throw new Error("The imported song plays, but NYX could not save its verification record.");
  return { ...updated, signedUrl: signed.signedUrl, durationSeconds };
}

/** Verify a saved vocal or other Music audio take by reopening and decoding its private stored object. */
export async function verifySavedAudioAsset(asset) {
  if (!asset?.id) throw new Error("A saved Music audio asset is required for verification.");
  return verifyImportedMusicAudioAsset(asset);
}

/** Reopen a saved Music lyrics document and persist exact-content verification. */
export async function verifySavedDocumentAsset(asset, expectedContent) {
  const user = await getOwner();
  if (!asset?.id) throw new Error("A saved Music lyrics document is required for verification.");
  const { data: record, error: lookupError } = await supabase
    .from("nyx_project_assets")
    .select("id, project_id, user_id, storage_bucket, storage_path, studio_id, asset_type, metadata, mime_type, size_bytes, file_name")
    .eq("id", asset.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (lookupError || !record) throw new Error("NYX could not reopen the lyrics document from Project Files.");
  await assertProjectOwner(record.project_id, user.id);
  if (record.asset_type !== "document" || record.studio_id !== "music" ||
      !String(record.mime_type || "").toLowerCase().startsWith("text/") ||
      Number(record.size_bytes || 0) <= 0) {
    throw new Error("The saved Music lyrics asset is not a non-empty text document.");
  }
  const { data: signed, error: signedError } = await supabase.storage
    .from(record.storage_bucket || BUCKET)
    .createSignedUrl(record.storage_path, 60 * 5);
  if (signedError || !signed?.signedUrl) throw new Error("NYX could not create a secure URL to verify the lyrics document.");
  const response = await fetch(signed.signedUrl);
  if (!response.ok) throw new Error("NYX could not reopen the saved lyrics document (HTTP " + response.status + ").");
  const reopenedContent = await response.text();
  if (!reopenedContent.trim() || (typeof expectedContent === "string" && reopenedContent !== expectedContent)) {
    throw new Error("The saved lyrics document did not match the exact content NYX submitted.");
  }
  const metadata = {
    ...(record.metadata || {}),
    contentVerified: true,
    contentVerification: "stored-lyrics-document-reopened-and-exact-content-matched",
    contentVerifiedAt: new Date().toISOString()
  };
  const { data: updated, error: updateError } = await supabase
    .from("nyx_project_assets")
    .update({ metadata })
    .eq("id", record.id)
    .eq("user_id", user.id)
    .select("*")
    .single();
  if (updateError || !updated) throw new Error("The lyrics document was readable, but NYX could not save its verification record.");
  return { ...updated, signedUrl: signed.signedUrl };
}

/** Verify the actual stored WAV object, not only the in-memory Blob or database row. */
export async function verifyProjectAudioAsset(asset) {
  const user = await getOwner();
  if (!asset?.id) throw new Error("A saved project audio asset is required for playback verification.");
  const { data: record, error: lookupError } = await supabase
    .from("nyx_project_assets")
    .select("id, project_id, user_id, storage_bucket, storage_path, studio_id, asset_type, metadata, mime_type, size_bytes, file_name")
    .eq("id", asset.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (lookupError || !record) throw new Error("NYX could not reopen the saved audio file from Project Files.");
  await assertProjectOwner(record.project_id, user.id);
  if (record.asset_type !== "audio" || record.studio_id !== "music" ||
      String(record.mime_type || "").toLowerCase() !== "audio/wav" ||
      Number(record.size_bytes || 0) <= 44) {
    throw new Error("The saved Music export is not a non-empty WAV audio file.");
  }
  const { data: signed, error: signedError } = await supabase.storage
    .from(record.storage_bucket || BUCKET)
    .createSignedUrl(record.storage_path, 60 * 5);
  if (signedError || !signed?.signedUrl) {
    throw new Error("NYX could not create a secure URL to verify the saved WAV: " + (signedError?.message || "URL unavailable"));
  }
  const response = await fetch(signed.signedUrl, { headers: { Range: "bytes=0-43" } });
  if (!response.ok) throw new Error("NYX could not read the saved WAV file for verification (HTTP " + response.status + ").");
  let header;
  if (response.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let length = 0;
    try {
      while (length < 44) {
        const part = await reader.read();
        if (part.done) break;
        chunks.push(part.value);
        length += part.value.byteLength;
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    header = new Uint8Array(Math.min(length, 44));
    let offset = 0;
    for (const chunk of chunks) {
      const take = Math.min(chunk.byteLength, header.length - offset);
      if (take <= 0) break;
      header.set(chunk.subarray(0, take), offset);
      offset += take;
    }
  } else {
    header = new Uint8Array(await response.arrayBuffer()).subarray(0, 44);
  }
  const ascii = bytes => String.fromCharCode(...bytes);
  if (header.length < 44 || ascii(header.subarray(0, 4)) !== "RIFF" || ascii(header.subarray(8, 12)) !== "WAVE") {
    throw new Error("The saved file does not contain a complete RIFF/WAVE header.");
  }
  const wav = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const channels = wav.getUint16(22, true);
  const sampleRate = wav.getUint32(24, true);
  const bitsPerSample = wav.getUint16(34, true);
  if (wav.getUint16(20, true) !== 1 || channels !== 2 || sampleRate < 22050 || bitsPerSample !== 16) {
    throw new Error("The saved Music export is not a valid 16-bit stereo PCM WAV at a supported sample rate.");
  }
  const durationSeconds = await verifyPlayableAudioUrl(signed.signedUrl);
  const metadata = {
    ...(record.metadata || {}),
    playbackVerified: true,
    playbackVerification: "stored-wav-object-header-checked-and-browser-audio-decoded",
    playbackVerifiedAt: new Date().toISOString(),
    playbackVerifiedBytes: 44,
    channels,
    sampleRate,
    bitsPerSample,
    playbackDurationSeconds: durationSeconds
  };
  const { data: updated, error: updateError } = await supabase
    .from("nyx_project_assets")
    .update({ metadata })
    .eq("id", record.id)
    .eq("user_id", user.id)
    .select("*")
    .single();
  if (updateError || !updated) throw new Error("The WAV is readable, but NYX could not save its verification record.");
  return { ...updated, signedUrl: signed.signedUrl };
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



/** Update metadata on an existing private project asset after verifying ownership. */
export async function updateProjectAssetMetadata({ assetId, metadata = {} } = {}) {
  if (!assetId || !metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    throw new Error("A saved asset and valid metadata update are required.");
  }
  const user = await getOwner();
  const { data: existing, error: lookupError } = await supabase
    .from("nyx_project_assets")
    .select("id, project_id, metadata")
    .eq("id", assetId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (lookupError || !existing) {
    throw new Error("NYX could not verify access to this saved game.");
  }
  await assertProjectOwner(existing.project_id, user.id);
  const nextMetadata = { ...(existing.metadata || {}), ...metadata };
  const { data, error } = await supabase
    .from("nyx_project_assets")
    .update({ metadata: nextMetadata })
    .eq("id", assetId)
    .eq("project_id", existing.project_id)
    .eq("user_id", user.id)
    .select("*")
    .single();
  if (error || !data) {
    throw new Error(error?.message || "NYX could not save the game release status.");
  }
  return data;
}
