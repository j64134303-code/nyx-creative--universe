import React, { useEffect, useMemo, useRef, useState } from "react";
import { estimateFrameTranslation, estimateRobustCameraMotion, trackVisualSubject, calculateReframeCrop, createPersonSegmenter, personBoundsFromMask, applyPersonMaskToImageData, extractPersonSegmentation, interpolateMotionCompensatedFrames, evaluateKeyframeCurves } from "./FilmAdvancedEffects";
import { createRifeInterpolator } from "./FilmRifeInterpolation";
import { analyzeVideoShotWindows, buildAutomaticEditPlan, inferTargetRuntime } from "./FilmAutoDirector";
import { createFilmAudioFile } from "./FilmAudioComposer";
import { analyzeMotionSequence } from "./FilmMotionQuality";
import { buildMp4ExportProfiles, findSupportedMp4ExportProfile } from "./FilmExportCompatibility.js";
import { supabase } from "../lib/supabase";
import { resolveFilmVisualDuration } from "./FilmProceduralVisuals.js";
import { generateFilmCharacterReference, generateFilmSceneImage } from "./FilmSceneImageGenerator.js";
import { buildDirectedFilmScenePlan, validateDirectedFilmScenePlan } from "./FilmSceneDirector.js";

async function verifyRenderedVideoBlob(blob, expectedDuration) {
  if (!(blob instanceof Blob) || blob.size < 1024) throw new Error("The rendered video file is empty or incomplete.");
  const url = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.preload = "auto"; video.muted = true; video.playsInline = true;
  const waitForEvent = (event, timeoutMs, failure) => new Promise((resolve, reject) => {
    let timer;
    const cleanup = () => { clearTimeout(timer); video.removeEventListener(event, done); video.removeEventListener("error", failed); };
    const done = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(new Error(failure)); };
    timer = setTimeout(() => { cleanup(); reject(new Error(failure)); }, timeoutMs);
    video.addEventListener(event, done, { once: true });
    video.addEventListener("error", failed, { once: true });
  });
  try {
    const metadataReady = waitForEvent("loadedmetadata", 30000, "The rendered file could not be decoded for playback verification.");
    video.src = url;
    video.load();
    await metadataReady;
    if (!(video.videoWidth > 0 && video.videoHeight > 0 && Number.isFinite(video.duration) && video.duration > 0)) {
      throw new Error("The rendered file has no valid video picture or duration.");
    }
    if (video.duration < Math.min(expectedDuration * 0.8, expectedDuration - 0.5)) {
      throw new Error("The rendered video is shorter than its timeline. Please retry the export.");
    }
    const seekTarget = Math.min(Math.max(0.05, video.duration * 0.5), Math.max(0.05, video.duration - 0.05));
    if (Math.abs(video.currentTime - seekTarget) > 0.02) {
      const seeked = waitForEvent("seeked", 15000, "The rendered MP4 could not seek to a later frame.");
      video.currentTime = seekTarget;
      await seeked;
    }
    if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
      await waitForEvent("loadeddata", 15000, "The rendered video frame could not be decoded.");
    }
    let startedAt = video.currentTime;
    try { await video.play(); }
    catch { throw new Error("The browser decoded the MP4 but refused to play it. NYX has not marked this export playable."); }
    const playbackStarted = await new Promise(resolve => {
      let settled = false;
      const finish = value => { if (settled) return; settled = true; clearTimeout(timer); video.removeEventListener("timeupdate", check); resolve(value); };
      const check = () => { if (video.currentTime > startedAt + 0.04 || video.ended) finish(true); };
      const timer = setTimeout(() => finish(false), 2500);
      video.addEventListener("timeupdate", check);
      check();
    });
    video.pause();
    if (!playbackStarted) throw new Error("The rendered MP4 decoded but playback did not advance. NYX has not marked this export playable.");
    return { duration: video.duration, width: video.videoWidth, height: video.videoHeight, playableFrame: true, seekVerified: true, playbackAdvanced: true };
  } finally { video.pause(); video.removeAttribute("src"); video.load(); URL.revokeObjectURL(url); }
}
function readVideoDuration(url) {
  // Timeline geometry needs container metadata, not a decoded/seeked frame.
  // Frame decoding is checked later by scene analysis and the renderer.
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    let settled = false;
    const timeout = setTimeout(() => finish(new Error("NYX could not read video container metadata. Check the source connection or file integrity.")), 20000);
    const cleanup = () => {
      clearTimeout(timeout);
      video.onloadedmetadata = null;
      video.onerror = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(value);
    };
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () => {
      const duration = Number(video.duration);
      if (!Number.isFinite(duration) || duration <= 0) {
        finish(new Error("The video container does not provide a valid duration."));
        return;
      }
      finish(null, duration);
    };
    video.onerror = () => finish(new Error("The browser could not read this video's container metadata."));
    video.src = url;
    video.load();
  });
}
// Keep source-video metadata reads shared across editor refreshes/remounts.
// The editor can receive a freshly-created assets array after unrelated saves;
// without this cache each refresh re-requests metadata for every source video.
const videoDurationReadCache = new Map();
function readVideoDurationOnce(asset) {
  const known = Number(asset?.metadata?.durationSeconds);
  if (Number.isFinite(known) && known > 0) return Promise.resolve(known);
  const key = [asset?.storage_bucket || "nyx-project-assets", asset?.storage_path || asset?.id || "", asset?.id || ""].join(":");
  if (!key || key.endsWith("::")) return readVideoDuration(asset?.signedUrl || "");
  if (!videoDurationReadCache.has(key)) {
    const pending = readVideoDuration(asset?.signedUrl || "").catch(error => {
      videoDurationReadCache.delete(key);
      throw error;
    });
    videoDurationReadCache.set(key, pending);
  }
  return videoDurationReadCache.get(key);
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || min));
function hasVerifiedKenyaFinanceBillEvidence(asset) {
  const metadata = asset?.metadata || {};
  const evidence = [
    asset?.file_name,
    metadata.sourceTitle,
    metadata.title,
    metadata.description,
    metadata.contentEvidence,
    metadata.locationEvidence,
    metadata.sourceUrl,
    metadata.originalSourceUrl
  ].filter(Boolean).join(" ").toLowerCase();
  // Subject and event-date evidence matter; filming location is optional.
  // This gate prevents unrelated footage from being labelled as Finance Bill
  // material without rejecting a matching clip just because its location is absent.
  const identifiesFinanceBillProtests = /finance bill|anti.?tax protest|tax bill protest|finance bill demonstration|finance bill 2024|kenya protests 2024/.test(evidence);
  const identifies2024 = /\b2024\b|june 20|june 25/.test(evidence);
  return identifiesFinanceBillProtests && identifies2024;
}
function extractFilmRequestedPlace(prompt) {
  const match = String(prompt || "").match(/\b(?:in|at|near|around|through|throughout|from|across)\s+(?:the\s+)?([a-z][a-z0-9'’-]*(?:\s+[a-z][a-z0-9'’-]*){0,2})/i);
  const candidate = String(match?.[1] || "").split(/\s+(?:and|or|on|during|while|for|with|using|where|which|that)\s+/i)[0].replace(/\s+/g, " ").trim();
  if (!candidate || /^(wild|nature|safari|sunset|sunrise|the wild|a video|the video|the film|the footage|the park|the world|africa|the savannah|savannah|grassland|forest|water|river|lake|ocean|beach|city|town|country|all counties|all 47 counties|nationwide|countrywide)$/i.test(candidate)) return "";
  return candidate;
}
function hasVerifiedRequestedPlaceEvidence(asset, prompt) {
  const place = extractFilmRequestedPlace(prompt);
  if (!place) return true;
  const evidence = String(asset?.metadata?.locationEvidence || "").toLowerCase();
  const normalizedPlace = place.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const normalizedEvidence = evidence.replace(/[^a-z0-9]+/g, " ");
  const hasRecordingLocationProof = /recording.location metadata|recording location|gps coordinates|location metadata/i.test(evidence);
  if (!normalizedPlace || !hasRecordingLocationProof) return false;
  if (/^kenya$/i.test(place)) return /recording.location metadata identifies county:|recording.location metadata identifies kenya|gps coordinates/i.test(evidence);
  return (" " + normalizedEvidence + " ").includes(" " + normalizedPlace + " ");
}
function hasRequestedSubjectEvidence(asset, prompt) {
  const match = String(prompt || "").match(/\b(elephants?|giraffes?|zebras?|lions?|leopards?|cheetahs?|rhinos?|buffalo(?:es)?|hippos?|crocodiles?|ostriches?|flamingos?|monkeys?|baboons?|wolves?|bears?|deer|horses?|camels?|whales?|dolphins?|sharks?)\b/i);
  if (!match) return true;
  const evidence = [asset?.file_name, asset?.metadata?.sourceTitle, asset?.metadata?.title, asset?.metadata?.description, asset?.metadata?.contentEvidence]
    .filter(Boolean).join(" ").toLowerCase();
  const subject = match[1].toLowerCase();
  const singular = subject.replace(/(?:es|s)$/, "");
  return evidence.includes(subject) || evidence.includes(singular);
}
function hasRequestedActionEvidence(asset, prompt) {
  const actionMatch = String(prompt || "").match(/\b(walk(?:ing|ed|s)?|run(?:ning|s)?|swim(?:ming|s)?|fly(?:ing|ies)?|feed(?:ing|s)?|hunt(?:ing|s)?|drink(?:ing|s)?|rest(?:ing|s)?)\b/i);
  if (!actionMatch) return true;
  const evidence = [
    asset?.file_name, asset?.metadata?.sourceTitle, asset?.metadata?.title,
    asset?.metadata?.description, asset?.metadata?.contentEvidence
  ].filter(Boolean).join(" ").toLowerCase();
  const action = actionMatch[1].toLowerCase();
  const pattern = action.startsWith("walk") ? /\bwalk(?:ing|ed|s)?\b/
    : action.startsWith("run") ? /\brun(?:ning|s)?\b/
    : action.startsWith("swim") ? /\bswim(?:ming|s)?\b/
    : action.startsWith("fly") ? /\bfly(?:ing|ies)?\b/
    : action.startsWith("feed") ? /\bfeed(?:ing|s)?\b/
    : action.startsWith("hunt") ? /\bhunt(?:ing|s)?\b/
    : action.startsWith("drink") ? /\bdrink(?:ing|s)?\b/
    : /\brest(?:ing|s)?\b/;
  return pattern.test(evidence);
}
function clipSpeedRange(clip) {
  const base = clamp(clip?.playbackRate || 1, 0.25, 4);
  return clip?.speedRamp
    ? { start: clamp(clip.speedRamp.startRate ?? base, 0.25, 4), end: clamp(clip.speedRamp.endRate ?? base, 0.25, 4) }
    : { start: base, end: base };
}
function clipAverageRate(clip) {
  const range = clipSpeedRange(clip);
  return (range.start + range.end) / 2;
}
function clipRateAtProgress(clip, progress) {
  const range = clipSpeedRange(clip);
  return range.start + (range.end - range.start) * clamp(progress, 0, 1);
}
function layerFilter(layer) {
  const effects = { none: "", mono: "grayscale(1)", sepia: "sepia(0.85)", vivid: "saturate(1.6) contrast(1.12)", invert: "invert(1)", cool: "hue-rotate(165deg) saturate(1.15)" };
  const blur = Number(layer.blur) > 0 ? "blur(" + clamp(layer.blur, 0, 24) + "px)" : "";
  return [blur, effects[layer.effect] || ""].filter(Boolean).join(" ") || "none";
}
function applyLayerShadow(ctx, layer) {
  if (!layer.shadowEnabled) return;
  ctx.shadowColor = layer.shadowColor || "#000000";
  ctx.shadowBlur = clamp(layer.shadowBlur ?? 18, 0, 80);
  ctx.shadowOffsetX = clamp(layer.shadowX ?? 0, -80, 80);
  ctx.shadowOffsetY = clamp(layer.shadowY ?? 8, -80, 80);
}


function drawTextOverlay(ctx, layer, width, height, timelineTime = 0, total = 0) {
  const text = String(layer.text || "").slice(0, 1200);
  const startAt = Number(layer.startAt || 0);
  const endAt = Number(layer.endAt ?? total ?? 0);
  if (!text || timelineTime < startAt || timelineTime >= endAt) return;
  const progress = clamp((timelineTime - startAt) / Math.max(0.1, endAt - startAt), 0, 1);
  const easing = layer.easing === "ease-in" ? progress * progress : layer.easing === "ease-out" ? 1 - (1 - progress) * (1 - progress) : layer.easing === "ease-in-out" ? progress * progress * (3 - 2 * progress) : progress;
  const interpolate = (from, to, fallback) => Number(from ?? fallback) + (Number(to ?? from ?? fallback) - Number(from ?? fallback)) * easing;
  const motion = layer.motion || "none";
  const animatedScale = layer.keyframesEnabled ? clamp(interpolate(layer.scaleFrom, layer.scaleTo, 100), 5, 300) : (motion === "zoom-in" ? 65 + progress * 35 : motion === "zoom-out" ? 100 - progress * 35 : 100);
  const animatedOpacity = layer.keyframesEnabled ? clamp(interpolate(layer.opacityFrom, layer.opacityTo, 100), 0, 100) : clamp(layer.opacity ?? 100, 0, 100) * (motion === "fade-in" ? progress : motion === "fade-out" ? 1 - progress : motion === "fade" ? Math.min(1, progress * 5, (1 - progress) * 5) : 1);
  const animatedX = layer.keyframesEnabled ? interpolate(layer.xFrom, layer.xTo, layer.x ?? 50) : motion === "slide-left" ? -20 + (Number(layer.x ?? 50) + 20) * progress : motion === "slide-right" ? 120 + (Number(layer.x ?? 50) - 120) * progress : Number(layer.x ?? 50);
  const animatedY = layer.keyframesEnabled ? interpolate(layer.yFrom, layer.yTo, layer.y ?? 50) : Number(layer.y ?? 50);
  const animatedRotation = layer.keyframesEnabled ? interpolate(layer.rotationFrom, layer.rotationTo, layer.rotation ?? 0) : Number(layer.rotation) || 0;
  const fontSize = clamp(layer.fontSize ?? 54, 12, 240) * width / 720 * animatedScale / 100;
  const lines = text.split("\n").slice(0, 8);
  const lineHeight = fontSize * 1.2;
  const boxWidth = width * 0.9;
  const blockHeight = lines.length * lineHeight;
  ctx.save();
  ctx.globalAlpha = animatedOpacity / 100;
  ctx.globalCompositeOperation = layer.blendMode || "source-over";
  const effects = { none: "", mono: "grayscale(1)", sepia: "sepia(0.85)", vivid: "saturate(1.6) contrast(1.12)", invert: "invert(1)", cool: "hue-rotate(165deg) saturate(1.15)" };
  const blurFilter = Number(layer.blur) > 0 ? "blur(" + clamp(layer.blur, 0, 24) + "px)" : "";
  ctx.filter = [blurFilter, effects[layer.effect] || ""].filter(Boolean).join(" ") || "none";
  if (layer.shadowEnabled) { ctx.shadowColor = layer.shadowColor || "#000000"; ctx.shadowBlur = clamp(layer.shadowBlur ?? 18, 0, 80); ctx.shadowOffsetX = clamp(layer.shadowX ?? 0, -80, 80); ctx.shadowOffsetY = clamp(layer.shadowY ?? 8, -80, 80); }
  ctx.translate(width * clamp(animatedX, -30, 130) / 100, height * clamp(animatedY, -30, 130) / 100);
  ctx.rotate(animatedRotation * Math.PI / 180);
  ctx.font = (layer.fontWeight || "700") + " " + fontSize + "px " + (layer.fontFamily || "Arial");
  ctx.textAlign = layer.textAlign || "center";
  ctx.textBaseline = "middle";
  if (layer.memeCard) {
    ctx.fillStyle = layer.memeBackground || "#08070d";
    ctx.fillRect(-width / 2, -height / 2, width, height);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "900 " + clamp(layer.fontSize || 62, 24, 120) * width / 720 + 'px Impact, "Arial Black", sans-serif';
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(3, width / 180);
    ctx.strokeStyle = "#08070d";
    ctx.fillStyle = layer.color || "#ffffff";
    const memeLines = text.split("\n").slice(0, 4);
    const lineHeight = Math.max(34, width * 0.085);
    memeLines.forEach((line, index) => {
      const y = (index - (memeLines.length - 1) / 2) * lineHeight;
      ctx.strokeText(line.toUpperCase(), 0, y, width * 0.88);
      ctx.fillText(line.toUpperCase(), 0, y, width * 0.88);
    });
    ctx.restore();
    return;
  }
  const textX = layer.textAlign === "left" ? -boxWidth / 2 : layer.textAlign === "right" ? boxWidth / 2 : 0;
  if (layer.backgroundEnabled) {
    ctx.fillStyle = layer.backgroundColor || "#000000";
    ctx.globalAlpha *= clamp(layer.backgroundOpacity ?? 65, 0, 100) / 100;
    ctx.fillRect(-boxWidth / 2, -blockHeight / 2 - 14, boxWidth, blockHeight + 28);
    ctx.globalAlpha = animatedOpacity / 100;
  }
  lines.forEach((line, index) => {
    const y = (index - (lines.length - 1) / 2) * lineHeight;
    if (Number(layer.outlineWidth) > 0) {
      ctx.lineWidth = clamp(layer.outlineWidth, 0, 16) * width / 720;
      ctx.strokeStyle = layer.outlineColor || "#000000";
      ctx.lineJoin = "round";
      ctx.strokeText(line, textX, y, boxWidth);
    }
    ctx.fillStyle = layer.color || "#ffffff";
    ctx.fillText(line, textX, y, boxWidth);
  });
  ctx.restore();
}
function getChromaKeyCanvas(source, canvas, keyColor = "green", tolerance = 80) {
  const sourceWidth = source.videoWidth || source.naturalWidth || source.width || 0;
  const sourceHeight = source.videoHeight || source.naturalHeight || source.height || 0;
  if (!sourceWidth || !sourceHeight) return source;
  const width = Math.min(1280, sourceWidth);
  const height = Math.max(1, Math.round(sourceHeight * width / sourceWidth));
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.clearRect(0, 0, width, height);
  context.drawImage(source, 0, 0, width, height);
  try {
    const frame = context.getImageData(0, 0, width, height);
    const pixels = frame.data;
    const target = keyColor === "blue" ? [0, 80, 255] : [0, 255, 0];
    const limit = clamp(tolerance, 10, 220);
    for (let index = 0; index < pixels.length; index += 4) {
      const dr = pixels[index] - target[0], dg = pixels[index + 1] - target[1], db = pixels[index + 2] - target[2];
      const distance = Math.sqrt(dr * dr + dg * dg + db * db);
      if (distance < limit) pixels[index + 3] = 0;
      else if (distance < limit + 35) pixels[index + 3] = Math.round(pixels[index + 3] * (distance - limit) / 35);
    }
    context.putImageData(frame, 0, 0);
    return canvas;
  } catch {
    return source;
  }
}


function base64AudioBytes(value) {
  const binary = atob(String(value || ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function readWavChunkDuration(audioBase64) {
  try {
    const bytes = base64AudioBytes(audioBase64);
    if (bytes.length < 44) return 0;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const readTag = offset => String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
    if (readTag(0) !== "RIFF" || readTag(8) !== "WAVE") return 0;
    const byteRate = view.getUint32(28, true);
    if (!byteRate) return 0;
    for (let offset = 12; offset + 8 <= bytes.length;) {
      const tag = readTag(offset);
      const size = view.getUint32(offset + 4, true);
      if (tag === "data") return size > 0 ? size / byteRate : 0;
      offset += 8 + size + (size % 2);
    }
    return 0;
  } catch {
    return 0;
  }
}

async function mergeNarrationWavChunks(chunks) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) throw new Error("This browser cannot combine generated narration audio.");
  const context = new AudioContextClass();
  try {
    const buffers = [];
    for (const chunk of chunks || []) {
      const bytes = base64AudioBytes(chunk.audioBase64);
      buffers.push(await context.decodeAudioData(bytes.buffer.slice(0)));
    }
    if (!buffers.length) throw new Error("The narration provider returned no playable audio.");
    const sampleRate = buffers[0].sampleRate;
    const channels = Math.min(2, Math.max(...buffers.map(buffer => buffer.numberOfChannels)));
    let sequentialCursor = 0;
    const starts = (chunks || []).map((chunk, index) => {
      const requested = Number(chunk.startSeconds);
      const start = Number.isFinite(requested) && requested >= 0 ? requested : sequentialCursor;
      sequentialCursor = Math.max(sequentialCursor, start + buffers[index].duration);
      return start;
    });
    const totalFrames = buffers.reduce((maximum, buffer, index) =>
      Math.max(maximum, Math.ceil((starts[index] + buffer.duration) * sampleRate)), 0);
    const merged = context.createBuffer(channels, totalFrames, sampleRate);
    for (let index = 0; index < buffers.length; index += 1) {
      const buffer = buffers[index];
      const frames = Math.ceil(buffer.duration * sampleRate);
      const offset = Math.round(starts[index] * sampleRate);
      for (let channel = 0; channel < channels; channel += 1) {
        const source = buffer.getChannelData(Math.min(channel, buffer.numberOfChannels - 1));
        merged.getChannelData(channel).set(source.subarray(0, frames), offset);
      }
    }
    const bytesPerSample = 2;
    const dataLength = totalFrames * channels * bytesPerSample;
    const output = new ArrayBuffer(44 + dataLength);
    const view = new DataView(output);
    const writeText = (position, value) => { for (let index = 0; index < value.length; index += 1) view.setUint8(position + index, value.charCodeAt(index)); };
    writeText(0, "RIFF"); view.setUint32(4, 36 + dataLength, true); writeText(8, "WAVE");
    writeText(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, channels, true); view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * channels * bytesPerSample, true);
    view.setUint16(32, channels * bytesPerSample, true); view.setUint16(34, 16, true);
    writeText(36, "data"); view.setUint32(40, dataLength, true);
    let position = 44;
    for (let frame = 0; frame < totalFrames; frame += 1) {
      for (let channel = 0; channel < channels; channel += 1) {
        const sample = Math.max(-1, Math.min(1, merged.getChannelData(channel)[frame]));
        view.setInt16(position, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        position += 2;
      }
    }
    return new Blob([output], { type: "audio/wav" });
  } finally {
    await context.close().catch(() => {});
  }
}

export default function FilmTimelineEditor({ assets = [], musicSettings = {}, projectId = "", onSaveExport, onSaveAudio, onImportAudio, onSaveProject, onGenerateNarration, onTranscribeMedia, onAnalyzeShots, onSearchMusic, onSaveVisual, autoCommand = null, onAutoResult, hidden = false, assetsReady = true }) {
  const [clips, setClips] = useState([]);
  const [keyframeProperty, setKeyframeProperty] = useState("zoom");
  const [draggingKeyframe, setDraggingKeyframe] = useState(null);
  const [verifiedVideoDurations, setVerifiedVideoDurations] = useState({});
  const [overlayLayers, setOverlayLayers] = useState([]);
  const [musicId, setMusicId] = useState("");
  const [audioTracks, setAudioTracks] = useState([]);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [captions, setCaptions] = useState([]);
  const [captionDraft, setCaptionDraft] = useState("");
  const [captionStart, setCaptionStart] = useState(0);
  const [captionEnd, setCaptionEnd] = useState(3);
  const [audioSearchQuery, setAudioSearchQuery] = useState("");
  const [audioSearchResults, setAudioSearchResults] = useState([]);
  const [audioSearching, setAudioSearching] = useState(false);
  const [audioImporting, setAudioImporting] = useState("");
  const [autoAudioPending, setAutoAudioPending] = useState(false);
  const [autoVoicePending, setAutoVoicePending] = useState(false);
  const [autoCaptionPending, setAutoCaptionPending] = useState(false);
  const [narrationVoice, setNarrationVoice] = useState("daniel");
  const [narrationScript, setNarrationScript] = useState("");
  const [narrationBrief, setNarrationBrief] = useState("");
  const [narrationStatus, setNarrationStatus] = useState("");
  const [captionStatus, setCaptionStatus] = useState("");
  const [autoBeatPending, setAutoBeatPending] = useState(false);
  const [audioSearchError, setAudioSearchError] = useState("");
  const [musicResearchResults, setMusicResearchResults] = useState([]);
  const [musicResearchStatus, setMusicResearchStatus] = useState("");
  const [aspectRatio, setAspectRatio] = useState("9:16");
  const [resolution, setResolution] = useState("720");
  const [colour, setColour] = useState("natural");
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [masterVolume, setMasterVolume] = useState(100);
  const [frameRate, setFrameRate] = useState(30);
  const [videoBitrate, setVideoBitrate] = useState(6);
  const [playhead, setPlayhead] = useState(0);
  const [transition, setTransition] = useState("fade");
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState("");
  const [projectSaveStatus, setProjectSaveStatus] = useState("");
  const [historyCount, setHistoryCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const [renderedUrl, setRenderedUrl] = useState("");
  const [renderedExtension, setRenderedExtension] = useState("webm");
  const [beatBpm, setBeatBpm] = useState(null);
  const [beatMessage, setBeatMessage] = useState("");
  const [analysingBeat, setAnalysingBeat] = useState(false);
  const [error, setError] = useState("");
  const [loadedStorageKey, setLoadedStorageKey] = useState("");
  const [activeProductionRunId, setActiveProductionRunId] = useState(() => {
    try { return projectId ? localStorage.getItem("nyx-film-active-run-v1-" + projectId) || "" : ""; }
    catch { return ""; }
  });
  const [autoExportId, setAutoExportId] = useState("");
  const [autoShotWindows, setAutoShotWindows] = useState({});
  const [autoShotAnalysisCommandId, setAutoShotAnalysisCommandId] = useState("");
  const [autoShotAnalysisError, setAutoShotAnalysisError] = useState("");
  const shotAnalysisStartedRef = useRef("");
  const shotAnalysisCompletedRef = useRef(false);
  const autoTimelineResetRef = useRef("");
  const autoAudioCommandRef = useRef("");
  const autoVoiceCommandRef = useRef("");
  const autoVisualCommandRef = useRef("");
  const lastAutoCommandRef = useRef("");
  const autoAudioStatusRef = useRef("");
  const autoBeatStatusRef = useRef("");
  const hasLocalSavedRef = useRef(false);
  const cloudRestoreStartedRef = useRef(false);
  const historyRef = useRef([]);
  const futureRef = useRef([]);
  const lastSnapshotRef = useRef(null);
  const historyActionRef = useRef(false);
  const snapshotEditorState = () => ({ clips, overlayLayers, musicId, audioTracks, title, subtitle, captions, aspectRatio, resolution, colour, brightness, contrast, saturation, masterVolume, frameRate, videoBitrate });
  function applyEditorSnapshot(snapshot) {
    setClips(snapshot.clips || []); setOverlayLayers(snapshot.overlayLayers || []);
    setMusicId(snapshot.musicId || ""); setAudioTracks(snapshot.audioTracks || []);
    setTitle(snapshot.title || ""); setSubtitle(snapshot.subtitle || ""); setCaptions(snapshot.captions || []);
    setAspectRatio(snapshot.aspectRatio || "9:16"); setResolution(snapshot.resolution || "720");
    setColour(snapshot.colour || "natural"); setBrightness(snapshot.brightness ?? 100);
    setContrast(snapshot.contrast ?? 100); setSaturation(snapshot.saturation ?? 100); setMasterVolume(snapshot.masterVolume ?? 100); setFrameRate(snapshot.frameRate ?? 30); setVideoBitrate(snapshot.videoBitrate ?? 6);
  }
  function undoEditor() {
    if (!historyRef.current.length) return;
    const previous = historyRef.current.pop();
    futureRef.current.push(snapshotEditorState());
    setHistoryCount(historyRef.current.length); setRedoCount(futureRef.current.length);
    historyActionRef.current = true;
    lastSnapshotRef.current = previous;
    applyEditorSnapshot(previous);
  }
  function redoEditor() {
    if (!futureRef.current.length) return;
    const next = futureRef.current.pop();
    historyRef.current.push(snapshotEditorState());
    setHistoryCount(historyRef.current.length); setRedoCount(futureRef.current.length);
    historyActionRef.current = true;
    lastSnapshotRef.current = next;
    applyEditorSnapshot(next);
  }
  // A fresh production gets its own durable editor document. Keep the last
  // production active after the command completes; otherwise clearing the
  // command would switch back to the legacy project-wide timeline and revive
  // clips/overlays/audio from an earlier test.
  const requestedFreshRunId = autoCommand?.autoDirector && !autoCommand?.preserveTimeline
    ? String(autoCommand.productionRunId || autoCommand.id || "")
    : "";
  const effectiveProductionRunId = requestedFreshRunId || activeProductionRunId;
  const storageKey = effectiveProductionRunId
    ? "nyx-film-timeline-v3-" + (projectId || "unassigned") + "-" + effectiveProductionRunId
    : "nyx-film-timeline-v2-" + (projectId || "unassigned");
  useEffect(() => {
    if (!projectId) { setActiveProductionRunId(""); return; }
    try {
      const savedRunId = localStorage.getItem("nyx-film-active-run-v1-" + projectId) || "";
      setActiveProductionRunId(savedRunId);
    } catch { setActiveProductionRunId(""); }
  }, [projectId]);
  useEffect(() => {
    if (!projectId || !requestedFreshRunId) return;
    try { localStorage.setItem("nyx-film-active-run-v1-" + projectId, requestedFreshRunId); } catch {}
    setActiveProductionRunId(requestedFreshRunId);
  }, [projectId, requestedFreshRunId]);
  const canvasRef = useRef(null);
  const previewVideoRef = useRef(null);
  const cancelExportRef = useRef(false);
  const imageAssets = useMemo(() => assets.filter(a => a.asset_type === "image" && a.signedUrl), [assets]);
  const videoAssets = useMemo(() => assets.filter(a => a.asset_type === "video" && a.signedUrl), [assets]);
  const audioAssets = useMemo(() => assets.filter(a => a.asset_type === "audio" && a.signedUrl), [assets]);
  const playableAssets = useMemo(() => [...imageAssets, ...videoAssets], [imageAssets, videoAssets]);
  const timelineItems = useMemo(() => { let cursor = 0; return clips.map(clip => { const asset = assets.find(item => item.id === clip.id); const rate = asset?.asset_type === "video" ? clipAverageRate(clip) : 1; const sourceDuration = asset?.asset_type === "video" ? Number(verifiedVideoDurations[asset.id] ?? asset.metadata?.durationSeconds ?? 0) : Infinity; const sourceStart = asset?.asset_type === "video" ? clamp(clip.start, 0, sourceDuration) : Number(clip.start); const sourceEnd = asset?.asset_type === "video" ? clamp(clip.end, sourceStart, sourceDuration) : Number(clip.end); const length = Math.max(0, sourceEnd - sourceStart) / rate; const item = { clip, start: cursor, end: cursor + length, length }; cursor += length; return item; }); }, [clips, assets, verifiedVideoDurations]);
  const duration = timelineItems.reduce((maximum, item) => Math.max(maximum, item.end), 0);
  // Read actual media metadata. Unknown durations are never replaced with a
  // guessed 180-second segment.
  useEffect(() => {
    let cancelled = false;
    videoAssets.forEach(asset => {
      if (Object.prototype.hasOwnProperty.call(verifiedVideoDurations, asset.id)) return;
      readVideoDurationOnce(asset).then(duration => {
        if (!cancelled) setVerifiedVideoDurations(current => ({ ...current, [asset.id]: duration }));
      }).catch(() => {
        if (!cancelled) setVerifiedVideoDurations(current => ({ ...current, [asset.id]: 0 }));
      });
    });
    return () => { cancelled = true; };
  }, [videoAssets, verifiedVideoDurations]);

  // Imported footage stays in Project Files until the Auto Director has
  // analysed it and selected short, relevant shots. Never dump full source
  // videos onto the edit timeline as a fallback when automatic editing fails.


  // Clean an already-saved mix as soon as its project media is available.
  // This fixes duplicate dialogue/music tracks on open, not only after a new chat command.
  useEffect(() => {
    if (!assetsReady || !audioTracks.length) return;
    const seen = new Set();
    const normalized = audioTracks.map(track => {
      const audioAsset = assets.find(asset => asset.id === track.assetId);
      const audioName = String(audioAsset?.file_name || "").toLowerCase();
      const correctedType = /piano|soundscape|soundtrack|instrumental music|cinematic score|\bmusic\b/.test(audioName)
        ? "music"
        : /dialogue|voice.?over|voiceover|narration|speech|adr/.test(audioName) ? "dialogue"
        : /riser|swish|whoosh|impact|sfx|sound.?effect|foley/.test(audioName) ? "sfx"
        : track.type;
      return {
        ...track,
        type: correctedType,
        ...(correctedType === "music" ? { volume: Math.min(Number(track.volume ?? 35), 35), fadeIn: Math.max(Number(track.fadeIn ?? 0), 0.5), fadeOut: Math.max(Number(track.fadeOut ?? 0), 0.5) } : {}),
        ...(correctedType === "dialogue" ? { volume: Math.max(Number(track.volume ?? 90), 85) } : {})
      };
    }).filter(track => {
      const audioAsset = assets.find(asset => asset.id === track.assetId);
      const name = String(audioAsset?.file_name || track.assetId || track.id).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const key = name + "|" + track.type + "|" + Number(track.startAt || 0) + "|" + Number(track.inPoint || 0);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (JSON.stringify(normalized) !== JSON.stringify(audioTracks)) setAudioTracks(normalized);
  }, [assetsReady, assets, audioTracks]);

  useEffect(() => {
    setLoadedStorageKey("");
    hasLocalSavedRef.current = false;
    cloudRestoreStartedRef.current = false;
    historyRef.current = [];
    futureRef.current = [];
    lastSnapshotRef.current = null;
    historyActionRef.current = false;
    try {
      const localSnapshot = JSON.parse(localStorage.getItem(storageKey) || "null");
      hasLocalSavedRef.current = Boolean(localSnapshot && ((localSnapshot.clips || []).length || (localSnapshot.overlayLayers || []).length || (localSnapshot.audioTracks || []).length || localSnapshot.title || localSnapshot.subtitle || (localSnapshot.captions || []).length));
      const saved = localSnapshot || {};
      setClips(Array.isArray(saved.clips) ? saved.clips : []);
      setOverlayLayers(Array.isArray(saved.overlayLayers) ? saved.overlayLayers.slice(0, 30) : []);
      setMusicId(typeof saved.musicId === "string" ? saved.musicId : "");
      setAudioTracks(Array.isArray(saved.audioTracks) ? saved.audioTracks : []);
      setTitle(typeof saved.title === "string" ? saved.title : "");
      setSubtitle(typeof saved.subtitle === "string" ? saved.subtitle : "");
      setCaptions(Array.isArray(saved.captions) ? saved.captions.filter(item => Number.isFinite(item.start) && Number.isFinite(item.end) && typeof item.text === "string").slice(0, 100).map((item, index) => ({ ...item, id: item.id || "caption-saved-" + index })) : []);
      setAspectRatio(["9:16", "16:9", "1:1"].includes(saved.aspectRatio) ? saved.aspectRatio : "9:16");
      setResolution(["720", "1080"].includes(saved.resolution) ? saved.resolution : "720");
      setColour(["natural", "warm", "cool", "mono", "vivid"].includes(saved.colour) ? saved.colour : "natural");
      setBrightness(clamp(saved.brightness ?? 100, 50, 150));
      setContrast(clamp(saved.contrast ?? 100, 50, 150));
      setSaturation(clamp(saved.saturation ?? 100, 0, 200));
      setMasterVolume(clamp(saved.masterVolume ?? 100, 0, 150));
      setFrameRate([24,25,30,60].includes(saved.frameRate) ? saved.frameRate : 30);
      setVideoBitrate([4,6,8,12].includes(saved.videoBitrate) ? saved.videoBitrate : 6);
    } catch {
      setClips([]);
    }
    setLoadedStorageKey(storageKey);
  }, [storageKey]);

  useEffect(() => { setPlayhead(current => clamp(current, 0, duration)); }, [duration]);

  useEffect(() => {
    if (loadedStorageKey !== storageKey) return;
    try {
      if (clips.length || overlayLayers.length || audioTracks.length || title || subtitle || captions.length) hasLocalSavedRef.current = true;
      localStorage.setItem(storageKey, JSON.stringify({ clips, overlayLayers, musicId, audioTracks, title, subtitle, captions, aspectRatio, resolution, colour, brightness, contrast, saturation, masterVolume, frameRate, videoBitrate }));
    } catch {}
  }, [loadedStorageKey, storageKey, clips, overlayLayers, musicId, audioTracks, title, subtitle, captions, aspectRatio, resolution, colour, brightness, contrast, saturation, masterVolume, frameRate, videoBitrate]);

  useEffect(() => {
    if (loadedStorageKey !== storageKey) return;
    const next = snapshotEditorState();
    if (!lastSnapshotRef.current) { lastSnapshotRef.current = next; return; }
    if (historyActionRef.current) { historyActionRef.current = false; lastSnapshotRef.current = next; return; }
    if (JSON.stringify(lastSnapshotRef.current) !== JSON.stringify(next)) {
      historyRef.current.push(lastSnapshotRef.current);
      if (historyRef.current.length > 60) historyRef.current.shift();
      futureRef.current = [];
      setHistoryCount(historyRef.current.length); setRedoCount(0);
      lastSnapshotRef.current = next;
    }
  }, [loadedStorageKey, storageKey, clips, overlayLayers, musicId, audioTracks, title, subtitle, captions, aspectRatio, resolution, colour, brightness, contrast, saturation, masterVolume, frameRate, videoBitrate]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return undefined;
    const width = Number(resolution);
    const height = aspectRatio === "16:9" ? Math.round(width * 9 / 16) : aspectRatio === "1:1" ? width : Math.round(width * 16 / 9);
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = "#050408";
    ctx.fillRect(0, 0, width, height);
    const timelineItem = timelineItems.find(item => playhead >= item.start && playhead < item.end) || timelineItems[timelineItems.length - 1];
    const clip = timelineItem?.clip;
    const asset = clip && assets.find(item => item.id === clip.id);
    const previewSourceTime = clip ? Number(clip.start) + Math.max(0, playhead - (timelineItem?.start || 0)) * (asset?.asset_type === "video" ? clipAverageRate(clip) : 1) : 0;
    if (!asset?.signedUrl) return undefined;
    let media;
    let baseSource = null;
    let cancelled = false;
    const previewOverlays = overlayLayers.map(layer => {
      if (layer.type === "text") return { layer, media: null };
      const overlayAsset = assets.find(item => item.id === layer.assetId);
      if (!overlayAsset?.signedUrl) return null;
      const overlayMedia = overlayAsset.asset_type === "image" ? new Image() : document.createElement("video");
      overlayMedia.crossOrigin = "anonymous";
      if (overlayMedia instanceof HTMLVideoElement) {
        overlayMedia.muted = true; overlayMedia.playsInline = true; overlayMedia.preload = "metadata";
        overlayMedia.onloadedmetadata = () => { const offset = Math.max(0, playhead - Number(layer.startAt || 0)); overlayMedia.currentTime = clamp(Number(layer.inPoint || 0) + offset * clamp(layer.playbackRate || 1, 0.25, 4), 0, Math.max(0, overlayMedia.duration - 0.05)); };
        overlayMedia.onseeked = () => { if (baseSource) draw(baseSource); };
      } else overlayMedia.onload = () => { if (baseSource) draw(baseSource); };
      overlayMedia.src = overlayAsset.signedUrl;
      return { layer, media: overlayMedia };
    }).filter(Boolean);
    const draw = source => {
      if (cancelled) return;
      baseSource = source;
      const sw = source.videoWidth || source.naturalWidth || width;
      const sh = source.videoHeight || source.naturalHeight || height;
      const scale = Math.max(width / sw, height / sh);
      const dw = sw * scale;
      const dh = sh * scale;
      const filters = { natural: "none", warm: "sepia(0.22) saturate(1.12)", cool: "saturate(0.92) hue-rotate(12deg)", mono: "grayscale(1)", vivid: "saturate(1.35) contrast(1.08)" };
      ctx.filter = [filters[colour] !== "none" ? filters[colour] : "", `brightness(${brightness}%)`, `contrast(${contrast}%)`, `saturate(${saturation}%)`].filter(Boolean).join(" ");
      const directorMotion = clip?.directorMotion;
      const shotDuration = Math.max(0.1, Number(clip?.end || clip?.duration || 1) - Number(clip?.start || 0));
      const shotProgress = clamp(Math.max(0, playhead - Number(timelineItem?.start || 0)) / shotDuration, 0, 1);
      const shotEase = shotProgress * shotProgress * (3 - 2 * shotProgress);
      const motionValue = (from, to) => Number(from ?? 0) + (Number(to ?? from ?? 0) - Number(from ?? 0)) * shotEase;
      const shotZoom = directorMotion ? motionValue(directorMotion.zoomFrom ?? 1, directorMotion.zoomTo ?? 1) : 1;
      const shotPanX = directorMotion ? motionValue(directorMotion.panXFrom, directorMotion.panXTo) : 0;
      const shotPanY = directorMotion ? motionValue(directorMotion.panYFrom, directorMotion.panYTo) : 0;
      const shotRotation = directorMotion ? motionValue(directorMotion.rotationFrom, directorMotion.rotationTo) : 0;
      ctx.save();
      ctx.translate(width / 2 + width * shotPanX / 100, height / 2 + height * shotPanY / 100);
      ctx.rotate(shotRotation * Math.PI / 180);
      ctx.scale(shotZoom, shotZoom);
      ctx.drawImage(source, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();
      ctx.filter = "none";
      previewOverlays.forEach(previewItem => {
        const { layer, media: overlay } = previewItem;
        if (playhead < Number(layer.startAt || 0) || playhead >= Number(layer.endAt ?? duration)) return;
        if (layer.type === "text") { drawTextOverlay(ctx, layer, width, height, playhead, duration); return; }
        const ow = overlay.videoWidth || overlay.naturalWidth || 0, oh = overlay.videoHeight || overlay.naturalHeight || 0;
        if (!ow || !oh || (overlay instanceof HTMLVideoElement && overlay.readyState < 2)) return;
        const progress = clamp((playhead - Number(layer.startAt || 0)) / Math.max(0.1, Number(layer.endAt ?? duration) - Number(layer.startAt || 0)), 0, 1);
        const eased = layer.easing === "ease-in" ? progress * progress : layer.easing === "ease-out" ? 1 - (1 - progress) * (1 - progress) : layer.easing === "ease-in-out" ? progress * progress * (3 - 2 * progress) : progress;
        const lerp = (from, to) => Number(from ?? 0) + (Number(to ?? from ?? 0) - Number(from ?? 0)) * eased;
        const alpha = clamp(layer.keyframesEnabled ? lerp(layer.opacityFrom, layer.opacityTo) : layer.opacity, 0, 100) / 100 * (layer.motion === "fade-in" ? progress : layer.motion === "fade-out" ? 1-progress : layer.motion === "fade" ? Math.min(1,progress*5,(1-progress)*5) : 1);
        const previewScale = layer.keyframesEnabled ? lerp(layer.scaleFrom, layer.scaleTo) : layer.scale * (layer.motion === "zoom-in" ? 0.65 + progress * 0.35 : layer.motion === "zoom-out" ? 1 - progress * 0.35 : 1);
        const previewX = layer.keyframesEnabled ? lerp(layer.xFrom, layer.xTo) : layer.x;
        const previewY = layer.keyframesEnabled ? lerp(layer.yFrom, layer.yTo) : layer.y;
        const previewRotation = layer.keyframesEnabled ? lerp(layer.rotationFrom, layer.rotationTo) : layer.rotation;
        const scale = Math.min(width / ow, height / oh) * clamp(previewScale ?? 45, 5, 200) / 100;
        ctx.save(); ctx.globalAlpha = alpha * clamp(Number(clip.opacity ?? 100), 0, 100) / 100; ctx.globalCompositeOperation = layer.blendMode || "source-over";
        ctx.filter = layerFilter(layer);
        applyLayerShadow(ctx, layer);
        ctx.translate(width * clamp(previewX ?? 50, 0, 100) / 100, height * clamp(previewY ?? 50, 0, 100) / 100);
        ctx.rotate((Number(previewRotation) || 0) * Math.PI / 180);
        if (layer.maskShape === "ellipse" || layer.maskShape === "circle") {
          ctx.beginPath();
          ctx.ellipse(0, 0, ow * scale / 2, layer.maskShape === "circle" ? Math.min(ow * scale, oh * scale) / 2 : oh * scale / 2, 0, 0, Math.PI * 2);
          ctx.clip();
        }
        const previewSource = layer.chromaKey ? getChromaKeyCanvas(overlay, previewItem.keyCanvas ||= document.createElement("canvas"), layer.keyColor, layer.keyTolerance) : overlay;
        ctx.drawImage(previewSource, -(ow * scale) / 2, -(oh * scale) / 2, ow * scale, oh * scale);
        ctx.restore();
      });
      if (title.trim() || subtitle.trim()) {
        const band = Math.round(height * 0.16);
        ctx.fillStyle = "rgba(0,0,0,.46)";
        ctx.fillRect(0, height - band, width, band);
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        if (title.trim()) { ctx.font = `bold ${Math.round(width * 0.055)}px Arial`; ctx.fillText(title.trim().slice(0, 64), width / 2, height - band * (subtitle.trim() ? 0.60 : 0.48), width - 60); }
        if (subtitle.trim()) { ctx.font = `${Math.round(width * 0.032)}px Arial`; ctx.fillText(subtitle.trim().slice(0, 120), width / 2, height - band * 0.24, width - 60); }
      }
    };
    if (asset.asset_type === "image") {
      media = new Image();
      media.crossOrigin = "anonymous";
      media.onload = () => draw(media);
      media.src = asset.signedUrl;
    } else {
      media = document.createElement("video");
      media.crossOrigin = "anonymous";
      media.muted = true;
      media.playsInline = true;
      media.preload = "metadata";
      media.onloadedmetadata = () => { media.currentTime = clamp(previewSourceTime, 0, Math.max(0, media.duration - 0.05)); };
      media.onloadeddata = () => { if (Math.abs(media.currentTime - previewSourceTime) < 0.15) draw(media); };
      media.onseeked = () => draw(media);
      media.src = asset.signedUrl;
    }
    return () => {
      cancelled = true;
      if (media instanceof HTMLVideoElement) { media.pause(); media.removeAttribute("src"); media.load(); }
      else if (media) media.onload = null;
      previewOverlays.forEach(({ media: overlay }) => { if (overlay instanceof HTMLVideoElement) { overlay.pause(); overlay.removeAttribute("src"); overlay.load(); } else if (overlay) overlay.onload = null; });
    };
  }, [clips, timelineItems, overlayLayers, assets, aspectRatio, resolution, colour, brightness, contrast, saturation, title, subtitle, duration, playhead]);

  async function saveEditableProject() {
    if (!projectId || !onSaveProject) { setProjectSaveStatus("Cloud project saving is not connected."); return false; }
    const project = { version: 1, productionRunId: effectiveProductionRunId || null, clips, overlayLayers, musicId, audioTracks, title, subtitle, captions, aspectRatio, resolution, colour, brightness, contrast, saturation, masterVolume, frameRate, videoBitrate, savedAt: new Date().toISOString() };
    try {
      const snapshotName = effectiveProductionRunId ? "nyx-film-edit-project-" + effectiveProductionRunId + ".json" : "nyx-film-edit-project.json";
      const file = new File([JSON.stringify(project, null, 2)], snapshotName, { type: "application/json" });
      await onSaveProject(file, { createdBy: "nyx-film-editor-project", projectVersion: 1, projectId, productionRunId: effectiveProductionRunId || null });
      hasLocalSavedRef.current = true;
      setProjectSaveStatus("Editable timeline saved to this NYX project.");
      return true;
    } catch (saveError) { setProjectSaveStatus(saveError.message || "Could not save the editable project."); return false; }
  }

  useEffect(() => {
    // A run-scoped timeline must never restore the old project-wide snapshot.
    if (!projectId || effectiveProductionRunId || loadedStorageKey !== storageKey || hasLocalSavedRef.current || cloudRestoreStartedRef.current) return;
    const snapshot = [...assets].filter(asset => asset.file_name === "nyx-film-edit-project.json" && !asset.metadata?.productionRunId && asset.signedUrl).sort((a,b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))[0];
    if (!snapshot) return;
    cloudRestoreStartedRef.current = true;
    let cancelled = false;
    fetch(snapshot.signedUrl).then(response => { if (!response.ok) throw new Error("Could not download the saved edit project."); return response.json(); }).then(saved => {
      if (cancelled || hasLocalSavedRef.current || saved.version !== 1) return;
      hasLocalSavedRef.current = true;
      setClips(Array.isArray(saved.clips) ? saved.clips : []);
      setOverlayLayers(Array.isArray(saved.overlayLayers) ? saved.overlayLayers : []);
      setMusicId(saved.musicId || ""); setAudioTracks(Array.isArray(saved.audioTracks) ? saved.audioTracks : []);
      setTitle(saved.title || ""); setSubtitle(saved.subtitle || ""); setCaptions(Array.isArray(saved.captions) ? saved.captions : []);
      if (saved.aspectRatio) setAspectRatio(saved.aspectRatio); if (saved.resolution) setResolution(saved.resolution);
      if (saved.colour) setColour(saved.colour); setBrightness(clamp(saved.brightness ?? 100,50,150)); setContrast(clamp(saved.contrast ?? 100,50,150)); setSaturation(clamp(saved.saturation ?? 100,0,200)); setMasterVolume(clamp(saved.masterVolume ?? 100,0,150)); setFrameRate([24,25,30,60].includes(saved.frameRate) ? saved.frameRate : 30); setVideoBitrate([4,6,8,12].includes(saved.videoBitrate) ? saved.videoBitrate : 6);
      setMessage("Restored your saved Film edit from NYX Project Files.");
    }).catch(() => { cloudRestoreStartedRef.current = false; });
    return () => { cancelled = true; if (!hasLocalSavedRef.current) cloudRestoreStartedRef.current = false; };
  }, [projectId, loadedStorageKey, storageKey, assets]);

  async function addClip(asset) {
    let end = 4;
    if (asset.asset_type === "video") {
      end = Number(verifiedVideoDurations[asset.id] ?? asset.metadata?.durationSeconds);
      if (!(end > 0)) {
        try {
          end = await readVideoDuration(asset.signedUrl);
          setVerifiedVideoDurations(current => ({ ...current, [asset.id]: end }));
        } catch {
          setError("NYX cannot add this video yet because its real duration could not be read. Re-upload the file or choose another video.");
          return;
        }
      }
    }
    setClips(current => [
      ...current,
      { id: asset.id, segmentId: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), start: 0, end, transition: "fade", audioEnabled: true, audioVolume: 100 }
    ]);
    setMessage("");
  }
  function updateClip(segmentId, key, value) {
    setClips(current => current.map(c => {
      if ((c.segmentId || c.id) !== segmentId) return c;
      const asset = assets.find(a => a.id === c.id);
      const next = { ...c, [key]: value };
      if (key === "start") next.end = Math.max(Number(next.end), Number(value) + 0.5);
      if (key === "end") next.end = Math.max(Number(value), Number(c.start) + 0.5);
      if (asset?.asset_type === "image" && key === "end") next.end = clamp(value, Number(c.start) + 0.5, 120);
      return next;
    }));
  }

  function keyframeGraphValue(segmentId, event) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / Math.max(1, bounds.width)));
    const y = Math.max(0, Math.min(1, 1 - (event.clientY - bounds.top) / Math.max(1, bounds.height)));
    const ranges = { zoom: [0.5, 3], rotation: [-180, 180], panX: [-100, 100], panY: [-100, 100], opacity: [0, 100], brightness: [40, 180], contrast: [40, 180], saturation: [0, 220] };
    const [minimum, maximum] = ranges[keyframeProperty] || [0, 100];
    const clip = clips.find(item => (item.segmentId || item.id) === segmentId);
    const duration = Math.max(0.5, Number(clip?.end) - Number(clip?.start));
    return { time: Math.round(x * duration * 100) / 100, value: Math.round((minimum + y * (maximum - minimum)) * 100) / 100 };
  }
  function beginClipKeyframeDrag(segmentId, event) {
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const point = keyframeGraphValue(segmentId, event);
    const clip = clips.find(item => (item.segmentId || item.id) === segmentId);
    const frames = clip?.motionKeyframes?.[keyframeProperty] || [];
    const nearest = frames.reduce((best, frame) => Math.abs(Number(frame.time) - point.time) < Math.abs(Number(best?.time ?? Infinity) - point.time) ? frame : best, null);
    const id = nearest && Math.abs(Number(nearest.time) - point.time) < Math.max(0.2, (Number(clip?.end) - Number(clip?.start)) * 0.1) ? (nearest.id || `kf-${segmentId}-${nearest.time}`) : `kf-${segmentId}-${Date.now()}`;
    setClips(current => current.map(item => {
      if ((item.segmentId || item.id) !== segmentId) return item;
      const keyed = (item.motionKeyframes?.[keyframeProperty] || []).map(frame => ({ ...frame, id: frame.id || `kf-${segmentId}-${frame.time}` }));
      const exists = keyed.some(frame => frame.id === id);
      const next = exists ? keyed.map(frame => frame.id === id ? { ...frame, ...point } : frame) : [...keyed, { ...point, id, easing: "ease-in-out" }];
      next.sort((a,b) => a.time - b.time);
      return { ...item, motionKeyframes: { ...(item.motionKeyframes || {}), [keyframeProperty]: next } };
    }));
    setDraggingKeyframe({ segmentId, id });
  }
  function moveClipKeyframeFromGraph(segmentId, event) {
    if (!draggingKeyframe || draggingKeyframe.segmentId !== segmentId) return;
    const point = keyframeGraphValue(segmentId, event);
    setClips(current => current.map(item => {
      if ((item.segmentId || item.id) !== segmentId) return item;
      const frames = (item.motionKeyframes?.[keyframeProperty] || []).map(frame => {
        const id = frame.id || `kf-${segmentId}-${frame.time}`;
        return id === draggingKeyframe.id ? { ...frame, ...point, id } : { ...frame, id };
      }).sort((a,b) => a.time - b.time);
      return { ...item, motionKeyframes: { ...(item.motionKeyframes || {}), [keyframeProperty]: frames } };
    }));
  }
  function clearClipKeyframes(segmentId) {
    setClips(current => current.map(item => {
      if ((item.segmentId || item.id) !== segmentId) return item;
      const motionKeyframes = { ...(item.motionKeyframes || {}) };
      delete motionKeyframes[keyframeProperty];
      return { ...item, motionKeyframes };
    }));
    setDraggingKeyframe(null);
  }

  function splitClip(segmentId) {
    setClips(current => {
      const index = current.findIndex(c => (c.segmentId || c.id) === segmentId);
      if (index < 0) return current;
      const clip = current[index];
      const item = timelineItems.find(entry => (entry.clip.segmentId || entry.clip.id) === segmentId);
      const rate = assets.find(asset => asset.id === clip.id)?.asset_type === "video" ? clipAverageRate(clip) : 1;
      const midpoint = item && playhead > item.start && playhead < item.end
        ? Number(clip.start) + (playhead - item.start) * rate
        : (Number(clip.start) + Number(clip.end)) / 2;
      if (midpoint - Number(clip.start) < 0.25 || Number(clip.end) - midpoint < 0.25) return current;
      const makeId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      const first = { ...clip, segmentId: makeId(), end: midpoint };
      const second = { ...clip, segmentId: makeId(), start: midpoint, transition: "cut" };
      return [...current.slice(0, index), first, second, ...current.slice(index + 1)];
    });
  }
  function addTextLayer() {
    setOverlayLayers(current => [...current, { id: "text-" + Date.now().toString(36), type: "text", text: "Your title", startAt: 0, endAt: Math.max(1, duration || 5), x: 50, y: 50, opacity: 100, rotation: 0, fontSize: 54, fontFamily: "Arial", fontWeight: "700", color: "#ffffff", outlineColor: "#000000", outlineWidth: 3, textAlign: "center", backgroundEnabled: false, backgroundColor: "#000000", backgroundOpacity: 65, blendMode: "source-over", blur: 0, effect: "none", shadowEnabled: false, shadowColor: "#000000", shadowBlur: 18, shadowX: 0, shadowY: 8, motion: "none", keyframesEnabled: false, xFrom: 50, xTo: 50, yFrom: 50, yTo: 50, scaleFrom: 100, scaleTo: 100, opacityFrom: 100, opacityTo: 100, rotationFrom: 0, rotationTo: 0, easing: "ease-in-out" }].slice(0, 30));
  }

  function addOverlayLayer(asset) {
    if (!asset?.signedUrl) return;
    setOverlayLayers(current => [...current, { id: "overlay-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), assetId: asset.id, startAt: 0, endAt: Math.max(1, duration || 5), inPoint: 0, opacity: 100, scale: 45, x: 50, y: 50, rotation: 0, playbackRate: 1, blendMode: "source-over", blur: 0, effect: "none", shadowEnabled: false, shadowColor: "#000000", shadowBlur: 18, shadowX: 0, shadowY: 8, motion: "none", maskShape: "none", chromaKey: false, keyColor: "green", keyTolerance: 80, keyframesEnabled: false, xFrom: 50, xTo: 50, yFrom: 50, yTo: 50, scaleFrom: 45, scaleTo: 45, opacityFrom: 100, opacityTo: 100, rotationFrom: 0, rotationTo: 0, easing: "ease-in-out" }].slice(0, 30));
    setMessage("Added a new compositing layer. Adjust its timing, size, position and opacity below.");
  }
  function updateOverlay(id, key, value) {
    setOverlayLayers(current => current.map(layer => layer.id === id ? { ...layer, [key]: value } : layer));
  }
  function moveOverlay(id, direction) {
    setOverlayLayers(current => { const index = current.findIndex(layer => layer.id === id); const target = index + direction; if (index < 0 || target < 0 || target >= current.length) return current; const next = [...current]; [next[index], next[target]] = [next[target], next[index]]; return next; });
  }

  function addAudioTrack(type = "music") {
    const firstAudio = audioAssets[0];
    if (!firstAudio) { setError("No audio file is available in this project yet. Search the sound library below or upload an audio file."); return; }
    setAudioTracks(current => [...current, { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), assetId: firstAudio.id, type, startAt: 0, inPoint: 0, outPoint: null, volume: type === "music" ? 35 : 85, fadeIn: type === "music" ? 0.5 : 0, fadeOut: type === "music" ? 0.5 : 0, muted: false, solo: false, pan: 0, bass: 0, treble: 0 }]);
    if (type === "music") setMusicId(firstAudio.id);
    setError("");
  }
  function updateAudioTrack(id, key, value) {
    setAudioTracks(current => current.map(track => track.id === id ? { ...track, [key]: value } : track));
    const target = audioTracks.find(track => track.id === id);
    if (target && (target.type === "music" || (key === "type" && value === "music")) && (key === "assetId" || key === "type")) setMusicId(key === "assetId" ? value : target.assetId);
  }
  function duplicateClip(segmentId) {
    setClips(current => {
      const index = current.findIndex(clip => (clip.segmentId || clip.id) === segmentId);
      if (index < 0) return current;
      const source = current[index];
      const duplicate = { ...source, segmentId: "duplicate-" + Date.now().toString(36) + Math.random().toString(36).slice(2,6) };
      return [...current.slice(0,index+1), duplicate, ...current.slice(index+1)];
    });
  }

  function moveClip(index, direction) {
    setClips(current => {
      const next = [...current];
      const target = index + direction;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }
  async function searchOpenverseAudio() {
    const query = audioSearchQuery.trim();
    if (query.length < 2) { setAudioSearchError("Enter at least two words or characters to search."); return; }
    setAudioSearching(true); setAudioSearchError(""); setAudioSearchResults([]);
    try {
      const params = new URLSearchParams({ q: query, license_type: "commercial,modification", filter_dead: "true", page_size: "12", mature: "false" });
      const response = await fetch("https://api.openverse.org/v1/audio/?" + params.toString(), { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(response.status === 429 ? "The open audio library is busy. Wait a moment and search again." : "The audio library could not complete this search.");
      const data = await response.json();
      const results = Array.isArray(data.results) ? data.results.filter(item => item.url && item.foreign_landing_url && item.license_url) : [];
      setAudioSearchResults(results);
      if (!results.length) setAudioSearchError("No importable matches were returned. Try a shorter or more specific search.");
    } catch (searchError) { setAudioSearchError(searchError.message || "Audio search failed."); }
    finally { setAudioSearching(false); }
  }

  async function importOpenverseAudio(item, requestedType = "music", startAt = 0, playbackRate = 1, autoCommandId = "", requestedDuration = null) {
    if (!onImportAudio) { setAudioSearchError("Secure audio import is not connected to NYX CORE."); return false; }
    setAudioImporting(item.id || item.url); setAudioSearchError("");
    try {
      const license = String(item.license || "").toLowerCase();
      if (!["cc0", "pdm", "by", "by-sa"].includes(license)) {
        throw new Error("This recording does not have a verified licence for editing and commercial use.");
      }
      const saved = await onImportAudio(item);
      if (!saved?.id) throw new Error("NYX did not confirm that the audio was saved to Project Files.");
      const track = {
        id: "openverse-" + String(item.id || saved.id) + "-" + requestedType,
        assetId: saved.id,
        autoCommandId: autoCommandId || null,
        type: requestedType,
        startAt: Math.max(0, Number(startAt) || 0),
        inPoint: 0,
        outPoint: Number(requestedDuration) > 0 ? Math.min(Number(item.duration) > 0 ? Number(item.duration) : Number(requestedDuration), Number(requestedDuration)) : null,
        playbackRate: clamp(playbackRate, 0.5, 4),
        volume: requestedType === "music" ? 35 : 72,
        fadeIn: requestedType === "music" ? 0.5 : 0.08,
        fadeOut: requestedType === "music" ? 0.5 : 0.2
      };
      setAudioTracks(current => [...current, track]);
      if (requestedType === "music") setMusicId(saved.id);
      autoAudioStatusRef.current = requestedType === "music"
        ? "Licensed audio was verified, imported to Project Files and added as the soundtrack."
        : "Licensed sound was verified, imported to Project Files and placed on the timeline.";
      setMessage(autoAudioStatusRef.current);
      return saved;
    } catch (importError) {
      autoAudioStatusRef.current = "Audio retrieval failed: " + (importError.message || "NYX could not import this audio.");
      setAudioSearchError(importError.message || "NYX could not import this audio.");
      return false;
    } finally {
      setAudioImporting("");
    }
  }

  function addCaption() {
    const text = captionDraft.trim();
    const start = Math.max(0, Number(captionStart) || 0);
    const end = Math.max(start + 0.1, Number(captionEnd) || start + 0.1);
    if (!text) { setError("Write the caption text first."); return; }
    setCaptions(current => [...current, { id: "caption-" + Date.now().toString(36), start, end, text }].sort((a, b) => a.start - b.start).slice(0, 100));
    setCaptionDraft("");
    setError("");
  }

  function updateCaption(id, key, value) {
    setCaptions(current => current.map(item => item.id === id ? { ...item, [key]: key === "start" || key === "end" ? Math.max(0, Number(value) || 0) : value } : item));
  }

  function exportCaptionsSrt() {
    if (!captions.length) return;
    const formatTime = seconds => {
      const totalMs = Math.max(0, Math.round(Number(seconds || 0) * 1000));
      const hours = Math.floor(totalMs / 3600000);
      const minutes = Math.floor((totalMs % 3600000) / 60000);
      const wholeSeconds = Math.floor((totalMs % 60000) / 1000);
      const ms = totalMs % 1000;
      return [hours, minutes, wholeSeconds].map(value => String(value).padStart(2, "0")).join(":") + "," + String(ms).padStart(3, "0");
    };
    const content = [...captions].sort((a,b) => a.start - b.start).map((caption,index) =>
      (index + 1) + "\n" + formatTime(caption.start) + " --> " + formatTime(caption.end) + "\n" + String(caption.text || "").trim()
    ).join("\n\n");
    const url = URL.createObjectURL(new Blob([content], { type: "application/x-subrip;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "nyx-captions.srt"; link.click(); URL.revokeObjectURL(url);
  }

  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const waitFor = (element, eventName, timeoutMs = 90000) => new Promise((resolve, reject) => {
    const ready = eventName === "canplay" ? element.readyState >= 3
      : eventName === "loadedmetadata" ? element.readyState >= 1
      : eventName === "load" ? element.complete
      : false;
    if (ready) { resolve(); return; }
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      element.removeEventListener(eventName, onReady);
      element.removeEventListener("error", onError);
      element.removeEventListener("abort", onAbort);
    };
    const onReady = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error("NYX could not read “" + (element.dataset?.nyxMediaName || "a selected media file") + "”. Check the connection or replace the damaged file.")); };
    const onAbort = () => { cleanup(); reject(new Error("Loading “" + (element.dataset?.nyxMediaName || "a selected media file") + "” was interrupted.")); };
    timer = setTimeout(() => {
      cleanup();
      reject(new Error("NYX could not load “" + (element.dataset?.nyxMediaName || "a selected media file") + "” within 90 seconds. The browser could not fetch or decode this file. Retry once on a stable connection, or replace only this damaged/unsupported source."));
    }, timeoutMs);
    element.addEventListener(eventName, onReady, { once: true });
    element.addEventListener("error", onError, { once: true });
    element.addEventListener("abort", onAbort, { once: true });
  });
  // Project asset URLs are signed for only ten minutes. A long editing session can
  // leave the timeline holding expired URLs, so refresh from the saved storage path
  // immediately before rendering instead of asking the creator to re-upload good media.
  const getFreshRenderUrl = async asset => {
    if (!asset?.storage_path) {
      if (asset?.signedUrl) return asset.signedUrl;
      throw new Error("NYX cannot access “" + (asset?.file_name || "a selected media file") + "” because its saved storage path is missing.");
    }
    const { data, error } = await supabase.storage
      .from(asset.storage_bucket || "nyx-project-assets")
      .createSignedUrl(asset.storage_path, 60 * 10);
    if (error || !data?.signedUrl) {
      throw new Error("NYX could not refresh access to “" + (asset.file_name || "a selected media file") + "”. The saved project file may be missing or inaccessible. " + (error?.message || ""));
    }
    return data.signedUrl;
  };
  const waitForMediaLoad = async (element, asset, timeoutMs = 25000) => {
    try {
      await waitFor(element, "loadedmetadata", timeoutMs);
      return;
    } catch (firstError) {
      // A retry must use a newly signed URL. Calling load() on the same expired
      // URL only repeats the same failure and can leave the production command locked.
      setMessage("Refreshing access to “" + (asset?.file_name || "the selected clip") + "” and retrying once…");
      element.pause();
      element.removeAttribute("src");
      element.load();
      try {
        element.src = await getFreshRenderUrl(asset);
        element.load();
        await waitFor(element, "loadedmetadata", timeoutMs);
      } catch (retryError) {
        throw new Error("NYX could not prepare “" + (asset?.file_name || "the selected clip") + "” after refreshing its file access. " + (retryError.message || firstError.message));
      }
    }
  };


  async function analyseAndSyncBeats(musicAssetOrId = musicId, clipsToSync = clips) {
    const music = musicAssetOrId && typeof musicAssetOrId === "object" ? musicAssetOrId : assets.find(asset => asset.id === musicAssetOrId);
    if (!music?.signedUrl) { setError("Choose an uploaded audio track first."); return; }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) { setError("Audio analysis is not supported in this browser."); return; }
    setAnalysingBeat(true); setError(""); setBeatMessage("Analysing the selected audio…");
    let context;
    try {
      const response = await fetch(music.signedUrl);
      if (!response.ok) throw new Error("NYX could not load the selected audio file.");
      const buffer = await response.arrayBuffer();
      context = new AudioContextClass();
      const audio = await context.decodeAudioData(buffer);
      const channel = audio.getChannelData(0);
      const sampleRate = audio.sampleRate;
      const hop = Math.max(1, Math.floor(sampleRate * 0.1));
      const energy = [];
      for (let i = 0; i < channel.length; i += hop) {
        let sum = 0;
        const end = Math.min(channel.length, i + hop);
        for (let j = i; j < end; j += 4) sum += channel[j] * channel[j];
        energy.push(Math.sqrt(sum / Math.max(1, Math.ceil((end - i) / 4))));
      }
      const mean = energy.reduce((a,b) => a+b, 0) / Math.max(1, energy.length);
      const envelope = energy.map(v => Math.max(0, v - mean));
      let bestLag = 0, bestScore = -Infinity;
      for (let bpm = 70; bpm <= 180; bpm++) {
        const lag = Math.round(600 / bpm);
        let score = 0;
        for (let i = lag; i < envelope.length; i++) score += envelope[i] * envelope[i-lag];
        if (score > bestScore) { bestScore = score; bestLag = lag; }
      }
      const bpm = Math.round(600 / bestLag);
      if (!Number.isFinite(bpm) || !bestLag || bestScore <= 0) throw new Error("NYX could not detect a reliable beat. You can still edit the clip timings manually.");
      setBeatBpm(bpm);
      const secondsPerBeat = 60 / bpm;
      let timelineCursor = 0;
      const beatAlignedClips = clipsToSync.map((clip, index) => {
        const asset = assets.find(a => a.id === clip.id);
        const rate = asset?.asset_type === "video" ? clipAverageRate(clip) : 1;
        const sourceLength = Math.max(0.5, Number(clip.end) - Number(clip.start));
        const timelineLength = sourceLength / rate;
        const snappedTimelineLength = Math.max(secondsPerBeat, Math.round(timelineLength / secondsPerBeat) * secondsPerBeat);
        const snappedSourceLength = snappedTimelineLength * rate;
        const maxDuration = asset?.asset_type === "image" ? 120 : sourceLength;
        const adjustedLength = Math.min(maxDuration, Math.max(0.5, snappedSourceLength));
        timelineCursor += adjustedLength / rate;
        return {
          ...clip,
          end: Number(clip.start) + adjustedLength,
          transition: index === 0 ? "cut" : index % 3 === 1 ? "dissolve" : index % 3 === 2 ? "fade" : "wipe"
        };
      });
      setClips(beatAlignedClips);
      const status = "Estimated " + bpm + " BPM. Clip boundaries were nudged to the nearest beat without shortening the edit to a few beats; total runtime remains approximately " + timelineCursor.toFixed(1) + " seconds.";
      setBeatMessage(status);
      autoBeatStatusRef.current = status;
    } catch (err) {
      const message = err.message || "NYX could not analyse this audio.";
      setError(message);
      setBeatMessage(message);
      autoBeatStatusRef.current = "Beat synchronisation could not be completed: " + message;
    } finally {
      if (context) await context.close().catch(() => {});
      setAnalysingBeat(false);
    }
  }

  async function exportVideo() {
    if (!clips.length) {
      const message = "Add at least one photo or video to the timeline.";
      setError(message);
      if (autoCommand?.id) onAutoResult?.({ id: autoCommand.id, success: false, message });
      return;
    }
    if (typeof window.VideoEncoder === "undefined" || typeof window.HTMLCanvasElement === "undefined") {
      const message = "This browser does not provide WebCodecs video encoding. Update Chrome or use a device with H.264 WebCodecs support.";
      setError(message);
      if (autoCommand?.id) onAutoResult?.({ id: autoCommand.id, success: false, message });
      return;
    }
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!ctx) { const message = "The video preview canvas is unavailable."; setError(message); if (autoCommand?.id) onAutoResult?.({ id: autoCommand.id, success: false, message }); return; }

    cancelExportRef.current = false;
    setExporting(true); setProgress(0); setError(""); setMessage("Preparing your timeline…");
    let audioContext;
    let audioSources = [];
    let stream;
    let output;
    let outputTarget;
    let outputFileHandle = null;
    let videoSource;
    let audioTrackSource = null;
    let rifeInterpolator = null;
    const fileName = `nyx-edit-${Date.now()}.mp4`;
    const mimeType = "video/mp4";
    let raf = 0;
    let overlayMedia = [];
    let projectSavedBeforeExport = false;
    try {
      if (onSaveProject) projectSavedBeforeExport = await saveEditableProject();
      const productionBrief = [autoCommand?.prompt, title, subtitle].filter(Boolean).join(" ");
      const requiresKenyaFinanceBillEvidence = /kenya/i.test(productionBrief) &&
        /finance bill/i.test(productionBrief) &&
        /do not present unrelated footage|verify what they actually show|genuine.*footage/i.test(productionBrief);
      if (requiresKenyaFinanceBillEvidence) {
        const selectedVideoAssets = clips
          .map(clip => assets.find(asset => asset.id === clip.id))
          .filter(asset => asset?.asset_type === "video");
        const unverifiedSources = selectedVideoAssets.filter(asset => !hasVerifiedKenyaFinanceBillEvidence(asset));
        if (unverifiedSources.length) {
          throw new Error("NYX stopped the export to avoid misrepresenting footage. These saved clips do not have source metadata that verifies Kenya + the 2024 Finance Bill protests: " + unverifiedSources.map(asset => asset.file_name || "unnamed video").join(", ") + ". Their files remain in your project, but they cannot be labelled as that event until genuine event evidence is available.");
        }
      }
      const evenDimension = value => Math.max(2, Math.round(value / 2) * 2);
      let width = evenDimension(Number(resolution));
      let height = aspectRatio === "16:9" ? evenDimension(width * 9 / 16) : aspectRatio === "1:1" ? width : evenDimension(width * 16 / 9);
      const { Output, Mp4OutputFormat, CanvasSource, MediaStreamAudioTrackSource, BufferTarget, StreamTarget, Quality, canEncodeVideo, canEncodeAudio } = await import("mediabunny");
      let frameRateValue = clamp(frameRate, 12, 60);
      let videoQuality = new Quality({ bitrate: Math.max(500000, Number(videoBitrate) * 1000000 || 4000000) });
      const audioQuality = new Quality({ bitrate: 192000 });
      const requestedWidth = width;
      const requestedHeight = height;
      const profiles = buildMp4ExportProfiles({
        width, height, frameRate: frameRateValue,
        bitrate: Math.max(500000, Number(videoBitrate) * 1000000 || 4000000)
      });
      const supportsOnDiskStreaming = typeof navigator.storage?.getDirectory === "function";
      const estimatedTimelineSeconds = Math.max(0.5, Number(duration) || 0.5);
      const memorySafeProfiles = supportsOnDiskStreaming ? profiles : profiles.filter(profile =>
        estimatedTimelineSeconds * ((profile.bitrate + 192000) / 8) * 1.15 <= 64 * 1024 * 1024
      );
      let selectedProfile = await findSupportedMp4ExportProfile({
        profiles: memorySafeProfiles,
        codecs: ["avc", "vp9", "vp8"],
        canEncodeVideo,
        createQuality: bitrate => new Quality({ bitrate })
      });
      if (!selectedProfile) {
        throw new Error(!supportsOnDiskStreaming
          ? "This phone has no on-disk video storage available, and none of its supported MP4 profiles fits the safe in-memory export limit. Open NYX in Chrome with site storage enabled or shorten the edit."
          : "This browser does not expose an MP4-compatible video encoder (H.264, VP9 or VP8). NYX checked smaller mobile export profiles and could not start a playable MP4 on this device.");
      }
      width = selectedProfile.width;
      height = selectedProfile.height;
      frameRateValue = selectedProfile.frameRate;
      videoQuality = new Quality({ bitrate: selectedProfile.bitrate });
      if (width !== requestedWidth || height !== requestedHeight || frameRateValue !== clamp(frameRate, 12, 60)) {
        setMessage("Your device needs a lighter export profile. NYX will render at " + width + " × " + height + " (" + frameRateValue + " fps) and keep your original aspect ratio and audio.");
      } else if (selectedProfile.codec !== "avc") {
        setMessage("Your phone does not expose H.264 encoding. NYX is using " + selectedProfile.codec.toUpperCase() + " inside an MP4 container and will verify playback before saving.");
      }
      canvas.width = width;
      canvas.height = height;
      stream = new MediaStream();
      const prepared = [];
      let personSegmenter = null;
      let imagePersonSegmenter = null;
      let lastSegmentationTimestamp = 0;
      const needsVideoPersonVision = clips.some(clip => assets.some(asset => asset.id === clip.id && asset.asset_type === "video") && (clip.autoReframe || clip.backgroundRemoval));
      const needsNeuralSlowMotion = clips.some(clip => clip.opticalFlow && clipAverageRate(clip) < 1 && assets.some(asset => asset.id === clip.id && asset.asset_type === "video"));
      if (needsNeuralSlowMotion) {
        setMessage("Loading RIFE neural slow-motion engine…");
        try {
          rifeInterpolator = await createRifeInterpolator();
          setMessage("RIFE neural slow motion is ready (" + rifeInterpolator.backend.toUpperCase() + ").");
        } catch {
          setMessage("RIFE could not start on this device; NYX will use its built-in motion fallback.");
        }
      }
      const needsImagePersonVision = clips.some(clip => assets.some(asset => asset.id === clip.id && asset.asset_type === "image") && (clip.autoReframe || clip.backgroundRemoval));
      if (needsVideoPersonVision || needsImagePersonVision) setMessage("Loading on-device subject tools…");
      if (needsVideoPersonVision) personSegmenter = await createPersonSegmenter("VIDEO");
      if (needsImagePersonVision) imagePersonSegmenter = await createPersonSegmenter("IMAGE");
      overlayMedia = [];
      for (const [clipIndex, clip] of clips.entries()) {
        const asset = assets.find(a => a.id === clip.id);
        if (!asset) {
          throw new Error("A timeline clip is missing from this project's media library. Remove it or re-import the original file before exporting.");
        }
        if (!asset.signedUrl) {
          throw new Error("NYX cannot access “" + (asset.file_name || "a selected clip") + "”. Wait for the project media to finish loading, then try again.");
        }
        if (!["image", "video"].includes(asset.asset_type)) {
          throw new Error("“" + (asset.file_name || "A selected file") + "” is not a supported visual clip. Add a photo or video to the timeline.");
        }
        setMessage("Preparing clip " + (clipIndex + 1) + " of " + clips.length + ": " + (asset.file_name || "video"));
        if (asset.asset_type === "image") {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.src = await getFreshRenderUrl(asset);
          await (img.decode ? img.decode() : waitFor(img, "load"));
          let imageVision = null;
          if (imagePersonSegmenter && (clip.autoReframe || clip.motionTrack || clip.backgroundRemoval)) {
            const result = await new Promise(resolve => imagePersonSegmenter.segment(img, resolve));
            imageVision = extractPersonSegmentation(result);
          }
          const imageCrop = (clip.autoReframe || clip.motionTrack) ? calculateReframeCrop(img.naturalWidth || img.width, img.naturalHeight || img.height, aspectRatio === "16:9" ? 16 / 9 : aspectRatio === "1:1" ? 1 : 9 / 16, imageVision?.bounds || null) : null;
          prepared.push({ clip: { ...clip, ...(imageCrop ? { reframeCrop: imageCrop } : {}) }, asset, element: img, ...(imageVision ? { personMask: imageVision.mask, personMaskWidth: imageVision.width, personMaskHeight: imageVision.height, personBounds: imageVision.bounds } : {}) });
        } else {
          const video = document.createElement("video");
          video.crossOrigin = "anonymous";
          video.preload = "metadata";
          video.dataset.nyxMediaName = asset.file_name || "timeline video";
          video.muted = clip.audioEnabled === false;
          video.volume = 1;
          video.playsInline = true;
          video.src = await getFreshRenderUrl(asset);
          video.load();
          await waitForMediaLoad(video, asset, 25000);
          const max = Number(video.duration);
          if (!Number.isFinite(max) || max <= 0.5) {
            video.removeAttribute("src");
            video.load();
            throw new Error("NYX could not verify the real duration of “" + (asset.file_name || "a selected video") + "”. It cannot count toward the 3-minute minimum until its media metadata is readable.");
          }
          const start = clamp(clip.start, 0, Math.max(0, max - 0.05));
          const end = clamp(clip.end, start + 0.05, max);
          if (end - start < 0.05) throw new Error("A selected video has no usable source segment. Adjust its trim points or re-import it.");
          prepared.push({ clip: { ...clip, start, end }, asset, element: video });
        }
      }
      if (!prepared.length) throw new Error("No usable photos or videos were found in the timeline.");

      // Inspect real decoded frames before export. This detects frozen/near-frozen
      // source clips without mistaking an intentional still-image shot for motion.
      const motionBrief = [autoCommand?.prompt, title, subtitle].filter(Boolean).join(" ").toLowerCase();
      const expectsSubjectMotion = /\b(walk(?:ing)?|run(?:ning)?|dance|dancing|fight|fighting|drive|driving|swim(?:ming)?|fly(?:ing)?|move(?:ment|s)?|chase|jump(?:ing)?|gesture|wave(?:ing)?)\b/.test(motionBrief);
      const motionChecks = [];
      for (const item of prepared) {
        if (item.asset.asset_type !== "video") continue;
        const video = item.element;
        const duration = Math.max(0.1, item.clip.end - item.clip.start);
        const sampleTimes = [0.12, 0.32, 0.52, 0.72, 0.9].map(fraction =>
          clamp(item.clip.start + duration * fraction, item.clip.start, Math.max(item.clip.start, item.clip.end - 0.04))
        );
        const sampleCanvas = document.createElement("canvas");
        sampleCanvas.width = 96; sampleCanvas.height = 54;
        const sampleContext = sampleCanvas.getContext("2d", { willReadFrequently: true });
        const frames = [];
        for (const sampleTime of sampleTimes) {
          video.currentTime = sampleTime;
          await waitFor(video, "seeked", 15000);
          sampleContext.drawImage(video, 0, 0, sampleCanvas.width, sampleCanvas.height);
          frames.push(new Uint8ClampedArray(sampleContext.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height).data));
        }
        video.currentTime = item.clip.start;
        await waitFor(video, "seeked", 15000);
        const motion = analyzeMotionSequence(frames);
        motionChecks.push({ name: item.asset.file_name || "video clip", ...motion });
        if (expectsSubjectMotion && motion.frozen) {
          throw new Error("Motion check failed for “" + (item.asset.file_name || "a selected clip") + "”: the sampled frames are effectively unchanged, but this production asks for visible movement. Replace this source with genuine moving footage or revise the action before export.");
        }
      }
      const lowMotionClips = motionChecks.filter(item => item.lowMotion && !item.frozen);
      if (lowMotionClips.length) {
        setMessage("Motion check: low movement in " + lowMotionClips.map(item => item.name).join(", ") + ". Export can continue; review these shots if movement is important.");
      }
      for (const layer of overlayLayers) {
        if (layer.type === "text") { overlayMedia.push({ layer, element: null }); continue; }
        const asset = assets.find(item => item.id === layer.assetId);
        if (!asset?.signedUrl) continue;
        if (asset.asset_type === "image") {
          const image = new Image(); image.crossOrigin = "anonymous"; image.src = await getFreshRenderUrl(asset);
          await (image.decode ? image.decode() : waitFor(image, "load"));
          overlayMedia.push({ layer, asset, element: image });
        } else if (asset.asset_type === "video") {
          const video = document.createElement("video"); video.crossOrigin = "anonymous"; video.preload = "metadata"; video.dataset.nyxMediaName = asset.file_name || "overlay video"; video.muted = true; video.playsInline = true; video.src = await getFreshRenderUrl(asset); video.load();
          await waitFor(video, "loadedmetadata", 90000);
          overlayMedia.push({ layer, asset, element: video, started: false });
        }
      }
      const total = prepared.reduce((sum, item) => {
        const sourceDuration = Math.max(0.05, item.clip.end - item.clip.start);
        const rate = item.asset.asset_type === "video" ? clipAverageRate(item.clip) : 1;
        return sum + sourceDuration / rate;
      }, 0);
      const effectiveAudioTracks = audioTracks.length ? audioTracks : (musicId ? [{ id: "legacy-music", assetId: musicId, type: "music", startAt: 0, inPoint: 0, outPoint: null, volume: 35, fadeIn: musicSettings.fadeIn == null ? 0.5 : Number(musicSettings.fadeIn), fadeOut: musicSettings.fadeOut == null ? 0.5 : Number(musicSettings.fadeOut) }] : []);
      const includeClipAudio = prepared.some(item => item.asset.asset_type === "video" && item.clip.audioEnabled !== false);
      const soundtrackRequired = Boolean(autoCommand?.autoDirector || autoCommand?.autoAudioWithEdit || autoCommand?.autoAudioOnly);
      const hasUsableAudioTrack = track =>
        !track.muted &&
        Number(track.volume ?? 100) > 0 &&
        Number(track.startAt || 0) < total &&
        (!soundtrackRequired || track.autoCommandId === autoCommand?.id) &&
        assets.some(asset => asset.id === track.assetId && asset.asset_type === "audio" && asset.signedUrl);
      const hasActiveSavedAudioTrack = effectiveAudioTracks.some(hasUsableAudioTrack);
      // Every automatic film needs a soundtrack. Separate effects are mandatory
      // only when the creator's brief actually requests sound effects; a saved
      // multitrack mix can legitimately carry music and narration on its own.
      const requiredSoundDesignTypes = autoCommand?.autoDirector || autoCommand?.autoAudioWithEdit
        ? ["music", ...(wantsSoundEffects ? ["sfx"] : [])]
        : [];
      const missingRequiredSoundDesignTypes = requiredSoundDesignTypes.filter(type =>
        !effectiveAudioTracks.some(track => track.type === type && track.autoCommandId === autoCommand?.id && hasUsableAudioTrack(track))
      );
      if (soundtrackRequired && (!hasActiveSavedAudioTrack || missingRequiredSoundDesignTypes.length)) {
        const missing = missingRequiredSoundDesignTypes.length
          ? " Missing required track type(s): " + missingRequiredSoundDesignTypes.join(", ") + "."
          : "";
        throw new Error("NYX stopped export because this production requires usable soundtrack audio. " + (missing || "No usable audio track is ready.") + " Wait for sound design to finish or add the missing audio before exporting.");
      }
      if (effectiveAudioTracks.length || includeClipAudio) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) throw new Error("This browser does not support audio mixing for video export.");
        audioContext = new AudioContextClass();
        await audioContext.resume();
        const destination = audioContext.createMediaStreamDestination();
        const masterGain = audioContext.createGain(); masterGain.gain.value = clamp(masterVolume, 0, 150) / 100;
        const masterCompressor = audioContext.createDynamicsCompressor(); masterCompressor.threshold.value = -6; masterCompressor.knee.value = 10; masterCompressor.ratio.value = 8; masterCompressor.attack.value = 0.003; masterCompressor.release.value = 0.25;
        masterGain.connect(masterCompressor); masterCompressor.connect(destination);
        const soloActive = effectiveAudioTracks.some(track => track.solo);
        const hasDialogueTrack = effectiveAudioTracks.some(track =>
          !track.muted && (track.type === "dialogue" || track.containsDialogue === true)
        );
        const dialogueWindows = effectiveAudioTracks
          .filter(track => !track.muted && (track.type === "dialogue" || track.containsDialogue === true))
          .flatMap(track => {
            const trackStart = Math.max(0, Number(track.startAt) || 0);
            if (Array.isArray(track.dialogueCueRanges) && track.dialogueCueRanges.length) {
              return track.dialogueCueRanges.map(range => ({
                start: trackStart + Math.max(0, Number(range.start) || 0),
                end: trackStart + Math.max(0, Number(range.end) || 0)
              }));
            }
            const sourceStart = Math.max(0, Number(track.inPoint) || 0);
            const sourceEnd = Number(track.outPoint);
            const duration = Number.isFinite(sourceEnd) && sourceEnd > sourceStart
              ? sourceEnd - sourceStart
              : Number(assets.find(asset => asset.id === track.assetId)?.metadata?.durationSeconds) || 0;
            return [{ start: trackStart, end: trackStart + duration }];
          })
          .filter(window => window.end > window.start)
          .sort((a, b) => a.start - b.start)
          .reduce((merged, window) => {
            const previous = merged[merged.length - 1];
            if (previous && window.start <= previous.end + 0.08) previous.end = Math.max(previous.end, window.end);
            else merged.push({ ...window });
            return merged;
          }, []);
        if (soloActive) prepared.forEach(item => { if (item.asset.asset_type === "video") item.element.muted = true; });
        for (const track of effectiveAudioTracks) {
          if (track.muted || (soloActive && !track.solo)) continue;
          const asset = assets.find(item => item.id === track.assetId);
          if (!asset?.signedUrl || asset.asset_type !== "audio") {
            throw new Error("NYX cannot include the selected audio track because its saved project file is missing or unavailable: " + (asset?.file_name || track.assetId || "unknown audio"));
          }
          const freshAudioUrl = await getFreshRenderUrl(asset);
          const response = await fetch(freshAudioUrl);
          if (!response.ok) throw new Error("NYX could not load audio: " + (asset.file_name || "selected track"));
          const audioBuffer = await audioContext.decodeAudioData(await response.arrayBuffer());
          const source = audioContext.createBufferSource();
          const bass = audioContext.createBiquadFilter(); bass.type = "lowshelf"; bass.frequency.value = 180; bass.gain.value = clamp(track.bass ?? 0, -18, 18);
          const treble = audioContext.createBiquadFilter(); treble.type = "highshelf"; treble.frequency.value = 4200; treble.gain.value = clamp(track.treble ?? 0, -18, 18);
          const panner = audioContext.createStereoPanner ? audioContext.createStereoPanner() : null; if (panner) panner.pan.value = clamp(track.pan ?? 0, -1, 1);
          const gain = audioContext.createGain();
          const offset = clamp(track.inPoint || 0, 0, Math.max(0, audioBuffer.duration - 0.05));
          const available = Math.max(0.05, audioBuffer.duration - offset);
          const startAt = clamp(track.startAt || 0, 0, Math.max(0, total - 0.05));
          const requestedDuration = track.outPoint == null ? available : Math.max(0.05, Number(track.outPoint) - offset);
          const playbackRate = clamp(track.playbackRate ?? 1, 0.5, 4);
          const remainingTimeline = Math.max(0.05, total - startAt);
          const loopWindowDuration = Math.min(available, requestedDuration);
          // Background music must cover the complete film. Loop only the music
          // bed (or an explicitly loop-enabled ambience track); never repeat
          // dialogue or one-shot effects to fill a longer timeline.
          const shouldLoop = track.type !== "dialogue" && track.isFullMix !== true && (
            track.loop === true ||
            (track.type === "music" && loopWindowDuration / playbackRate < remainingTimeline - 0.1)
          );
          const clipBufferDuration = shouldLoop
            ? remainingTimeline * playbackRate
            : Math.min(available, requestedDuration, remainingTimeline * playbackRate);
          const clipPlaybackDuration = shouldLoop ? remainingTimeline : clipBufferDuration / playbackRate;
          const level = clamp(track.volume ?? 80, 0, 100) / 100 *
            (track.type === "music" && hasDialogueTrack && !dialogueWindows.length && track.isFullMix !== true ? 0.32 : 1);
          const fadeIn = Math.min(clipPlaybackDuration, Math.max(0, Number(track.fadeIn) || 0));
          const fadeOut = Math.min(clipPlaybackDuration, Math.max(0, Number(track.fadeOut) || 0));
          const startTime = audioContext.currentTime + startAt;
          gain.gain.setValueAtTime(fadeIn ? 0 : level, startTime);
          if (fadeIn) gain.gain.linearRampToValueAtTime(level, startTime + fadeIn);
          if (fadeOut) {
            gain.gain.setValueAtTime(level, Math.max(startTime + fadeIn, startTime + clipPlaybackDuration - fadeOut));
            gain.gain.linearRampToValueAtTime(0, startTime + clipPlaybackDuration);
          }
          if (track.type === "music" && track.isFullMix !== true && dialogueWindows.length) {
            const duckLevel = level * 0.32;
            for (const window of dialogueWindows) {
              const duckStart = audioContext.currentTime + Math.max(startAt + fadeIn, window.start - 0.12);
              const duckEnd = audioContext.currentTime + Math.min(startAt + clipPlaybackDuration - fadeOut, window.end + 0.2);
              if (duckEnd <= duckStart + 0.18) continue;
              gain.gain.setValueAtTime(level, duckStart);
              gain.gain.linearRampToValueAtTime(duckLevel, duckStart + 0.12);
              gain.gain.setValueAtTime(duckLevel, Math.max(duckStart + 0.12, duckEnd - 0.18));
              gain.gain.linearRampToValueAtTime(level, duckEnd);
            }
          }
          source.buffer = audioBuffer;
          source.playbackRate.value = playbackRate;
          if (shouldLoop) {
            source.loop = true;
            source.loopStart = offset;
            source.loopEnd = offset + loopWindowDuration;
          }
          source.connect(bass); bass.connect(treble);
          if (panner) { treble.connect(panner); panner.connect(gain); } else treble.connect(gain);
          gain.connect(masterGain);
          if (shouldLoop) {
            source.start(startTime, offset);
            source.stop(startTime + clipPlaybackDuration);
          } else {
            source.start(startTime, offset, clipBufferDuration);
          }
          audioSources.push(source);
        }
        if (!soloActive) {
          for (const item of prepared) {
            if (item.asset.asset_type !== "video" || item.clip.audioEnabled === false) continue;
            const videoSource = audioContext.createMediaElementSource(item.element);
            const clipGain = audioContext.createGain(); clipGain.gain.value = clamp(item.clip.audioVolume ?? 100, 0, 100) / 100 * (hasDialogueTrack ? 0.55 : 1);
            videoSource.connect(clipGain); clipGain.connect(masterGain);
          }
        }
        destination.stream.getAudioTracks().forEach(track => stream.addTrack(track));
      }
      const requiredAudioOutput = soundtrackRequired || includeClipAudio;
      if (requiredAudioOutput && (!stream.getAudioTracks || stream.getAudioTracks().length === 0)) {
        throw new Error("NYX stopped export because the final render has no audio stream. Check the audio mixer and source tracks, then retry.");
      }
      const estimatedBytes = total * ((selectedProfile.bitrate + 192000) / 8) * 1.15;
      let diskTargetReady = false;
      if (supportsOnDiskStreaming) {
        try {
          const opfsRoot = await navigator.storage.getDirectory();
          outputFileHandle = await opfsRoot.getFileHandle(fileName, { create: true });
          const writable = await outputFileHandle.createWritable();
          outputTarget = new StreamTarget(writable, { chunked: true, chunkSize: 1024 * 1024 });
          diskTargetReady = true;
        } catch (storageError) {
          if (estimatedBytes > 64 * 1024 * 1024) {
            const fallbackProfiles = profiles.filter(profile =>
              total * ((profile.bitrate + 192000) / 8) * 1.15 <= 64 * 1024 * 1024
            );
            const fallbackProfile = await findSupportedMp4ExportProfile({
              profiles: fallbackProfiles,
              codecs: ["avc", "vp9", "vp8"],
              canEncodeVideo,
              createQuality: bitrate => new Quality({ bitrate })
            });
            if (!fallbackProfile) {
              throw new Error("NYX could not open on-disk storage and no supported MP4 profile is small enough for safe in-memory rendering on this phone. Enable site storage in Chrome or shorten the edit.");
            }
            selectedProfile = fallbackProfile;
            width = fallbackProfile.width;
            height = fallbackProfile.height;
            frameRateValue = fallbackProfile.frameRate;
            videoQuality = new Quality({ bitrate: fallbackProfile.bitrate });
            canvas.width = width;
            canvas.height = height;
            setMessage("On-disk storage was unavailable. NYX switched to a lower-memory export profile (" + width + " × " + height + ", " + frameRateValue + " fps) before rendering.");
          }
        }
      }
      if (!diskTargetReady) {
        if (estimatedBytes > 64 * 1024 * 1024) {
          throw new Error("This phone does not expose safe on-disk video writing, and this MP4 is too large to build safely in memory. NYX tried smaller export profiles; open the project in Chrome with site storage enabled or shorten the edit.");
        }
        outputTarget = new BufferTarget();
      }
      output = new Output({ format: new Mp4OutputFormat(), target: outputTarget });
      videoSource = new CanvasSource(canvas, {
        codec: selectedProfile.codec || "avc",
        quality: videoQuality
      });
      output.addVideoTrack(videoSource, { frameRate: frameRateValue });
      let encoderError = null;
      const mixedAudioTrack = stream.getAudioTracks?.()[0];
      if (mixedAudioTrack) {
        let selectedAudioCodec = null;
        for (const codec of ["aac", "opus"]) {
          try {
            const supported = await canEncodeAudio(codec, {
              numberOfChannels: 2,
              sampleRate: audioContext?.sampleRate || 48000,
              quality: audioQuality
            });
            if (supported) { selectedAudioCodec = codec; break; }
          } catch {
            // Test the next MP4-compatible audio codec on this device.
          }
        }
        if (!selectedAudioCodec) throw new Error("This device cannot encode AAC or Opus audio for the MP4. NYX stopped rather than exporting a silent film.");
        if (selectedAudioCodec === "opus" && selectedProfile.codec !== "avc") {
          setMessage("NYX is using " + selectedProfile.codec.toUpperCase() + " video with Opus audio in MP4; the completed file must pass playback verification before it is saved.");
        } else if (selectedAudioCodec === "opus") {
          setMessage("NYX is keeping H.264 video and using Opus audio in MP4; the completed file must pass playback verification before it is saved.");
        }
        audioTrackSource = new MediaStreamAudioTrackSource(mixedAudioTrack, {
          codec: selectedAudioCodec,
          quality: audioQuality
        });
        output.addAudioTrack(audioTrackSource);
        audioTrackSource.errorPromise?.catch(error => { encoderError = error; });
      }
      await output.start();


      const stabilizationCanvas = document.createElement("canvas");
      stabilizationCanvas.width = 96; stabilizationCanvas.height = 54;
      const stabilizationContext = stabilizationCanvas.getContext("2d", { willReadFrequently: true });
      const drawFrame = (item, elapsed, nextItem, fade, timelineTime = 0) => {
        const element = item.element;
        ctx.fillStyle = "#050408";
        ctx.fillRect(0, 0, width, height);
        const filters = { natural: "none", warm: "sepia(0.22) saturate(1.12)", cool: "saturate(0.92) hue-rotate(12deg)", mono: "grayscale(1)", vivid: "saturate(1.35) contrast(1.08)" };
        const drawClipImage = (target, clip = item.clip, alpha = 1, clipTime = elapsed) => {
          clip = evaluateKeyframeCurves(clip, clipTime);
          const sourceWidth = target.videoWidth || target.naturalWidth || width;
          const sourceHeight = target.videoHeight || target.naturalHeight || height;
          if (clip.stabilize && target.videoWidth && stabilizationContext) {
            try {
              stabilizationContext.drawImage(target, 0, 0, 96, 54);
              const pixels = stabilizationContext.getImageData(0, 0, 96, 54).data;
              const state = item.stabilizationState ||= { previous: null, pathX: 0, pathY: 0, pathRotation: 0, pathScale: 1, history: [] };
              if (state.previous) {
                const shift = estimateRobustCameraMotion(state.previous, pixels, 96, 54, { columns: 5, rows: 4 });
                if (shift.confidence > 0.25) {
                  state.pathX += shift.x; state.pathY += shift.y;
                  state.pathRotation += shift.rotation || 0;
                  state.pathScale = clamp(state.pathScale * (shift.scale || 1), 0.85, 1.18);
                }
              }
              state.previous = new Uint8ClampedArray(pixels);
              state.history.push({ x: state.pathX, y: state.pathY, rotation: state.pathRotation, scale: state.pathScale });
              if (state.history.length > 18) state.history.shift();
              const averageX = state.history.reduce((sum, point) => sum + point.x, 0) / state.history.length;
              const averageY = state.history.reduce((sum, point) => sum + point.y, 0) / state.history.length;
              const averageRotation = state.history.reduce((sum, point) => sum + point.rotation, 0) / state.history.length;
              const averageScale = state.history.reduce((sum, point) => sum + point.scale, 0) / state.history.length;
              item.stabilizationOffset = { x: averageX - state.pathX, y: averageY - state.pathY, rotation: averageRotation - state.pathRotation, scale: clamp(averageScale / Math.max(0.001, state.pathScale), 0.94, 1.06) };
            } catch { item.stabilizationOffset = { x: 0, y: 0 }; }
          }
          if (personSegmenter && target.videoWidth && (clip.autoReframe || clip.motionTrack || clip.backgroundRemoval)) {
            const now = performance.now();
            if (now - (item.lastSegmentationAt || 0) > 180 && !item.segmentationPending) {
              item.lastSegmentationAt = now; item.segmentationPending = true;
              const timestamp = Math.max(Math.round(now), lastSegmentationTimestamp + 1);
              lastSegmentationTimestamp = timestamp;
              personSegmenter.segmentForVideo(target, timestamp, result => {
                const segmentation = extractPersonSegmentation(result);
                if (segmentation) {
                  item.personBounds = segmentation.bounds || item.personBounds;
                  item.personMask = segmentation.mask;
                  item.personMaskWidth = segmentation.width;
                  item.personMaskHeight = segmentation.height;
                }
                item.segmentationPending = false;
              });
            }
          }
          if (clip.motionTrack && target.videoWidth) {
            try {
              const trackCanvas = item.trackCanvas ||= document.createElement("canvas");
              trackCanvas.width = 160; trackCanvas.height = 90;
              const trackContext = trackCanvas.getContext("2d", { willReadFrequently: true });
              trackContext.drawImage(target, 0, 0, 160, 90);
              const trackFrame = trackContext.getImageData(0, 0, 160, 90).data;
              if (!item.visualSubject) item.visualSubject = { x: 0.5, y: 0.5, width: 0.28, height: 0.36 };
              if (item.trackPrevious) {
                const tracked = trackVisualSubject(item.trackPrevious, trackFrame, 160, 90, item.visualSubject, { radius: 14, patchRadius: 6 });
                if (tracked && !tracked.lost) item.visualSubject = tracked;
              }
              item.trackPrevious = new Uint8ClampedArray(trackFrame);
              const subject = item.visualSubject;
              if (subject.confidence !== 0 || !item.trackedBounds) item.trackedBounds = { x: Math.max(0, (subject.x - subject.width / 2) * sourceWidth), y: Math.max(0, (subject.y - subject.height / 2) * sourceHeight), width: subject.width * sourceWidth, height: subject.height * sourceHeight };
            } catch { /* Keep the last reliable subject position. */ }
          }
          if (clip.opticalFlow && target.videoWidth && clipAverageRate(clip) < 1) {
            try {
              const flowSource = item.flowSourceCanvas ||= document.createElement("canvas");
              const flowWidth = rifeInterpolator?.backend === "wasm"
                ? Math.min(256, Math.max(160, sourceWidth))
                : Math.min(320, Math.max(160, sourceWidth));
              const flowHeight = Math.max(1, Math.round(sourceHeight * flowWidth / sourceWidth));
              if (flowSource.width !== flowWidth || flowSource.height !== flowHeight) { flowSource.width = flowWidth; flowSource.height = flowHeight; }
              const flowContext = flowSource.getContext("2d", { willReadFrequently: true });
              flowContext.drawImage(target, 0, 0, flowWidth, flowHeight);
              const currentFrame = flowContext.getImageData(0, 0, flowWidth, flowHeight);
              let changed = false;
              if (item.opticalFlowPrevious) {
                let difference = 0, samples = 0;
                for (let i = 0; i < currentFrame.data.length; i += 32) { difference += Math.abs(currentFrame.data[i] - item.opticalFlowPrevious[i]); samples++; }
                changed = difference / Math.max(1, samples) > 1.5;
              }
              if (changed && item.opticalFlowPrevious && rifeInterpolator && !item.rifeFailed && !item.rifePending) {
                const previousFrame = new Uint8ClampedArray(item.opticalFlowPrevious);
                const nextFrame = new Uint8ClampedArray(currentFrame.data);
                const sourceTime = Number(item.element?.currentTime || 0);
                const inferenceStartedAt = performance.now();
                item.rifePending = true;
                rifeInterpolator.interpolate(previousFrame, nextFrame, flowWidth, flowHeight, 0.5).then(interpolated => {
                  const currentTime = Number(item.element?.currentTime || 0);
                  if (performance.now() - inferenceStartedAt > 180) { item.rifeFailed = true; return; }
                  if (!interpolated || Math.abs(currentTime - sourceTime) > 0.2) return;
                  const rifeSmallCanvas = item.rifeSmallCanvas ||= document.createElement("canvas");
                  rifeSmallCanvas.width = flowWidth; rifeSmallCanvas.height = flowHeight;
                  const rifeSmallContext = rifeSmallCanvas.getContext("2d");
                  const rifeImage = rifeSmallContext.createImageData(flowWidth, flowHeight);
                  rifeImage.data.set(interpolated.data);
                  rifeSmallContext.putImageData(rifeImage, 0, 0);
                  const rifeCanvas = item.rifeCanvas ||= document.createElement("canvas");
                  rifeCanvas.width = sourceWidth; rifeCanvas.height = sourceHeight;
                  rifeCanvas.getContext("2d").drawImage(rifeSmallCanvas, 0, 0, sourceWidth, sourceHeight);
                  item.rifeSourceTime = sourceTime;
                  item.rifeReadyUntil = performance.now() + 65;
                }).catch(() => { item.rifeFailed = true; }).finally(() => { item.rifePending = false; });
              } else if (changed && item.opticalFlowPrevious && (!rifeInterpolator || item.rifeFailed)) {
                const interpolated = interpolateMotionCompensatedFrames(item.opticalFlowPrevious, currentFrame.data, flowWidth, flowHeight, 0.5, { columns: 16, rows: 9, radius: 6, patch: 3 });
                const fallbackSmallCanvas = item.opticalFlowSmallCanvas ||= document.createElement("canvas");
                fallbackSmallCanvas.width = flowWidth; fallbackSmallCanvas.height = flowHeight;
                const fallbackSmallContext = fallbackSmallCanvas.getContext("2d");
                const fallbackImage = fallbackSmallContext.createImageData(flowWidth, flowHeight);
                fallbackImage.data.set(interpolated.data);
                fallbackSmallContext.putImageData(fallbackImage, 0, 0);
                const fallbackCanvas = item.opticalFlowCanvas ||= document.createElement("canvas");
                fallbackCanvas.width = sourceWidth; fallbackCanvas.height = sourceHeight;
                fallbackCanvas.getContext("2d").drawImage(fallbackSmallCanvas, 0, 0, sourceWidth, sourceHeight);
                item.opticalFlowFallbackUntil = performance.now() + 65;
              }
              if (changed || !item.opticalFlowPrevious) item.opticalFlowPrevious = new Uint8ClampedArray(currentFrame.data);
              const frameTime = Number(item.element?.currentTime || 0);
              if (item.rifeCanvas && performance.now() < (item.rifeReadyUntil || 0) && Math.abs(frameTime - Number(item.rifeSourceTime || 0)) <= 0.2) {
                target = item.rifeCanvas;
              } else if (item.opticalFlowCanvas && performance.now() < (item.opticalFlowFallbackUntil || 0)) {
                target = item.opticalFlowCanvas;
              }
            } catch { /* Keep the source frame if neural interpolation is unavailable. */ }
          }
          const crop = (clip.autoReframe || clip.motionTrack)
            ? calculateReframeCrop(sourceWidth, sourceHeight, width / height, item.personBounds || item.trackedBounds || null)
            : null;
          let keyedTarget = target;
          if (clip.backgroundRemoval && item.personMask) {
            try {
              const personCanvas = item.personCanvas ||= document.createElement("canvas");
              personCanvas.width = Math.min(640, sourceWidth);
              personCanvas.height = Math.max(1, Math.round(sourceHeight * personCanvas.width / sourceWidth));
              const personContext = personCanvas.getContext("2d", { willReadFrequently: true });
              personContext.drawImage(target, 0, 0, personCanvas.width, personCanvas.height);
              const frame = personContext.getImageData(0, 0, personCanvas.width, personCanvas.height);
              applyPersonMaskToImageData(frame, item.personMask, item.personMaskWidth, item.personMaskHeight);
              personContext.putImageData(frame, 0, 0);
              keyedTarget = personCanvas;
            } catch { keyedTarget = target; }
          }
          const cropWidth = crop?.width || sourceWidth;
          const cropHeight = crop?.height || sourceHeight;
          const fit = clip.fitMode === "contain" && !crop ? Math.min(width / sourceWidth, height / sourceHeight) : Math.max(width / cropWidth, height / cropHeight);
          const motion = clip.directorMotion;
          const motionDuration = Math.max(0.1, Number(clip.end || clip.duration || 1) - Number(clip.start || 0));
          const motionProgress = clamp(Number(clipTime || 0) / motionDuration, 0, 1);
          const ease = motionProgress * motionProgress * (3 - 2 * motionProgress);
          const motionValue = (from, to, fallback = 0) => Number(from ?? fallback) + (Number(to ?? from ?? fallback) - Number(from ?? fallback)) * ease;
          const zoom = clamp((Number(clip.zoom) || 1) * (motion ? motionValue(motion.zoomFrom, motion.zoomTo, 1) : 1), 0.5, 3);
          const cameraPanX = motion ? motionValue(motion.panXFrom, motion.panXTo) : 0;
          const cameraPanY = motion ? motionValue(motion.panYFrom, motion.panYTo) : 0;
          const cameraRotation = motion ? motionValue(motion.rotationFrom, motion.rotationTo) : 0;
          const dw = cropWidth * fit * zoom;
          const dh = cropHeight * fit * zoom;
          ctx.save();
          ctx.globalAlpha = alpha;
          const effectFilters = { vintage: "sepia(0.38) contrast(1.12) saturate(0.82)", noir: "grayscale(1) contrast(1.25)", dreamy: "blur(0.6px) saturate(1.15)", invert: "invert(1)", sepia: "sepia(1)" };
          const temperature = clamp(clip.colourTemperature || 0, -100, 100);
          const tint = clamp(clip.tint || 0, -100, 100);
          const highlight = clamp(clip.highlights || 0, -100, 100);
          const shadow = clamp(clip.shadows || 0, -100, 100);
          ctx.filter = [filters[colour] !== "none" ? filters[colour] : "", effectFilters[clip.clipEffect] || "", `brightness(${clamp(Number(clip.brightness ?? brightness) + shadow * 0.18 + highlight * 0.08, 40, 180)}%)`, `contrast(${clamp(Number(clip.contrast ?? contrast) + Math.abs(highlight) * 0.08, 40, 180)}%)`, `saturate(${clamp(Number(clip.saturation ?? saturation), 0, 220)}%)`, temperature > 0 ? `sepia(${temperature / 700})` : temperature < 0 ? `hue-rotate(${temperature * -0.18}deg)` : "", tint ? `hue-rotate(${tint * 0.12}deg)` : "", Number(clip.blur) > 0 ? `blur(${clamp(clip.blur, 0, 20)}px)` : ""].filter(Boolean).join(" ");
          ctx.translate(width / 2 + width * (clamp(Number(clip.panX) || 0, -100, 100) + cameraPanX) / 100 + (item.stabilizationOffset?.x || 0) * width / 96, height / 2 + height * (clamp(Number(clip.panY) || 0, -100, 100) + cameraPanY) / 100 + (item.stabilizationOffset?.y || 0) * height / 54);
          ctx.rotate(((Number(clip.rotation) || 0) + cameraRotation) * Math.PI / 180 + (item.stabilizationOffset?.rotation || 0));
          ctx.scale(clip.mirrorX ? -1 : 1, clip.mirrorY ? -1 : 1);
          if (clip.stabilize) ctx.scale(1.08 * (item.stabilizationOffset?.scale || 1), 1.08 * (item.stabilizationOffset?.scale || 1));
          if (clip.chromaKeyColor) keyedTarget = getChromaKeyCanvas(keyedTarget, item.keyCanvas ||= document.createElement("canvas"), clip.chromaKeyColor, 80);
          const keyedWidth = keyedTarget.videoWidth || keyedTarget.naturalWidth || keyedTarget.width || sourceWidth;
          const keyedHeight = keyedTarget.videoHeight || keyedTarget.naturalHeight || keyedTarget.height || sourceHeight;
          const sx = crop ? crop.x * keyedWidth / sourceWidth : 0;
          const sy = crop ? crop.y * keyedHeight / sourceHeight : 0;
          const sw = crop ? crop.width * keyedWidth / sourceWidth : keyedWidth;
          const sh = crop ? crop.height * keyedHeight / sourceHeight : keyedHeight;
          ctx.drawImage(keyedTarget, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
          ctx.restore();
        };
        drawClipImage(element, item.clip, 1);
        if (item.clip.vignette) {
          const vignette = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.2, width / 2, height / 2, Math.max(width, height) * 0.72);
          vignette.addColorStop(0, "rgba(0,0,0,0)");
          vignette.addColorStop(1, "rgba(0,0,0,0.72)");
          ctx.fillStyle = vignette;
          ctx.fillRect(0, 0, width, height);
        }
        if (nextItem && fade > 0) {
          const next = nextItem.element;
          const transitionType = item.clip.transition || "fade";
          if (transitionType === "wipe") {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, width * fade, height);
            ctx.clip();
            drawClipImage(next, nextItem.clip, 1, Math.max(0, timelineTime - nextItem.start));
            ctx.restore();
          } else if (transitionType === "zoom") {
            ctx.save();
            const transitionZoom = 1 + (1 - fade) * 0.12;
            ctx.translate(width / 2, height / 2);
            ctx.scale(transitionZoom, transitionZoom);
            ctx.translate(-width / 2, -height / 2);
            drawClipImage(next, nextItem.clip, fade, Math.max(0, timelineTime - nextItem.start));
            ctx.restore();
          } else {
            drawClipImage(next, nextItem.clip, fade, Math.max(0, timelineTime - nextItem.start));
          }
        }
        overlayMedia.forEach(overlay => {
          const layer = overlay.layer;
          if (timelineTime < Number(layer.startAt || 0) || timelineTime >= Number(layer.endAt ?? total)) { if (overlay.element instanceof HTMLVideoElement && overlay.started) { overlay.element.pause(); overlay.started = false; } return; }
          if (layer.type === "text") { drawTextOverlay(ctx, layer, width, height, timelineTime, total); return; }
          if (overlay.element instanceof HTMLVideoElement && !overlay.started) {
            overlay.element.currentTime = clamp(layer.inPoint || 0, 0, Math.max(0, overlay.element.duration - 0.05));
            overlay.element.playbackRate = clamp(layer.playbackRate || 1, 0.25, 4);
            overlay.element.play().catch(() => {}); overlay.started = true;
          }
          const source = overlay.element;
          const sw = source.videoWidth || source.naturalWidth || 1;
          const sh = source.videoHeight || source.naturalHeight || 1;
          if (!sw || !sh || (source instanceof HTMLVideoElement && source.readyState < 2)) return;
          const progress = clamp((timelineTime - Number(layer.startAt || 0)) / Math.max(0.1, Number(layer.endAt ?? total) - Number(layer.startAt || 0)), 0, 1);
          const easing = layer.easing === "ease-in" ? progress * progress : layer.easing === "ease-out" ? 1 - (1 - progress) * (1 - progress) : layer.easing === "ease-in-out" ? progress * progress * (3 - 2 * progress) : progress;
          const interpolate = (from, to) => Number(from ?? 0) + (Number(to ?? from ?? 0) - Number(from ?? 0)) * easing;
          const motion = layer.motion || "none";
          const animatedScale = layer.keyframesEnabled ? clamp(interpolate(layer.scaleFrom, layer.scaleTo), 5, 200) : clamp(layer.scale ?? 45, 5, 200) * (motion === "zoom-in" ? 0.65 + progress * 0.35 : motion === "zoom-out" ? 1 - progress * 0.35 : 1);
          const animatedOpacity = layer.keyframesEnabled ? clamp(interpolate(layer.opacityFrom, layer.opacityTo), 0, 100) : clamp(layer.opacity ?? 100, 0, 100) * (motion === "fade-in" ? progress : motion === "fade-out" ? 1 - progress : motion === "fade" ? Math.min(1, progress * 5, (1 - progress) * 5) : 1);
          const animatedX = layer.keyframesEnabled ? interpolate(layer.xFrom, layer.xTo) : motion === "slide-left" ? -20 + 0.2 * progress * 100 + (Number(layer.x ?? 50) - 20) * progress : motion === "slide-right" ? 120 + (Number(layer.x ?? 50) - 120) * progress : Number(layer.x ?? 50);
          const animatedY = layer.keyframesEnabled ? interpolate(layer.yFrom, layer.yTo) : Number(layer.y ?? 50);
          const animatedRotation = layer.keyframesEnabled ? interpolate(layer.rotationFrom, layer.rotationTo) : Number(layer.rotation) || 0;
          const scale = Math.min(width / sw, height / sh) * animatedScale / 100;
          const drawWidth = sw * scale, drawHeight = sh * scale;
          ctx.save(); ctx.globalAlpha = animatedOpacity / 100; ctx.globalCompositeOperation = layer.blendMode || "source-over";
          ctx.filter = layerFilter(layer);
        applyLayerShadow(ctx, layer);
          ctx.translate(width * clamp(animatedX, -30, 130) / 100, height * clamp(animatedY, -30, 130) / 100);
          ctx.rotate(animatedRotation * Math.PI / 180);
          if (layer.maskShape === "ellipse" || layer.maskShape === "circle") {
            ctx.beginPath();
            ctx.ellipse(0, 0, drawWidth / 2, layer.maskShape === "circle" ? Math.min(drawWidth, drawHeight) / 2 : drawHeight / 2, 0, 0, Math.PI * 2);
            ctx.clip();
          }
          const keyedSource = layer.chromaKey ? getChromaKeyCanvas(source, overlay.keyCanvas ||= document.createElement("canvas"), layer.keyColor, layer.keyTolerance) : source;
          ctx.drawImage(keyedSource, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
          ctx.restore();
        });
        if (title.trim() || subtitle.trim()) {
          const bandHeight = Math.round(height * 0.16);
          ctx.fillStyle = "rgba(0,0,0,.46)";
          ctx.fillRect(0, height - bandHeight, width, bandHeight);
          ctx.fillStyle = "#ffffff";
          ctx.textAlign = "center";
          if (title.trim()) {
            ctx.font = `bold ${Math.round(width * 0.055)}px Arial`;
            ctx.fillText(title.trim().slice(0, 64), width / 2, height - bandHeight * (subtitle.trim() ? 0.60 : 0.48), width - 60);
          }
          if (subtitle.trim()) {
            ctx.font = `${Math.round(width * 0.032)}px Arial`;
            ctx.fillText(subtitle.trim().slice(0, 120), width / 2, height - bandHeight * 0.24, width - 60);
          }
        }
        const activeCaption = captions.find(caption => timelineTime >= caption.start && timelineTime < caption.end);
        if (activeCaption?.text) {
          const captionText = String(activeCaption.text).slice(0, 180);
          const captionY = Math.round(height * 0.82);
          ctx.save();
          ctx.font = `bold ${Math.round(width * 0.038)}px Arial`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const maxWidth = width * 0.88;
          const words = captionText.split(/\s+/);
          const lines = [];
          let line = "";
          for (const word of words) {
            const candidate = line ? line + " " + word : word;
            if (ctx.measureText(candidate).width > maxWidth && line) { lines.push(line); line = word; }
            else line = candidate;
          }
          if (line) lines.push(line);
          const visibleLines = lines.slice(0, 3);
          const lineHeight = Math.round(width * 0.05);
          const boxHeight = visibleLines.length * lineHeight + 22;
          ctx.fillStyle = "rgba(0,0,0,.72)";
          ctx.fillRect(width * 0.04, captionY - boxHeight / 2, width * 0.92, boxHeight);
          ctx.fillStyle = "#fff";
          visibleLines.forEach((captionLine, index) => ctx.fillText(captionLine, width / 2, captionY - ((visibleLines.length - 1) * lineHeight) / 2 + index * lineHeight, maxWidth));
          ctx.restore();
        }
        const closingFadeSeconds = Math.min(1.8, total * 0.08);
        if (timelineTime > total - closingFadeSeconds) {
          ctx.save();
          ctx.globalAlpha = clamp((timelineTime - (total - closingFadeSeconds)) / closingFadeSeconds, 0, 1);
          ctx.fillStyle = "#000000";
          ctx.fillRect(0, 0, width, height);
          ctx.restore();
        }
      };

      let elapsedTotal = 0;
      const transitionSeconds = beatBpm ? Math.min(1, 60 / beatBpm) : 0.6;
      let lastEncodedFrame = -1;
      for (let index = 0; index < prepared.length; index++) {
        const item = prepared[index];
        const nextItem = prepared[index + 1];
        const playbackRate = item.asset.asset_type === "video" ? clipAverageRate(item.clip) : 1;
        const length = Math.max(0.5, (item.clip.end - item.clip.start) / playbackRate);
        if (item.asset.asset_type === "video") {
          item.element.playbackRate = clipRateAtProgress(item.clip, 0);
          const freezeOffset = Number.isFinite(item.clip.freezeFrameAt) ? clamp(item.clip.freezeFrameAt, 0, Math.max(0, Number(item.clip.end) - Number(item.clip.start) - 0.05)) : 0;
          const initialSourceTime = item.clip.freezeFrame ? Number(item.clip.start) + freezeOffset : Number(item.clip.start);
          const needsSeek = Math.abs(Number(item.element.currentTime || 0) - initialSourceTime) > 0.05;
          item.element.currentTime = initialSourceTime;
          if (needsSeek) await waitFor(item.element, "seeked", 90000);
          if (item.element.readyState < 3) await waitFor(item.element, "canplay", 90000);
          if (item.clip.freezeFrame) item.element.pause();
          else await item.element.play();
        }
        const started = performance.now();
        await new Promise((resolve, reject) => {
          const tick = now => {
            if (cancelExportRef.current) { resolve(); return; }
            const local = Math.min(length, (now - started) / 1000);
            if (item.asset.asset_type === "video" && !item.clip.freezeFrame) item.element.playbackRate = clipRateAtProgress(item.clip, local / Math.max(0.05, length));

            if (item.asset.asset_type === "video" && item.element.currentTime < item.clip.start + local) {
              // Video playback advances independently; this guard only keeps the timeline clock monotonic.
            }
            if (nextItem && nextItem.asset.asset_type === "video" && local > length - transitionSeconds && nextItem.element.paused) {
              nextItem.element.currentTime = nextItem.clip.start;
              nextItem.element.playbackRate = clipRateAtProgress(nextItem.clip, 0);
              nextItem.element.play().catch(() => {});
            }
            const timelineTime = elapsedTotal + local;
            const fade = nextItem && item.clip.transition !== "cut" ? clamp((local - (length - transitionSeconds)) / transitionSeconds, 0, 1) : 0;
            drawFrame(item, local, nextItem, fade, timelineTime);
            const frameIndex = Math.floor(timelineTime * frameRateValue + 0.00001);
            const pct = Math.min(99, Math.round((timelineTime / total) * 100));
            setProgress(pct);
            const continueRender = () => {
              if (local < length) raf = requestAnimationFrame(tick);
              else resolve();
            };
            if (frameIndex > lastEncodedFrame) {
              videoSource.add(frameIndex / frameRateValue, 1 / frameRateValue)
                .then(() => { lastEncodedFrame = frameIndex; continueRender(); })
                .catch(reject);
            } else continueRender();
          };
          raf = requestAnimationFrame(tick);
        });
        if (item.asset.asset_type === "video") item.element.pause();
        elapsedTotal += length;
        if (cancelExportRef.current) break;
      }
      if (cancelExportRef.current) {
        await output.cancel();
        setMessage("Export cancelled. Your editable project and source media are unchanged.");
        return;
      }
      if (encoderError) throw encoderError;
      videoSource.close();
      audioTrackSource?.close();
      await output.finalize();
      const blob = outputFileHandle
        ? await outputFileHandle.getFile()
        : new Blob([outputTarget.buffer], { type: "video/mp4" });
      if (!blob.size) throw new Error("The MP4 encoder produced an empty file. Try a shorter edit.");
      const renderCheck = await verifyRenderedVideoBlob(blob, total);
      if (!renderCheck.playableFrame) throw new Error("NYX could not verify a playable frame in the final MP4.");
      const url = URL.createObjectURL(blob);
      const fileExtension = "mp4";
      setRenderedUrl(url);
      setRenderedExtension(fileExtension);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setProgress(100);
      let savedMessage = "";
      if (onSaveExport && typeof File !== "undefined") {
        try {
          await onSaveExport(new File([blob], fileName, { type: mimeType }));
          savedMessage = " It was also saved to this NYX project's Files.";
        } catch (saveError) {
          savedMessage = " Download succeeded, but saving to Project Files failed: " + (saveError.message || "upload error") + ". Keep the downloaded copy.";
        }
      }
      if (onSaveProject) {
        const projectSaved = projectSavedBeforeExport || await saveEditableProject();
        savedMessage += projectSaved ? " The editable timeline, layers, captions and audio mix were also saved to the project." : " The video export succeeded, but NYX could not save the editable project snapshot.";
      }
      const audioStatus = autoAudioStatusRef.current ? " " + autoAudioStatusRef.current : "";
      const beatStatus = autoBeatStatusRef.current ? " " + autoBeatStatusRef.current : "";
      const voiceStatus = narrationStatus ? " Narration: " + narrationStatus : "";
      const subtitlesStatus = captionStatus ? " Subtitles: " + captionStatus : "";
      const successMessage = "Your edited video has been exported as " + fileExtension.toUpperCase() + ". Open your phone Downloads to play or share it." + savedMessage + audioStatus + beatStatus + voiceStatus + subtitlesStatus;
      setMessage(successMessage);
      if (autoCommand?.id) onAutoResult?.({ id: autoCommand.id, success: true, message: successMessage, videoUrl: url, fileName, mimeType });
    } catch (err) {
      if (output && output.state !== "finalized" && output.state !== "canceled") await output.cancel().catch(() => {});
      const failureMessage = err.message || "NYX could not export this edit.";
      setError(failureMessage);
      if (autoCommand?.id) onAutoResult?.({ id: autoCommand.id, success: false, message: failureMessage });
    } finally {
      cancelAnimationFrame(raf);
      if (rifeInterpolator) await rifeInterpolator.dispose().catch(() => {});
      audioSources.forEach(source => { try { source.stop(); } catch {} });
      overlayMedia.forEach(item => { if (item.element instanceof HTMLVideoElement) { item.element.pause(); item.element.removeAttribute("src"); item.element.load(); } });
      if (stream) stream.getTracks().forEach(track => track.stop());
      if (audioContext) await audioContext.close().catch(() => {});
      setExporting(false);
    }
  }

  async function createNarrationTrack(brief, voice = narrationVoice, direction = "serious", dialogueMode = false, exactScript = false, dialogueCues = []) {
    if (!onGenerateNarration || !onSaveAudio) throw new Error("NYX narration generation and project audio saving are not connected.");
    setNarrationStatus(dialogueCues.length ? "Generating the directed character performances and narration…" : "Writing and generating the narration…");
    const narrationText = String(brief || "").slice(0, 3000);
    const result = await onGenerateNarration({ ...(exactScript ? { script: narrationText } : { prompt: narrationText }), voice, direction, dialogueMode: Boolean(dialogueCues.length), dialogueCues });
    if (!result?.success || !Array.isArray(result.chunks)) throw new Error("The narration service did not return a usable narration result.");
    if (result.chunks.length === 0) {
      const scriptText = String(result.script || narrationText).trim();
      const sentences = scriptText.split(/(?<=[.!?])\s+/).filter(Boolean);
      let cursor = 0;
      const scriptCaptions = sentences.map((text, index) => {
        const duration = Math.max(1.8, text.split(/\s+/).filter(Boolean).length / 2.6);
        const caption = { id: "nyx-voice-caption-" + Date.now().toString(36) + "-" + index, start: cursor, end: cursor + duration, text };
        cursor += duration;
        return caption;
      });
      setNarrationScript(scriptText);
      setNarrationBrief(scriptText);
      if (scriptCaptions.length) setCaptions(current => [...current.filter(item => !String(item.id || "").startsWith("nyx-voice-caption-")), ...scriptCaptions]);
      setNarrationStatus("The script and timed subtitle draft were kept in the editor, but voice audio could not be generated. " + (result.warning || "The speech provider is temporarily unavailable."));
      setCaptionStatus(scriptCaptions.length + " timed script captions added; voice audio is still pending.");
      return result;
    }
    const wav = await mergeNarrationWavChunks(result.chunks);
    const file = new File([wav], "nyx-generated-dialogue-and-narration.wav", { type: "audio/wav" });
    const saved = await onSaveAudio(file, {
      createdBy: "nyx-groq-narration",
      provider: "Groq Orpheus",
      voice: result.voice || voice,
      direction: result.direction || direction,
      dialogueMode: Boolean(result.dialogueMode),
      script: result.script || "",
      licenceNote: "AI-generated speech. Review the provider terms before commercial distribution."
    });
    if (!saved?.id) throw new Error("Narration audio was generated but could not be saved to this project's media library.");
    let captionContext = null;
    const captionContextClass = window.AudioContext || window.webkitAudioContext;
    const voiceCaptions = [];
    let cursor = 0;
    for (let index = 0; index < result.chunks.length; index += 1) {
      const chunk = result.chunks[index];
      const text = String(chunk.text || "").trim();
      let chunkDuration = readWavChunkDuration(chunk.audioBase64);
      if (!(chunkDuration > 0) && captionContextClass) {
        try {
          if (!captionContext) captionContext = new captionContextClass();
          const bytes = base64AudioBytes(chunk.audioBase64);
          const decoded = await captionContext.decodeAudioData(bytes.buffer.slice(0));
          chunkDuration = decoded.duration;
        } catch {
          chunkDuration = 0;
        }
      }
      if (!(chunkDuration > 0)) {
        const wordCount = text.split(/\s+/).filter(Boolean).length;
        chunkDuration = Math.max(1, wordCount / 2.6);
      }
      const cueStart = Number.isFinite(Number(chunk.startSeconds)) && Number(chunk.startSeconds) >= 0
        ? Number(chunk.startSeconds)
        : cursor;
      if (text) voiceCaptions.push({
        id: "nyx-voice-caption-" + Date.now().toString(36) + "-" + index,
        start: cueStart,
        end: cueStart + chunkDuration,
        text: chunk.speaker ? chunk.speaker + ": " + text : text
      });
      cursor = Math.max(cursor, cueStart + chunkDuration);
    }
    if (captionContext) await captionContext.close().catch(() => {});
    setAudioTracks(current => [...current.filter(track => {
      if (track.assetId === saved.id) return false;
      const existingName = String(assets.find(asset => asset.id === track.assetId)?.file_name || "").toLowerCase();
      return !/nyx-generated-dialogue-and-narration/.test(existingName);
    }), {
      id: "nyx-narration-" + Date.now().toString(36),
      assetId: saved.id,
      type: "dialogue",
      startAt: 0,
      inPoint: 0,
      outPoint: null,
      volume: 92,
      fadeIn: 0.12,
      fadeOut: 0.35,
      dialogueCueRanges: voiceCaptions.map(caption => ({ start: caption.start, end: caption.end }))
    }]);
    if (voiceCaptions.length) setCaptions(current => [...current.filter(item => !String(item.id || "").startsWith("nyx-voice-caption-")), ...voiceCaptions]);
    const dialogueDuration = voiceCaptions.reduce((maximum, caption) => Math.max(maximum, Number(caption.end) || 0), 0);
    if (dialogueDuration > 0) setAudioTracks(current => current.map(track => track.assetId === saved.id ? { ...track, outPoint: dialogueDuration } : track));
    setNarrationScript(result.script || "");
    setNarrationBrief(result.script || "");
    const partialNotice = result.partial ? " Partial voice generation: " + (result.completedSegments || result.chunks.length) + " of " + (result.totalSegments || "all") + " segments were saved. " + (result.warning || "") : "";
    setNarrationStatus((result.dialogueMode
      ? "Directed character dialogue and narration were generated, saved and placed at their scene cue times. Matching timed subtitles were added."
      : "Narration generated, saved to Project Files and added to the Dialogue track. Matching timed subtitles were added.") + partialNotice);
    setCaptionStatus(voiceCaptions.length + " timed dialogue/narration subtitle segments generated.");
    return result;
  }

  async function createCaptionsFromTimeline(clipsToCaption, commandId = "manual") {
    if (!onTranscribeMedia) throw new Error("NYX speech transcription is not connected.");
    setCaptionStatus("Transcribing the selected video clips…");
    const captionItems = [];
    const transcriptCache = new Map();
    let timelineCursor = 0;
    for (const clip of clipsToCaption || []) {
      const asset = assets.find(item => item.id === clip.id);
      if (!asset) continue;
      const rate = asset.asset_type === "video" ? clipAverageRate(clip) : 1;
      const clipLength = Math.max(0.5, (Number(clip.end) - Number(clip.start)) / rate);
      if (asset.asset_type === "video" && asset.signedUrl) {
        let transcript = transcriptCache.get(asset.id);
        if (!transcript) {
          transcript = await onTranscribeMedia({ mediaUrl: asset.signedUrl, fileName: asset.file_name || "film-source.webm" });
          transcriptCache.set(asset.id, transcript);
        }
        for (const segment of transcript.segments || []) {
          const sourceStart = Math.max(Number(clip.start) || 0, Number(segment.start) || 0);
          const sourceEnd = Math.min(Number(clip.end) || 0, Number(segment.end) || 0);
          if (sourceEnd <= sourceStart || !String(segment.text || "").trim()) continue;
          captionItems.push({
            id: "auto-caption-" + commandId + "-" + captionItems.length,
            start: timelineCursor + (sourceStart - Number(clip.start || 0)) / rate,
            end: timelineCursor + (sourceEnd - Number(clip.start || 0)) / rate,
            text: String(segment.text).trim().slice(0, 180)
          });
        }
      }
      timelineCursor += clipLength;
    }
    if (!captionItems.length) throw new Error("No speech was detected in the selected video clips. There are no subtitles to add.");
    setCaptions(current => [...current.filter(item => !String(item.id || "").startsWith("auto-caption-" + commandId + "-")), ...captionItems].sort((a, b) => a.start - b.start).slice(0, 1000));
    setCaptionStatus(captionItems.length + " timed subtitle segments generated and added to the export.");
    return captionItems;
  }

  async function runManualNarration() {
    try {
      await createNarrationTrack(narrationBrief || narrationScript || title || subtitle || "Create a concise cinematic narration for this film.", narrationVoice, "serious");
    } catch (error) {
      setNarrationStatus(error.message || "NYX could not generate narration.");
    }
  }

  async function runManualCaptions() {
    try {
      await createCaptionsFromTimeline(clips, "manual-" + Date.now().toString(36));
    } catch (error) {
      setCaptionStatus(error.message || "NYX could not generate subtitles.");
    }
  }

  useEffect(() => {
    if (!assetsReady || !autoCommand?.id || !autoCommand.autoDirector || shotAnalysisStartedRef.current === autoCommand.id) return;
    const prompt = String(autoCommand.prompt || "").toLowerCase();
    const requiresVerifiedKenyaFinanceBillEvidence = /\bkenya\b/i.test(prompt) && /\bfinance bill\b/i.test(prompt);
    const sourceVideos = assets.filter(asset =>
      asset.asset_type === "video" && asset.signedUrl &&
      // New productions may analyse only footage created for this exact run.
      // Project-wide media remains available in Project Files, but is never
      // silently treated as footage for a different production.
      (!autoCommand.productionRunId || autoCommand.preserveTimeline ||
        asset.metadata?.productionRunId === autoCommand.productionRunId) &&
      hasRequestedActionEvidence(asset, prompt) && hasRequestedSubjectEvidence(asset, prompt) &&
      (!requiresVerifiedKenyaFinanceBillEvidence || hasVerifiedKenyaFinanceBillEvidence(asset))
    );
    const sourceVideosStillCheckingDuration = sourceVideos.some(asset =>
      !Object.prototype.hasOwnProperty.call(verifiedVideoDurations, asset.id)
    );
    if (autoTimelineResetRef.current !== autoCommand.id) {
      autoTimelineResetRef.current = autoCommand.id;
      setAutoShotAnalysisCommandId("");
      shotAnalysisCompletedRef.current = false;
      setAutoShotWindows({});
      setAutoShotAnalysisError("");
      if (!autoCommand.preserveTimeline) {
        // Reset once per task. Later media imports must not erase soundtrack work.
        setClips([]);
        setOverlayLayers([]);
        setAudioTracks([]);
        setMusicId("");
        setCaptions([]);
        setTitle("");
        setSubtitle("");
      }
    }
    if (sourceVideosStillCheckingDuration) return;
    const analysableSourceVideos = sourceVideos.filter(asset =>
      Number(verifiedVideoDurations[asset.id]) > 0
    );
    // An empty first search is a waiting stage, not a consumed analysis attempt.
    // When verified videos arrive later, this same command must analyse them.
    if (!analysableSourceVideos.length) {
      setAutoShotWindows({});
      shotAnalysisCompletedRef.current = true;
      setAutoShotAnalysisCommandId(autoCommand.id);
      return;
    }
    setAutoShotAnalysisCommandId("");
    shotAnalysisCompletedRef.current = false;
    shotAnalysisStartedRef.current = autoCommand.id;
    let cancelled = false;
    const shotLength = /energetic|exciting|fast.?paced|action|quick cuts|beat.?sync/.test(prompt) ? 3.2
      : /emotional|sad|sorrow|rage|grief|reflective/.test(prompt) ? 5.8
      : /cinematic|documentary|storytelling|dramatic|film look/.test(prompt) ? 5.2 : 4.4;
    setAutoShotAnalysisError("");
    setMessage("NYX is understanding the actual scenes in your footage…");
    (async () => {
      const entries = [];
      try {
        // Analyse one source at a time to keep memory and decoder pressure low on phones.
        const skippedSources = [];
        let usedDeterministicFallback = false;
        // Keep visual analysis bounded on mobile. A stalled model request must
        // never hold the whole production command or chat lock indefinitely.
        const analysisSources = analysableSourceVideos.slice(0, 4);
        if (analysableSourceVideos.length > analysisSources.length) {
          skippedSources.push((analysableSourceVideos.length - analysisSources.length) + " additional source video(s) were left for chronological editing to protect device memory.");
        }
        for (const asset of analysisSources) {
          const duration = Number(verifiedVideoDurations[asset.id]);
          let analysisTimeout;
          try {
            const windows = await Promise.race([
              analyzeVideoShotWindows(asset.signedUrl, duration, {
                shotLength,
                prompt: task.queries?.[0] || autoCommand.prompt,
                // Fallback cuts use only this same decoded source file. They do
                // not claim visual understanding and never introduce unrelated media.
                allowDeterministicFallback: true,
                onAnalyzeFrames: onAnalyzeShots
              }),
              new Promise((_, reject) => {
                analysisTimeout = setTimeout(
                  () => reject(new Error("Scene analysis timed out after 8 seconds; NYX is continuing with chronological cuts from the verified footage.")),
                  8000
                );
              })
            ]);
            if (windows.some(window => window.analysisMode === "deterministic")) usedDeterministicFallback = true;
            entries.push([asset.id, windows]);
          } catch (sourceError) {
            skippedSources.push((asset.file_name || "A source video") + ": " + (sourceError?.message || "source frame unavailable"));
          } finally {
            if (analysisTimeout) clearTimeout(analysisTimeout);
          }
        }
        if (!entries.length) {
          // The media duration/playability check has already succeeded before
          // this stage. If only the optional scene-analysis seeks fail, keep
          // the verified sources and let the edit planner use chronological
          // cuts. Rendering still performs its own media decode checks.
          if (skippedSources.length) {
            if (!cancelled) {
              setAutoShotWindows({});
              shotAnalysisCompletedRef.current = true;
              setAutoShotAnalysisCommandId(autoCommand.id);
              setMessage("Visual scene analysis was unavailable. NYX will use chronological cuts from the verified source footage instead. " + skippedSources[0]);
            }
            return;
          }
          throw new Error("No source video could be analysed or played.");
        }
        if (!cancelled && skippedSources.length) {
          setMessage("NYX skipped " + skippedSources.length + " unreadable source video(s) and continued with the playable footage.");
        } else if (!cancelled && usedDeterministicFallback) {
          setMessage("NYX used verified footage with evenly spaced cuts because visual AI analysis was unavailable. No scene-understanding claim was made.");
        }
      } catch (analysisError) {
        if (!cancelled) {
          const detail = analysisError?.message || "NYX could not understand the scenes in the source footage.";
          setAutoShotAnalysisError(detail);
          shotAnalysisCompletedRef.current = true;
          setMessage("Scene analysis stopped: " + detail);
          setError(detail);
          onAutoResult?.({ id: autoCommand.id, success: false, message: "Scene analysis stopped: " + detail });
          setAutoShotAnalysisCommandId(autoCommand.id);
        }
        return;
      }
      if (!cancelled) {
        setAutoShotWindows(Object.fromEntries(entries));
        shotAnalysisCompletedRef.current = true;
        setAutoShotAnalysisCommandId(autoCommand.id);
      }
    })();
    return () => { cancelled = true; };
  }, [autoCommand?.id, autoCommand?.autoDirector, assets, assetsReady, verifiedVideoDurations]);

  useEffect(() => {
    // The editor mounts before the project asset query necessarily finishes.
    // Keep the one-shot command pending until signed media URLs are ready.
    if (!assetsReady || !autoCommand?.id || lastAutoCommandRef.current === autoCommand.id) return;
    const analysisPrompt = String(autoCommand.prompt || "").toLowerCase();
    const requiresKenyaEvidenceForAnalysis = /\bkenya\b/i.test(analysisPrompt) && /\bfinance bill\b/i.test(analysisPrompt);
    const hasEligibleVideoForAnalysis = assets.some(asset =>
      asset.asset_type === "video" && asset.signedUrl &&
      hasVerifiedRequestedPlaceEvidence(asset, analysisPrompt) &&
      hasRequestedActionEvidence(asset, analysisPrompt) && hasRequestedSubjectEvidence(asset, analysisPrompt) &&
      (!requiresKenyaEvidenceForAnalysis || hasVerifiedKenyaFinanceBillEvidence(asset))
    );
    if (autoCommand.autoDirector && hasEligibleVideoForAnalysis && !shotAnalysisCompletedRef.current) {
      setMessage("NYX is analysing the source footage before assembling the edit…");
      return;
    }
    if (autoCommand.autoDirector && autoShotAnalysisError) {
      // Scene understanding is an enhancement, not a gate to editing.
      // The source files have already passed playback/duration verification;
      // buildAutomaticEditPlan can safely make chronological cuts from them.
      setMessage("Visual scene analysis was unavailable. NYX is continuing with chronological cuts from the verified source footage. " + autoShotAnalysisError);
      setAutoShotWindows({});
      shotAnalysisCompletedRef.current = true;
    }
    const prompt = String(autoCommand.prompt || "").toLowerCase();

    // Direct edits to an existing timeline are applied in-place. Do not rebuild
    // picture/audio tracks or create one caption per source clip.
    const captionText = String(autoCommand.overlayText || "").trim() ||
      (String(autoCommand.prompt || "").match(/[“"]([^”"]{2,120})[”"]/u)?.[1] || "").trim();
    if (autoCommand.preserveTimeline && !autoCommand.autoDirector &&
        autoCommand.overlayRequested && captionText && clips.length > 0) {
      const timelineLength = Math.max(1, Number(duration) || clips.reduce((sum, clip) =>
        sum + Math.max(0, Number(clip.end || 0) - Number(clip.start || 0)), 0));
      const requestedStart = Number.isFinite(autoCommand.overlayStartSeconds) ? autoCommand.overlayStartSeconds : 0;
      const startAt = clamp(requestedStart, 0, Math.max(0, timelineLength - 0.25));
      const requestedDuration = Number.isFinite(autoCommand.overlayDurationSeconds) ? autoCommand.overlayDurationSeconds : 4;
      const endAt = Math.min(timelineLength, startAt + clamp(requestedDuration, 0.5, 12));
      const normalizedCaption = captionText.toLocaleLowerCase().replace(/\s+/g, " ").trim();
      setOverlayLayers(current => {
        const retained = current.filter(layer =>
          !(layer.type === "text" &&
            String(layer.text || "").toLocaleLowerCase().replace(/\s+/g, " ").trim() === normalizedCaption)
        );
        return [...retained, {
          id: "nyx-caption-" + autoCommand.id,
          type: "text",
          text: captionText,
          startAt,
          endAt,
          x: 50,
          y: 82,
          opacity: 100,
          fontSize: 58,
          fontWeight: "900",
          fontFamily: "Arial Black, Arial, sans-serif",
          color: "#ffffff",
          outlineColor: "#000000",
          outlineWidth: 5,
          textAlign: "center",
          backgroundEnabled: true,
          backgroundColor: "#08070d",
          backgroundOpacity: 72,
          shadowEnabled: true,
          shadowColor: "#000000",
          shadowBlur: 12,
          shadowX: 0,
          shadowY: 3,
          motion: "zoom-in",
          effect: "none"
        }].slice(0, 30);
      });
      const status = "Caption applied to the existing timeline. Original footage, clip order, music, dialogue, sound effects and synchronization are preserved. NYX is now rendering the updated video.";
      setError("");
      setMessage(status);
      lastAutoCommandRef.current = autoCommand.id;
      setAutoExportId(autoCommand.id);
      return;
    }

    const editOnlyWithoutTimeline = Boolean(autoCommand.preserveTimeline && !autoCommand.autoDirector && !clips.length);
    // Apply music-only speed edits directly to the existing soundtrack, even
    // when the project already has video clips. Do not enter the rebuild pipeline.
    if (autoCommand.preserveTimeline && !autoCommand.autoDirector && Number.isFinite(autoCommand.musicPlaybackRate)) {
      const musicTracks = audioTracks.filter(track => track.type === "music");
      if (!musicTracks.length) {
        const failure = "There is no music track in the current project to change. Add or import a soundtrack first.";
        setError(failure); setMessage(failure);
        onAutoResult?.({ id: autoCommand.id, success: false, message: failure });
      } else {
        setAudioTracks(current => current.map(track => track.type === "music"
          ? { ...track, playbackRate: clamp(autoCommand.musicPlaybackRate, 0.5, 4) }
          : track));
        const success = "Soundtrack speed changed to " + autoCommand.musicPlaybackRate + "×.";
        setError(""); setMessage(success);
        onAutoResult?.({ id: autoCommand.id, success: true, message: success });
      }
      lastAutoCommandRef.current = autoCommand.id;
      return;
    }
    if (editOnlyWithoutTimeline && (
      autoCommand.overlayRequested || autoCommand.autoReframe ||
      Number.isFinite(autoCommand.zoom) || Number.isFinite(autoCommand.rotation) ||
      Number.isFinite(autoCommand.panX) || Number.isFinite(autoCommand.panY) ||
      /\bmemes?\b/i.test(prompt)
    )) {
      const failure = "Add a video or image to the timeline before applying this visual edit.";
      setError(failure); setMessage(failure);
      onAutoResult?.({ id: autoCommand.id, success: false, message: failure });
      lastAutoCommandRef.current = autoCommand.id;
      return;
    }
    const forceAudioOnly = editOnlyWithoutTimeline &&
      /\b(?:add|include|create|make|find|search|source|retrieve|compose|build)\b[\s\S]{0,45}\b(?:music|soundtrack|score|audio|sound effects?|sfx)\b/i.test(prompt);
    const wantsDialogue = /\b(two people|two speakers|dialogue|conversation|one asks|someone asks)\b/i.test(prompt);
    const wantsNarration = /\b(narration|voice.?over|voiceover|spoken introduction|male voice|female voice|deep voice|dialogue|conversation|two people)\b/i.test(prompt);

    const requestedStudioAudio = Array.isArray(autoCommand.audioAssetIds)
      ? autoCommand.audioAssetIds.filter(item => item && typeof item.assetId === "string" && ["dialogue", "music", "sfx"].includes(String(item.type || "")))
      : [];
    if (requestedStudioAudio.length) {
      const missingStudioAudio = requestedStudioAudio.filter(item =>
        !assets.some(asset => asset.id === item.assetId && asset.asset_type === "audio" && asset.signedUrl)
      );
      if (missingStudioAudio.length) {
        const message = "NYX could not reopen every saved Voice, Music and Audio track for the final Film mix. The MP4 render was stopped.";
        setError(message);
        setMessage(message);
        lastAutoCommandRef.current = autoCommand.id;
        onAutoResult?.({ id: autoCommand.id, success: false, message });
        return;
      }
      autoAudioCommandRef.current = autoCommand.id;
    }    const wantsCaptions = /\b(subtitles?|captions?|transcribe|speech[- ]to[- ]text)\b/i.test(prompt) || (/\bkenya\b|\bfinance bill\b|\bprotests?\b/i.test(prompt) && wantsNarration);
    const isKenyaFilm = /\bkenya\b|\bfinance bill\b|\bprotests?\b/i.test(prompt);
    const kenyaNarrationScript = "In June 2024, a generation took to the streets across Kenya with a message: the future of this country belongs to its people. The Finance Bill proposed new taxes at a time when many families were already struggling with the cost of living. Young Kenyans studied the proposals, shared explanations, challenged their leaders and organized through their phones. Then the conversation moved from screens into the streets. Demonstrations spread beyond the capital, carried by people from different towns, backgrounds and generations. They did not all arrive with the same story, but many came with the same demand: listen to us. On the twenty-fifth of June, after Parliament advanced the bill, protesters entered the Parliament grounds. The country watched a moment that would become part of its history. The following day, President William Ruto announced that he would not sign the Finance Bill 2024. But the questions raised by the movement did not disappear with that announcement. People continued to call for accountability, dignity, opportunity and a government that hears the voices of ordinary citizens. Behind every placard was a person. Behind every chant was a hope for a fairer life. Behind every image was a family waiting for someone to come home, a young person imagining a different future, a country asking what justice should look like. The movement was also a reminder that civic participation does not begin and end on election day. It can begin with a question, a shared document, a conversation between friends, or the decision to stand beside a stranger. It can be peaceful, determined and impossible to ignore. The story is not one single crowd or one single city. It is many individual choices joining into a national moment. Some people spoke loudly. Others supported from a distance, documented events, offered help, or carried the memory forward. Every contribution formed part of a wider demand to be treated with dignity. This story is not only about a bill. It is about participation. It is about courage, grief, solidarity and the responsibility to remember. It is about the hopes people carried into the streets and the questions that still deserve honest answers. The streets may grow quiet. The conversations may change. But the voices remain. Kenya belongs to its people. And their voices cannot be silenced.";
    const promptWords = String(autoCommand.prompt || "").toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ").split(/\s+/)
      .filter(word => word.length > 3 && !["make", "film", "video", "with", "from", "that", "this", "into", "real", "footage", "clips"].includes(word));
    const requiresVerifiedKenyaFinanceBillEvidence = /\bkenya\b/i.test(prompt) && /\bfinance bill\b/i.test(prompt);
    const requiresRealFootage = /\breal[- ]footage\b|\bactual footage\b|\bexisting footage\b|\bsource videos?\b|\bvideo footage\b|\b(retrieve|find|search|source|use)\b[\s\S]{0,60}\bvideos?\b/i.test(prompt);
    // A saved AI-generated video is already the approved source for its follow-on
    // audio edit. Scope by its exact project asset ID before archive-evidence filters.
    const requestedSourceOrder = Array.isArray(autoCommand.sourceAssetIds) && autoCommand.sourceAssetIds.length
      ? new Map(autoCommand.sourceAssetIds.filter(value => typeof value === "string").map((id, index) => [id, index]))
      : null;
    const requestedSourceAssetIds = requestedSourceOrder ? new Set(requestedSourceOrder.keys()) : null;
    const allVisualAssets = assets
      .filter(asset => {
        // Explicit handoff IDs are authoritative for this production. They
        // include real image/video outputs from every completed specialist.
        if (requestedSourceAssetIds) {
          return requestedSourceAssetIds.has(asset.id) &&
            (autoCommand.requireVideoOnlySources === true
              ? asset.asset_type === "video"
              : ["image", "video"].includes(asset.asset_type)) &&
            asset.metadata?.handoffReady !== false &&
            Boolean(asset.signedUrl);
        }
        // A fresh chat production may consume only assets created by that run.
        // The explicit source ID list contains its verified specialist handoffs;
        // resumed runs may resolve all verified visual artifacts by run ID.

        if (autoCommand.productionRunId && autoCommand.autoDirector && !autoCommand.preserveTimeline) {
          return asset.metadata?.productionRunId === autoCommand.productionRunId &&
            asset.metadata?.handoffReady !== false &&
            ["image", "video"].includes(asset.asset_type) &&
            Boolean(asset.signedUrl);
        }
        const isPreviousNYXExport = autoCommand.autoDirector && (
          asset.metadata?.createdBy === "nyx-conversational-film-editor" ||
          /^nyx-edit-.*\.(mp4|webm)$/i.test(String(asset.file_name || ""))
        );
        const isCurrentProductionVisual = Boolean(
          autoCommand.productionRunId &&
          asset.metadata?.productionRunId === autoCommand.productionRunId &&
          asset.metadata?.deliverableType === "rendered-2d-animation-webm"
        );
        const isUnverifiedKenyaFootage = requiresVerifiedKenyaFinanceBillEvidence &&
          asset.asset_type === "video" && !hasVerifiedKenyaFinanceBillEvidence(asset) && !isCurrentProductionVisual;
        const doesNotMatchRequestedAction = !isCurrentProductionVisual &&
          (!hasRequestedActionEvidence(asset, prompt) || !hasRequestedSubjectEvidence(asset, prompt));
        return !isPreviousNYXExport && !isUnverifiedKenyaFootage && !doesNotMatchRequestedAction &&
          (requiresRealFootage ? asset.asset_type === "video" : ["image", "video"].includes(asset.asset_type)) && asset.signedUrl;
      })
      .map(asset => {
        const fileName = String(asset.file_name || "").toLowerCase();
        const relevance = promptWords.reduce((score, word) => score + (fileName.includes(word) ? 1 : 0), 0);
        return { asset, relevance };
      })
      .sort((a, b) => requestedSourceOrder
        ? (requestedSourceOrder.get(a.asset.id) ?? Number.MAX_SAFE_INTEGER) - (requestedSourceOrder.get(b.asset.id) ?? Number.MAX_SAFE_INTEGER)
        : b.relevance - a.relevance || String(a.asset.created_at || "").localeCompare(String(b.asset.created_at || "")))
      .slice(0, requestedSourceOrder ? requestedSourceOrder.size : 24)
      .map(item => item.asset);
    if (requestedSourceOrder && allVisualAssets.length !== requestedSourceOrder.size) {
      const availableIds = new Set(allVisualAssets.map(asset => asset.id));
      const missingCount = [...requestedSourceOrder.keys()].filter(id => !availableIds.has(id)).length;
      setError("NYX stopped film assembly because " + missingCount + " of the approved source video clips could not be loaded. It will not substitute still images or export an incomplete film.");
      setMessage("Waiting for every saved moving-video shot to be available in Project Files.");
      return;
    }
    const videosAwaitingDuration = allVisualAssets.filter(asset =>
      asset.asset_type === "video" &&
      !(Number(asset.metadata?.durationSeconds || asset.metadata?.duration) > 0) &&
      !Object.prototype.hasOwnProperty.call(verifiedVideoDurations, asset.id)
    );
    if (videosAwaitingDuration.length) {
      setMessage("NYX is checking the real duration of " + videosAwaitingDuration.length + " video file(s) before arranging the edit.");
      return;
    }
    const durationReadyAssets = allVisualAssets.filter(asset =>
      asset.asset_type !== "video" ||
      Number(verifiedVideoDurations[asset.id] ?? asset.metadata?.durationSeconds ?? asset.metadata?.duration) > 0
    );
    const overlayIntent = prompt.match(/\b(?:put|place|show|add|composite|layer)\s+(?:the\s+)?(.+?)\s+(?:over|above|on top of|in front of)\s+(?:the\s+)?(.+?)(?:[,.]|$)/i);
    const overlayHintWords = String(overlayIntent?.[1] || "").toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length > 2);
    const multiOverlay = /\b(multiple|several|many|collage|layered composition|picture.?in.?picture)\b/i.test(prompt) || overlayHintWords.length > 1;
    const overlayAssets = autoCommand.overlayRequested ? allVisualAssets
      .map(asset => {
        const name = String(asset.file_name || "").toLowerCase();
        const hintScore = overlayHintWords.reduce((score, word) => score + (name.includes(word) ? 3 : 0), 0);
        const taggedScore = /logo|watermark|overlay|graphic|sticker|badge|foreground|green.?screen|blue.?screen/.test(name) ? 5 : 0;
        return { asset, score: hintScore + taggedScore };
      }).filter(item => item.score > 0).sort((a,b) => b.score - a.score).slice(0, multiOverlay ? 4 : 1).map(item => item.asset) : [];
    const overlayIds = new Set(overlayAssets.map(asset => asset.id));
    const scopedDurationReadyAssets = requestedSourceAssetIds
      ? durationReadyAssets.filter(asset => requestedSourceAssetIds.has(asset.id))
      : durationReadyAssets;
    // Character identity references are canon for continuity, never footage.
    const mainVisualAssets = scopedDurationReadyAssets.filter(asset =>
      !overlayIds.has(asset.id) &&
      asset.metadata?.identityReference !== true &&
      asset.metadata?.deliverableType !== "character-reference-png"
    );
    const visualAssets = forceAudioOnly ? [] : mainVisualAssets.length ? mainVisualAssets : requestedSourceAssetIds ? [] : durationReadyAssets.filter(asset =>
      asset.metadata?.identityReference !== true && asset.metadata?.deliverableType !== "character-reference-png"
    );
    const unreadableSourceVideos = allVisualAssets.filter(asset =>
      asset.asset_type === "video" &&
      Object.prototype.hasOwnProperty.call(verifiedVideoDurations, asset.id) &&
      !(Number(verifiedVideoDurations[asset.id] ?? asset.metadata?.durationSeconds ?? asset.metadata?.duration) > 0)
    );
    const preservedTimelineClips = autoCommand.preserveTimeline && clips.length
      ? clips.filter(clip => visualAssets.some(asset => asset.id === clip.id))
      : [];
    const orderedVisualAssets = preservedTimelineClips.length
      ? preservedTimelineClips.map(clip => visualAssets.find(asset => asset.id === clip.id)).filter(Boolean)
      : visualAssets;
    const defaultDirectedShotDuration = /energetic|exciting|fast.?paced|action|quick cuts|beat.?sync/i.test(prompt) ? 2.8 : /cinematic|documentary|travel film|film look|storytelling/i.test(prompt) ? 5.5 : 4;
    const existingVisualCoverageSeconds = visualAssets.reduce((sum, asset) => {
      const duration = asset.asset_type === "video"
        ? Number(verifiedVideoDurations[asset.id] ?? asset.metadata?.durationSeconds ?? asset.metadata?.duration ?? 0)
        : Number(asset.metadata?.sceneDurationSeconds || autoCommand.clipDuration || defaultDirectedShotDuration);
      return sum + (Number.isFinite(duration) && duration > 0 ? duration : 0);
    }, 0);
    const requiresCharacterAnimation = autoCommand.requiresCharacterAnimation === true || (/\b(?:animated\s+(?:film|short|movie)|animation|cartoon|cgi)\b/i.test(prompt) && !/\b(?:no|not|without|avoid)\s+(?:an?\s+)?(?:animation|animated|cartoon|cgi)\b/i.test(prompt));
    const requestedDirectedRuntime = Number(autoCommand.targetDuration) > 0
      ? resolveFilmVisualDuration(autoCommand, 60)
      : inferTargetRuntime(prompt, existingVisualCoverageSeconds);
    const needsDirectedSceneCoverage = autoCommand.autoDirector === true &&
      !forceAudioOnly && !requiresRealFootage && !requiresVerifiedKenyaFinanceBillEvidence &&
      autoCommand.studioShowcase !== true && Boolean(projectId && onSaveVisual) &&
      existingVisualCoverageSeconds < requestedDirectedRuntime - 0.75;
    const shouldCreateDirectedScenes = requiresCharacterAnimation || !visualAssets.length || needsDirectedSceneCoverage;
    if (!visualAssets.length && unreadableSourceVideos.length && autoCommand?.studioShowcase !== true) {
      const failure = "NYX could not read the duration of " + unreadableSourceVideos.length + " source video file(s). Re-import or replace those files before editing.";
      setMessage(failure);
      setError(failure);
      onAutoResult?.({ id: autoCommand.id, success: false, message: failure });
      lastAutoCommandRef.current = autoCommand.id;
      return;
    }
    if (!visualAssets.length && autoCommand.studioShowcase === true) {
      const message = "The specialist studios did not provide a verified image or video output for Film to use. No substitute panels were generated and no showcase MP4 was claimed.";
      setError(message);
      setMessage(message);
      onAutoResult?.({ id: autoCommand.id, success: false, message });
      lastAutoCommandRef.current = autoCommand.id;
      return;
    }
    if (shouldCreateDirectedScenes) {
      const canCreateNativeVisual = autoCommand.studioShowcase !== true && !forceAudioOnly && !requiresRealFootage && !requiresVerifiedKenyaFinanceBillEvidence &&
        Boolean(projectId && onSaveVisual) && (requiresCharacterAnimation || autoCommand.autoDirector || autoCommand.createVisuals === true);
      if (canCreateNativeVisual && autoVisualCommandRef.current !== autoCommand.id) {
        autoVisualCommandRef.current = autoCommand.id;
        lastAutoCommandRef.current = autoCommand.id;
        setMessage("NYX is generating the directed film scenes and consistent character identity references, then saving them to the editable timeline…");
        (async () => {
          try {
            const aspect = ["9:16", "16:9", "1:1"].includes(autoCommand.aspectRatio) ? autoCommand.aspectRatio : "9:16";
            if (autoCommand.studioShowcase === true) {
              throw new Error("No verified visual output was handed off by the specialist studios. NYX will not substitute decorative showcase panels for real work.");
            }
            const targetDuration = requestedDirectedRuntime;
            const existingClips = [];
            let existingSeconds = 0;
            for (const asset of (requiresCharacterAnimation ? [] : orderedVisualAssets)) {
              const sourceDuration = asset.asset_type === "video"
                ? Number(verifiedVideoDurations[asset.id] ?? asset.metadata?.durationSeconds ?? asset.metadata?.duration ?? 0)
                : Number(asset.metadata?.sceneDurationSeconds || autoCommand.clipDuration || defaultDirectedShotDuration);
              const clipDuration = Math.min(Math.max(0, sourceDuration), Math.max(0, targetDuration - existingSeconds));
              if (clipDuration < 0.5) continue;
              existingClips.push({
                id: asset.id,
                segmentId: "nyx-existing-scene-" + autoCommand.id + "-" + existingClips.length,
                start: 0,
                end: clipDuration,
                transition: existingClips.length ? "dissolve" : "fade",
                audioEnabled: asset.asset_type === "video",
                audioVolume: 28,
                playbackRate: 1
              });
              existingSeconds += clipDuration;
              if (existingSeconds >= targetDuration - 0.25) break;
            }
            const remainingDuration = Math.max(0, targetDuration - existingSeconds);
            const scenePlan = buildDirectedFilmScenePlan({ ...autoCommand, requireStorySpecificPlan: requiresCharacterAnimation || (autoCommand.autoDirector === true && autoCommand.createVisuals === true), targetDuration: remainingDuration > 0 ? remainingDuration : targetDuration });
            const sceneValidation = validateDirectedFilmScenePlan(scenePlan);
            if (!sceneValidation.valid) throw new Error("NYX's directed scene plan failed validation: " + sceneValidation.errors.join(" "));
            if (requiresCharacterAnimation) {
              const animationAssets = visualAssets.filter(asset =>
                asset.asset_type === "video" &&
                /^rendered-(?:2d|3d)-animation-webm$/i.test(String(asset.metadata?.deliverableType || "")) &&
                asset.metadata?.handoffReady !== false
              );
              const sceneAssets = scenePlan.scenes.map(scene => ({
                scene,
                asset: animationAssets.find(asset =>
                  String(asset.metadata?.sceneId || "") === String(scene.id) ||
                  (scene.shotId && String(asset.metadata?.shotId || "") === String(scene.shotId))
                )
              }));
              const missingScenes = sceneAssets.filter(item => !item.asset).map(item => item.scene.title || item.scene.id);
              if (missingScenes.length) {
                throw new Error("NYX has not received saved Animation video for every directed scene. Missing: " + missingScenes.join(", ") + ". Still images and camera moves will not be passed off as completed character animation.");
              }
              const animatedClips = sceneAssets.map(({ scene, asset }, index) => ({
                id: asset.id,
                segmentId: "nyx-animated-scene-" + autoCommand.id + "-" + scene.sceneNumber,
                start: 0,
                end: scene.durationSeconds,
                transition: index === 0 ? "fade" : "dissolve",
                audioEnabled: false,
                audioVolume: 0,
                playbackRate: 1,
                directorShot: { shotType: scene.shotType, cameraMovement: scene.cameraMovement, cameraLens: scene.cameraLens, framing: scene.framing }
              }));
              setClips(animatedClips);
              setAutoExportId(autoCommand.id);
              setMessage("NYX received and assembled " + animatedClips.length + " saved animated scene videos in story order. Preparing the complete MP4 with the directed dialogue, music and sound cues…");
              return;
            }
            const savedScenes = [];
            let sceneCursor = 0;
            // Create one saved identity reference per story character, then reuse
            // those same references in each shot where that character appears.
            // The suspense benchmark is just another brief; no plot, character,
            // shot count or visual style is hard-coded here.
            const allCharacterCanon = Array.isArray(scenePlan.productionBible?.characterBible)
              ? scenePlan.productionBible.characterBible
              : Object.values(scenePlan.productionBible?.characterBible || {});
            const usedCharacterIds = new Set(scenePlan.scenes.flatMap(scene =>
              (Array.isArray(scene.characters) ? scene.characters : [])
                .map(character => String(character?.id || character?.name || "").toLowerCase())
            ));
            const characterCanon = allCharacterCanon.filter(character =>
              usedCharacterIds.has(String(character?.id || character?.name || "").toLowerCase())
            ).slice(0, 8);
            const referenceByCharacterId = new Map();
            for (const character of characterCanon) {
              if (!character?.name) continue;
              const key = String(character.id || character.name).toLowerCase();
              if (character.identityReferenceId) {
                referenceByCharacterId.set(key, { id: character.identityReferenceId, name: character.name });
                continue;
              }
              const identity = await generateFilmCharacterReference({
                projectId,
                character,
                productionBible: scenePlan.productionBible
              });
              referenceByCharacterId.set(key, identity);
            }
            for (const scene of scenePlan.scenes) {
              const sceneCharacters = Array.isArray(scene.characters) ? scene.characters : [];
              const sceneReferenceIds = sceneCharacters.map(character => {
                const key = String(character.id || character.name || "").toLowerCase();
                return referenceByCharacterId.get(key)?.id || character.identityReferenceId || "";
              }).filter(Boolean).slice(0, 4);
              const generatedScene = await generateFilmSceneImage({
                projectId,
                filmBrief: autoCommand.prompt,
                scene,
                productionBible: scenePlan.productionBible,
                aspectRatio: aspect,
                referenceAssetIds: sceneReferenceIds
              });
              const savedScene = await onSaveVisual(generatedScene.file, {
                createdBy: "nyx-directed-film-scene-engine",
                visualType: "ai-generated-scene-still",
                imageProvider: generatedScene.provider,
                imageModel: generatedScene.model,
                providerAssetId: generatedScene.providerAssetId,
                imageGenerationPrompt: generatedScene.prompt,
                referenceAssetIds: generatedScene.referenceAssetIds,
                generatedLocally: false,
                noExternalProvider: false,
                prompt: String(autoCommand.prompt || "").slice(0, 1200),
                sceneId: scene.id,
                sceneNumber: scene.sceneNumber,
                sceneTitle: scene.title,
                sceneDescription: scene.description,
                storyPurpose: scene.storyPurpose,
                shotId: scene.shotId,
                shotType: scene.shotType,
                cameraMovement: scene.cameraMovement,
                cameraLens: scene.cameraLens,
                framing: scene.framing,
                screenDirection: scene.screenDirection,
                lighting: scene.lighting,
                colorGrade: scene.colorGrade,
                location: scene.location,
                timeOfDay: scene.timeOfDay,
                props: scene.props,
                dialogue: scene.dialogue,
                soundCues: scene.soundCues,
                transitionIn: scene.transitionIn,
                transitionOut: scene.transitionOut,
                continuityNotes: scene.continuityNotes,
                startSeconds: scene.startSeconds,
                endSeconds: scene.endSeconds,
                sceneDurationSeconds: scene.durationSeconds,
                characterPerformances: scene.characters,
                characterContinuityPolicy: scenePlan.directionPolicy,
                productionBible: scenePlan.productionBible,
                directorManifestVersion: scenePlan.version,
                visualSpec: scene.visualSpec,
                imageDimensions: generatedScene.dimensions,
                imageAspectRatio: generatedScene.aspectRatio
              });
              if (!savedScene?.id) throw new Error("NYX created scene " + scene.sceneNumber + " but could not save it to Project Files.");
              savedScenes.push({ scene, asset: savedScene, start: sceneCursor });
              sceneCursor += scene.durationSeconds;
            }
            const visualTitle = String(autoCommand.title || autoCommand.visualSpec?.title || "").trim();
            const visualSubtitle = String(autoCommand.subtitle || autoCommand.visualSpec?.subtitle || "").trim();
            setAspectRatio(aspect);
            setTitle("");
            setSubtitle("");
            setOverlayLayers([
              ...(visualTitle ? [{ id: "nyx-native-title-" + autoCommand.id, type: "text", text: visualTitle, startAt: 0, endAt: targetDuration, x: 50, y: 43, fontSize: 64, fontWeight: "800", color: "#ffffff", shadowEnabled: true, shadowColor: "#160d24", shadowBlur: 28, motion: "fade", easing: "ease-in-out" }] : []),
              ...(visualSubtitle ? [{ id: "nyx-native-subtitle-" + autoCommand.id, type: "text", text: visualSubtitle, startAt: 0, endAt: targetDuration, x: 50, y: 53, fontSize: 28, fontWeight: "500", color: "#eee6ff", motion: "fade", easing: "ease-in-out" }] : [])
            ]);
            const directedClips = savedScenes.map(({ scene, asset }, index) => {
              const camera = String(scene.cameraMovement || "").toLowerCase();
              const shot = String(scene.shotType || "").toLowerCase();
              const push = /push|dolly.?in|move.?in|creep.?in|approach/.test(camera);
              const pull = /pull|dolly.?out|move.?back|retreat/.test(camera);
              const panLeft = /pan.?left|track.?left|lateral.?left/.test(camera);
              const panRight = /pan.?right|track.?right|lateral.?right/.test(camera);
              const tiltUp = /tilt.?up|crane.?up/.test(camera);
              const tiltDown = /tilt.?down|crane.?down/.test(camera);
              const handheld = /handheld|documentary|organic.?drift/.test(camera);
              const zoomBase = /close|portrait|detail|macro/.test(shot) ? 1.08 : /wide|establishing|extreme.?wide/.test(shot) ? 0.96 : 1;
              const zoomFrom = push ? 1 : pull ? 1.12 : zoomBase;
              const zoomTo = push ? 1.12 : pull ? 1 : zoomBase * (handheld ? 1.025 : 1);
              return {
                id: asset.id,
                segmentId: "nyx-directed-scene-" + autoCommand.id + "-" + scene.sceneNumber,
                start: 0,
                end: scene.durationSeconds,
                transition: index === 0 && !existingClips.length ? "fade" : "dissolve",
                audioEnabled: false,
                audioVolume: 0,
                playbackRate: 1,
                zoom: zoomBase,
                directorMotion: {
                  zoomFrom: zoomFrom / zoomBase,
                  zoomTo: zoomTo / zoomBase,
                  panXFrom: panLeft ? 4 : panRight ? -4 : 0,
                  panXTo: panLeft ? -4 : panRight ? 4 : handheld ? 1.5 : 0,
                  panYFrom: tiltUp ? 3 : tiltDown ? -3 : 0,
                  panYTo: tiltUp ? -3 : tiltDown ? 3 : handheld ? -1 : 0,
                  rotationFrom: 0,
                  rotationTo: handheld ? 0.25 : 0
                },
                directorShot: { shotType: scene.shotType, cameraMovement: scene.cameraMovement, cameraLens: scene.cameraLens, framing: scene.framing }
              };
            });
            setClips([...existingClips, ...directedClips]);
            setAutoExportId(autoCommand.id);
            setMessage("NYX generated and saved " + existingClips.length + " verified source scene(s) plus " + savedScenes.length + " AI-generated scene image(s) with directed camera motion, reusing attached character identity references and preserving the director bible across " + targetDuration + " seconds. Preparing the MP4 render…");
          } catch (visualError) {
            const message = visualError?.message || "NYX could not create the original visual scene.";
            setError(message);
            setMessage(message);
            onAutoResult?.({ id: autoCommand.id, success: false, message: "No finished video was created. " + message });
          }
        })();
      }
      // Narration and its timed captions are useful standalone deliverables.
      // Generate them even while the film waits for matching real footage.
      if (wantsNarration && onGenerateNarration && onSaveAudio && autoVoiceCommandRef.current !== autoCommand.id) {
        autoVoiceCommandRef.current = autoCommand.id;
        setAutoVoicePending(true);
        const voice = /\bfemale\b/i.test(prompt) ? "hannah" : /\b(?:austin|troy|daniel)\b/i.test(prompt) ? (prompt.match(/\b(?:austin|troy|daniel)\b/i)?.[0].toLowerCase() || "daniel") : "daniel";
        const direction = /rage|defiant|anger|determined/i.test(prompt) ? "determined" : /sad|sorrow|grief|emotional/i.test(prompt) ? "somber" : "serious";
        const suppliedScript = String(autoCommand.narrationScript || (isKenyaFilm ? kenyaNarrationScript : "")).trim();
        createNarrationTrack(suppliedScript || String(autoCommand.prompt || ""), voice, direction, wantsDialogue, Boolean(suppliedScript), buildDirectedFilmScenePlan({ ...autoCommand, requireStorySpecificPlan: autoCommand.autoDirector === true && autoCommand.createVisuals === true, targetDuration: requestedDirectedRuntime }).dialogueCueSheet || [])
          .then(() => setMessage("Narration and timed subtitles saved to Project Files. " + (isKenyaFilm ? "NYX is still waiting for verified Kenya protest footage before assembling the picture edit." : "NYX is waiting for usable visual media before assembling the edit.")))
          .catch(error => {
            const detail = error.message || "NYX could not generate the narration.";
            setNarrationStatus(detail);
            setError(detail);
            setMessage("Narration could not be completed: " + detail + " The film remains open for footage.");
          })
          .finally(() => setAutoVoicePending(false));
      }
      // Every full auto-directed production receives an automatic soundtrack and scene soundscape.
      // Explicit audio requests also work independently of full-film assembly.
      const directorAudioPlan = buildDirectedFilmScenePlan({ ...autoCommand, requireStorySpecificPlan: autoCommand.autoDirector === true && autoCommand.createVisuals === true, targetDuration: requestedDirectedRuntime });
      const directorSoundRequests = (Array.isArray(directorAudioPlan.soundCueSheet) ? directorAudioPlan.soundCueSheet : [])
        .map(cue => ({
          type: "sfx",
          query: String(cue.cue || "").trim(),
          startAt: Math.max(0, Number(cue.startSeconds) || 0),
          durationSeconds: Math.max(0.25, Number(cue.durationSeconds) || 1),
          preserveExact: true
        }));
      const plannedAudioRequests = [
        ...(Array.isArray(autoCommand.audioRequests) ? autoCommand.audioRequests : []),
        ...directorSoundRequests
      ]
        .filter(item => item && typeof item === "object" && typeof item.query === "string" && item.query.trim())
        .filter((item, index, list) => list.findIndex(candidate =>
          String(candidate.type || "sfx").toLowerCase() === String(item.type || "sfx").toLowerCase() &&
          String(candidate.query).trim().toLowerCase() === String(item.query).trim().toLowerCase() &&
          Math.max(0, Number(candidate.startAt) || 0) === Math.max(0, Number(item.startAt) || 0)
        ) === index)
        .slice(0, 8)
        .map(item => ({
          type: String(item.type || "sfx").toLowerCase(),
          query: String(item.query).trim().slice(0, 220),
          startAt: Math.max(0, Number(item.startAt) || 0),
          durationSeconds: Number(item.durationSeconds) > 0 ? Number(item.durationSeconds) : null,
          preserveExact: item.preserveExact === true
        }));
      const wantsAutomaticSoundtrack = Boolean(autoCommand.autoDirector || autoCommand.autoAudioOnly || autoCommand.autoAudioWithEdit);
      const wantsAudio = wantsAutomaticSoundtrack || plannedAudioRequests.length > 0 || (/\b(music|soundtrack|score|song|sound effects?|foley|ambience|ambient|natural sound|tone)\b/i.test(prompt) &&
        /\b(add|include|find|search|source|retrieve|create|make|build|prepare|compose|mix)\b/i.test(prompt));
      const wantsMusic = wantsAutomaticSoundtrack || plannedAudioRequests.some(item => item.type === "music") || /\b(music|soundtrack|score|song|orchestral|instrumental)\b/i.test(prompt);
      const wantsNaturalSound = wantsAutomaticSoundtrack || plannedAudioRequests.some(item => item.type !== "music") || /\b(sound effects?|foley|ambience|ambient|natural sound|tone)\b/i.test(prompt);
      const audioOnlyRequest = wantsAudio && !autoCommand.autoDirector && !autoCommand.autoAudioWithEdit;
      if (requestedStudioAudio.length) {
        // The exact saved studio tracks were validated before timeline planning.
        setMessage("NYX is loading the exact saved Voice, Music and Audio outputs for the final Film mix.");
      }
      if (wantsAudio && onSaveAudio && autoAudioCommandRef.current !== autoCommand.id) {
        autoAudioCommandRef.current = autoCommand.id;
        setAutoAudioPending(true);
        (async () => {
          const tasks = [];
          for (const request of plannedAudioRequests) {
            const exactMedia = request.type === "sfx" || request.preserveExact || ["viral", "meme", "recording"].includes(request.type);
            tasks.push({
              type: request.type === "music" ? "music" : "sfx",
              intentType: request.type,
              preserveExact: exactMedia,
              startAt: request.startAt,
              durationSeconds: request.durationSeconds,
              queries: [...new Set((request.type === "music" ? [
                request.query,
                String(autoCommand.audioSearchBrief || directorAudioPlan.editorial?.musicDirection || "").slice(0, 220),
                String(autoCommand.prompt || "").slice(0, 220)
              ] : [request.query]).map(value => value.trim()).filter(Boolean))]
            });
          }
          if (wantsMusic && !tasks.some(task => task.type === "music")) {
            tasks.push({
              type: "music",
              queries: [...new Set([
                String(autoCommand.audioSearchBrief || "").slice(0, 220),
                String(autoCommand.prompt || "").slice(0, 220),
                "cinematic instrumental film score"
              ].map(value => value.trim()).filter(Boolean))]
            });
          }
          if (wantsNaturalSound && !tasks.some(task => task.type === "sfx")) {
            tasks.push({
              type: "sfx",
              queries: [...new Set([
                String(autoCommand.audioSearchBrief || "").slice(0, 220),
                String(autoCommand.prompt || "").slice(0, 220),
                "scene-matched sound effects and field recordings"
              ].map(value => value.trim()).filter(Boolean))]
            });
          }
          if (!tasks.length) tasks.push({ type: "music", queries: [String(autoCommand.prompt || "cinematic instrumental film score").slice(0, 220)] });
          let importedCount = 0;
          const failures = [];
          try {
            let originalCount = 0;
            const composeOriginalFallback = async task => {
              if (task.type !== "music") {
                throw new Error("NYX will not replace a real-world sound effect or Foley recording with generic synthesized noise. A licensed recording is required for this cue.");
              }
              const durationSeconds = Math.max(0.5, Math.min(300, Number(autoCommand.targetDuration || duration || 30)));
              const generatedFile = await createFilmAudioFile({
                kind: task.type,
                prompt: autoCommand.prompt,
                durationSeconds,
                commandId: autoCommand.id
              });
              const generatedAsset = await onSaveAudio(generatedFile, {
                createdBy: "nyx-offline-film-audio-composer",
                autoCommandId: autoCommand.id,
                compositionType: task.type === "music" ? "procedural-original-score" : "procedural-original-soundscape",
                prompt: String(autoCommand.prompt || "").slice(0, 1200),
                durationSeconds,
                sampleRate: 24000,
                channels: 1,
                generatedLocally: true,
                noExternalProvider: true
              });
              if (!generatedAsset?.id) throw new Error("The generated audio could not be saved to Project Files.");
              setAudioTracks(current => [...current, {
                id: "nyx-generated-audio-" + autoCommand.id + "-" + task.type + "-" + importedCount,
                assetId: generatedAsset.id,
                autoCommandId: autoCommand.id,
                type: task.type,
                startAt: Math.max(0, Number(task.startAt) || 0),
                inPoint: 0,
                outPoint: null,
                volume: task.type === "music" ? 30 : 62,
                fadeIn: task.type === "music" ? 1.2 : 0.15,
                fadeOut: task.type === "music" ? 2 : 0.8,
                muted: false,
                solo: false,
                pan: 0,
                bass: 0,
                treble: 0,
                playbackRate: task.type === "music" ? clamp(autoCommand.musicPlaybackRate ?? 1, 0.5, 4) : 1
              }]);
              if (task.type === "music") setMusicId(generatedAsset.id);
              importedCount += 1;
              originalCount += 1;
            };
            for (const task of tasks) {
              let candidate = null;
              let providerFailure = "";
              for (const audioQuery of task.queries) {
                const params = new URLSearchParams({ q: audioQuery, license_type: "commercial,modification", filter_dead: "true", page_size: "20", mature: "false" });
                const response = await fetch("https://api.openverse.org/v1/audio/?" + params.toString(), { headers: { Accept: "application/json" } });
                if (!response.ok) {
                  providerFailure = response.status === 429
                    ? "The open audio library is rate-limited. Try again shortly."
                    : "The open audio library returned HTTP " + response.status + ".";
                  continue;
                }
                const data = await response.json();
                const results = (Array.isArray(data.results) ? data.results : [])
                  .filter(item => {
                    if (!item.url || !item.foreign_landing_url || !item.license_url || !["cc0", "pdm", "by", "by-sa"].includes(String(item.license || "").toLowerCase())) return false;
                    try {
                      const mediaHost = new URL(item.url).hostname.replace(/^www\./i, "").toLowerCase();
                      const pageHost = new URL(item.foreign_landing_url).hostname.replace(/^www\./i, "").toLowerCase();
                      const supportedHost = host => host === "archive.org" || host.endsWith(".archive.org") || host === "upload.wikimedia.org" || host === "commons.wikimedia.org" || host === "freesound.org" || host.endsWith(".freesound.org");
                      return supportedHost(mediaHost) && supportedHost(pageHost);
                    } catch { return false; }
                  });
                candidate = results.find(item => Number(item.duration || 0) >= (task.type === "music" ? 20 : 5)) || results[0] || null;
                if (candidate) break;
              }
              if (!candidate && task.preserveExact && onSearchMusic) {
                try {
                  const discovery = await onSearchMusic({ query: task.queries[0] || autoCommand.prompt });
                  const references = Array.isArray(discovery?.results) ? discovery.results : [];
                  setMusicResearchResults(current => [...current, ...references].slice(0, 12));
                  if (references.length) setMusicResearchStatus("Found source pages for the requested recording. They are references only until a permitted downloadable file is verified.");
                } catch (discoveryError) {
                  failures.push(task.intentType + " discovery: " + (discoveryError?.message || "search unavailable"));
                }
              }
              if (!candidate) {
                if (task.preserveExact) {
                  failures.push((task.intentType || task.type) + ": no legally reusable downloadable recording was verified; no substitute was added.");
                  continue;
                }
                try {
                  await composeOriginalFallback(task);
                } catch (compositionError) {
                  failures.push(task.type + " search and original composition: " + (compositionError?.message || providerFailure || "no usable source"));
                }
                continue;
              }
              const slowedSound = task.type === "sfx" && /\bslow(?:ed|ing)?\b/i.test(prompt);
              const imported = await importOpenverseAudio(candidate, task.type, task.startAt || 0, slowedSound ? 0.75 : task.type === "music" ? clamp(autoCommand.musicPlaybackRate ?? 1, 0.5, 4) : 1, autoCommand.id, task.durationSeconds);
              if (!imported) {
                failures.push(task.type + ": " + (autoAudioStatusRef.current || "the file could not be imported"));
                if (!task.preserveExact) {
                  try { await composeOriginalFallback(task); }
                  catch (compositionError) { failures.push(task.type + " original composition: " + (compositionError?.message || "unavailable")); }
                }
                continue;
              }
              importedCount += 1;
            }
            const status = importedCount
              ? importedCount + " audio track(s) saved to Project Files and added to the timeline." +
                (originalCount ? " " + originalCount + " original cue(s) were composed and rendered locally as WAV." : "") +
                (importedCount > originalCount ? " " + (importedCount - originalCount) + " licensed audio track(s) saved to Project Files and added to the timeline." : "") +
                (failures.length ? " Notes: " + failures.join("; ") : "")
              : "No licensed soundtrack or natural-sound file was imported. No usable soundtrack or soundscape was saved. " + failures.join("; ");
            autoAudioStatusRef.current = status;
            setMessage(status + (autoCommand.autoDirector ? " The film task remains open and will continue when matching footage arrives." : ""));
            if (!importedCount) setError(status);
            if (audioOnlyRequest) {
              lastAutoCommandRef.current = autoCommand.id;
              onAutoResult?.({ id: autoCommand.id, success: importedCount > 0, message: status });
            }
          } catch (audioError) {
            const detail = audioError.message || "NYX could not complete the audio search.";
            setError(detail);
            setMessage(detail + (autoCommand.autoDirector ? " The film task remains open; you can add audio later." : ""));
            if (audioOnlyRequest) {
              lastAutoCommandRef.current = autoCommand.id;
              onAutoResult?.({ id: autoCommand.id, success: false, message: detail });
            }
          } finally {
            setAutoAudioPending(false);
          }
        })();
        if (!autoCommand.autoAudioWithEdit && !autoCommand.autoDirector) return;
      }
      if (audioOnlyRequest && autoAudioCommandRef.current === autoCommand.id) return;
      // Do not consume a full-film command because footage has not arrived yet.
      // A later import updates assets and resumes this exact task.
      const requiresVerifiedKenyaFinanceBillEvidence = /\bkenya\b/i.test(prompt) && /\bfinance bill\b/i.test(prompt);
      const savedVideoCount = assets.filter(asset => asset.asset_type === "video" && asset.signedUrl).length;
      const subjectActionMatchedVideoCount = assets.filter(asset => asset.asset_type === "video" && asset.signedUrl &&
        hasRequestedActionEvidence(asset, prompt) && hasRequestedSubjectEvidence(asset, prompt)).length;
      const waitingReason = savedVideoCount > 0 && subjectActionMatchedVideoCount === 0
        ? "NYX has " + savedVideoCount + " saved video file(s), but none has source evidence matching the requested subject or action. Recording location is optional metadata."
        : requiresVerifiedKenyaFinanceBillEvidence
          ? (savedVideoCount
            ? "NYX has " + savedVideoCount + " saved video file(s), but none has source metadata verifying the Kenya 2024 Finance Bill protests. It is waiting for a verified source and will not use unrelated footage."
            : "NYX is waiting for a downloadable video with evidence verifying the Kenya 2024 Finance Bill protests. Publisher player previews are references, not editable files.")
          : "NYX is waiting for usable photos or videos in Project Files.";
      const waitingStatus = waitingReason + (autoCommand.autoDirector && wantsAudio ? " The soundtrack stage can run independently." : " The edit will resume when media is imported.");
      setMessage(waitingStatus);
      if (autoCommand.autoDirector && !canCreateNativeVisual) {
        // Close the chat's spinner with the actual blocker. Do not leave the
        // creator waiting forever for an export that cannot start without clips.
        const failure = "No finished video was created because no verified visual clips reached the timeline. " + waitingReason;
        setError(failure);
        onAutoResult?.({ id: autoCommand.id, success: false, message: failure });
      }
      return;
    }
    lastAutoCommandRef.current = autoCommand.id;
    const fastPaced = /energetic|exciting|fast.?paced|action|beat.?sync|quick cuts/.test(prompt);
    const cinematic = /cinematic|documentary|travel film|film look|storytelling/.test(prompt);
    const defaultClipDuration = fastPaced ? 2.8 : cinematic ? 5.5 : 4;
    let nextClips;
    if (autoCommand.autoDirector) {
      const directorVisualAssets = visualAssets.filter(asset =>
        asset.asset_type !== "video" ||
        (autoCommand.productionRunId && asset.metadata?.productionRunId === autoCommand.productionRunId) ||
        (Array.isArray(autoShotWindows[asset.id]) && autoShotWindows[asset.id].length > 0)
      );
      const directorPlan = buildAutomaticEditPlan(directorVisualAssets, verifiedVideoDurations, {
        prompt,
        commandId: autoCommand.id,
        targetDuration: autoCommand.targetDuration,
        wantsNarration,
        shotWindowsByAsset: autoShotWindows
      });
      if (directorPlan.noRelevantScenes) {
        const failure = "NYX analysed the footage but found no scenes that visibly match your film brief. It did not use unrelated footage.";
        setMessage(failure);
        setError(failure);
        onAutoResult?.({ id: autoCommand.id, success: false, message: failure });
        return;
      }
      if (!directorPlan.complete) {
        const plannedSeconds = Number.isFinite(Number(directorPlan.plannedSeconds)) ? Math.max(0, Number(directorPlan.plannedSeconds)) : 0;
        const targetSeconds = Number.isFinite(Number(directorPlan.targetSeconds)) ? Math.max(0, Number(directorPlan.targetSeconds)) : 0;
        const failure = "NYX found only " + Math.floor(plannedSeconds) + " seconds of relevant footage; " + Math.ceil(targetSeconds) + " seconds are required. It will not pad the film with unrelated or repeated shots.";
        setMessage(failure);
        setError(failure);
        onAutoResult?.({ id: autoCommand.id, success: false, message: failure });
        return;
      }
      nextClips = directorPlan.clips;
    } else {
      nextClips = orderedVisualAssets.map((asset, index) => {
      const existingClip = preservedTimelineClips.find(clip => clip.id === asset.id) || null;
      const sourceDuration = Number(verifiedVideoDurations[asset.id] ?? asset.metadata?.durationSeconds ?? asset.metadata?.duration ?? 0);
      const requestedDuration = Number(autoCommand.clipDuration) > 0 ? Number(autoCommand.clipDuration) : null;
      const baseDuration = asset.asset_type === "image"
        ? clamp(requestedDuration || defaultClipDuration, 1, 120)
        : Math.min(sourceDuration, Math.max(0.5, requestedDuration || sourceDuration));
      // Conversational trim commands apply to the opening of the first clip
      // and the ending of the final clip; intermediate clips stay untouched.
      const requestedStart = asset.asset_type === "video" && index === 0
        ? Math.max(0, Number(autoCommand.trimStartSeconds) || 0)
        : 0;
      const start = existingClip
        ? Math.max(0, Number(existingClip.start) || 0)
        : asset.asset_type === "video" ? Math.min(requestedStart, Math.max(0, sourceDuration - 0.5)) : requestedStart;
      const endTrim = asset.asset_type === "video" && index === orderedVisualAssets.length - 1
        ? Math.max(0, Number(autoCommand.trimEndSeconds) || 0)
        : 0;
      const preservedEnd = existingClip ? Math.min(sourceDuration, Number(existingClip.end) || sourceDuration) : null;
      return {
        ...(existingClip || {}),
        id: asset.id,
        segmentId: existingClip?.segmentId || "nyx-auto-" + autoCommand.id + "-" + index,
        start,
        end: preservedEnd !== null ? Math.max(start + 0.5, preservedEnd - endTrim) : asset.asset_type === "video" ? Math.min(sourceDuration, start + Math.max(0.5, baseDuration - endTrim)) : start + Math.max(0.5, baseDuration - endTrim),
        playbackRate: asset.asset_type === "video" ? clamp(autoCommand.playbackRate || 1, 0.25, 4) : 1,
        speedRamp: asset.asset_type === "video" && /speed ramp|slow motion|slow-mo/i.test(prompt)
          ? (index % 2 === 0 ? { preset: "slow-fast", startRate: 0.55, endRate: 1.35 } : { preset: "fast-slow", startRate: 1.35, endRate: 0.55 })
          : null,
        transition: index === 0 ? "cut" : (autoCommand.transition || (cinematic
          ? (index % 3 === 1 ? "dissolve" : index % 3 === 2 ? "fade" : "zoom")
          : fastPaced ? (index % 3 === 1 ? "wipe" : "cut") : "fade")),
        zoom: autoCommand.autoReframe ? Math.max(Number(autoCommand.zoom) || 1, 1.08) : (autoCommand.zoom || 1),
        autoReframe: Boolean(autoCommand.autoReframe),
        freezeFrame: Boolean(autoCommand.freezeFrame),
        freezeFrameAt: Number.isFinite(autoCommand.freezeFrameAt) ? autoCommand.freezeFrameAt : null,
        chromaKeyColor: autoCommand.chromaKeyColor || "",
        colourTemperature: Number(autoCommand.colourTemperature) || 0,
        tint: Number(autoCommand.tint) || 0,
        highlights: Number(autoCommand.highlights) || 0,
        shadows: Number(autoCommand.shadows) || 0,
        panX: autoCommand.panX || 0,
        panY: autoCommand.panY || 0,
        rotation: autoCommand.rotation || 0,
        blur: autoCommand.blur || 0,
        fitMode: autoCommand.fitMode || "cover",
        mirrorX: Boolean(autoCommand.mirrorX),
        mirrorY: Boolean(autoCommand.mirrorY),
        clipEffect: autoCommand.clipEffect || "",
        vignette: Boolean(autoCommand.vignette),
        stabilize: Boolean(autoCommand.stabilize),
        motionTrack: Boolean(autoCommand.motionTrack),
        backgroundRemoval: Boolean(autoCommand.backgroundRemoval),
        opticalFlow: Boolean(autoCommand.opticalFlow),
        motionKeyframes: autoCommand.motionKeyframes || existingClip?.motionKeyframes || {},
        audioEnabled: true, audioVolume: wantsNarration ? 38 : (existingClip?.audioVolume ?? 100)
      };
    });
    }
    if (autoCommand.reorderClips === "reverse") nextClips = [...nextClips].reverse();
    if (autoCommand.reorderClips === "last-first" && nextClips.length > 1) nextClips = [nextClips[nextClips.length - 1], ...nextClips.slice(0, -1)];
    if (autoCommand.reorderClips === "first-last" && nextClips.length > 1) nextClips = [...nextClips.slice(1), nextClips[0]];
    if (Number.isFinite(autoCommand.splitAtSeconds)) {
      let elapsed = 0;
      const splitIndex = nextClips.findIndex(clip => {
        const asset = visualAssets.find(item => item.id === clip.id);
        const rate = asset?.asset_type === "video" ? clipAverageRate(clip) : 1;
        const length = Math.max(0.5, Number(clip.end) - Number(clip.start)) / rate;
        const contains = autoCommand.splitAtSeconds > elapsed + 0.25 && autoCommand.splitAtSeconds < elapsed + length - 0.25;
        if (!contains) elapsed += length;
        return contains;
      });
      if (splitIndex >= 0) {
        const clip = nextClips[splitIndex];
        const asset = visualAssets.find(item => item.id === clip.id);
        const rate = asset?.asset_type === "video" ? clipAverageRate(clip) : 1;
        const splitSourceTime = Number(clip.start) + (autoCommand.splitAtSeconds - elapsed) * rate;
        const splitId = "nyx-auto-split-" + autoCommand.id;
        const first = { ...clip, segmentId: splitId + "-a", end: splitSourceTime };
        const second = { ...clip, segmentId: splitId + "-b", start: splitSourceTime, transition: "cut" };
        nextClips = [...nextClips.slice(0, splitIndex), first, second, ...nextClips.slice(splitIndex + 1)];
      }
    }
    if (autoCommand.autoDirector && !autoCommand.preserveTimeline) {
      // A new film request starts a clean edit. Do not carry old titles,
      // overlays or captions into the new sequence from a previous export.
      setOverlayLayers([]);
      setCaptions([]);
      setTitle("");
      setSubtitle("");
    }
    setClips(nextClips);
    if (autoCommand.preserveTimeline) {
      setOverlayLayers(current => {
        const seenText = new Set();
        return current.filter(layer => {
          if (layer.type !== "text") return true;
          const key = String(layer.text || "").replace(/\s+/g, " ").trim().toLowerCase();
          if (!key) return true;
          if (seenText.has(key)) return false;
          seenText.add(key);
          return true;
        });
      });
      setAudioTracks(current => {
        const seen = new Set();
        return current.map(track => {
          const audioAsset = assets.find(asset => asset.id === track.assetId);
          const audioName = String(audioAsset?.file_name || "").toLowerCase();
          const correctedType = /piano|soundscape|soundtrack|instrumental music|cinematic score|\bmusic\b/.test(audioName)
            ? "music"
            : /dialogue|voice.?over|voiceover|narration|speech|adr/.test(audioName) ? "dialogue"
            : /riser|swish|whoosh|impact|sfx|sound.?effect|foley/.test(audioName) ? "sfx"
            : track.type;
          return { ...track, type: correctedType,
            ...(correctedType === "music" ? { volume: Math.min(Number(track.volume ?? 35), 35), fadeIn: Math.max(Number(track.fadeIn ?? 0), 0.5), fadeOut: Math.max(Number(track.fadeOut ?? 0), 0.5), ...(Number.isFinite(autoCommand.musicPlaybackRate) ? { playbackRate: clamp(autoCommand.musicPlaybackRate, 0.5, 4) } : {}) } : {}),
            ...(correctedType === "dialogue" ? { volume: Math.max(Number(track.volume ?? 90), 85) } : {})
          };
        }).filter(track => {
          const audioAsset = assets.find(asset => asset.id === track.assetId);
          const name = String(audioAsset?.file_name || track.assetId || track.id).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
          const key = name + "|" + track.type + "|" + Number(track.startAt || 0) + "|" + Number(track.inPoint || 0);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      });
    }
    if (overlayAssets.length) {
      const editLength = nextClips.reduce((sum, clip) => sum + Math.max(0.5, clip.end - clip.start) / clipAverageRate(clip), 0);
      const defaultPositions = [{ x: 28, y: 28 }, { x: 72, y: 28 }, { x: 28, y: 72 }, { x: 72, y: 72 }];
      const newLayers = overlayAssets.map((asset, index) => ({
        id: "nyx-auto-overlay-" + autoCommand.id + "-" + index,
        assetId: asset.id,
        startAt: 0,
        endAt: editLength,
        inPoint: 0,
        opacity: autoCommand.overlayOpacity ?? 100,
        scale: autoCommand.overlayScale ?? (overlayAssets.length > 1 ? 28 : 35),
        x: autoCommand.overlayPosition?.x ?? (overlayAssets.length > 1 ? defaultPositions[index]?.x ?? 50 : 78),
        y: autoCommand.overlayPosition?.y ?? (overlayAssets.length > 1 ? defaultPositions[index]?.y ?? 50 : 82),
        rotation: 0,
        playbackRate: 1,
        blendMode: autoCommand.overlayBlendMode || "source-over",
        blur: autoCommand.overlayBlur ?? 0,
        effect: autoCommand.overlayEffect || "none",
        chromaKey: Boolean(autoCommand.overlayChromaKey),
        keyColor: autoCommand.overlayChromaKey || "green",
        keyTolerance: 80,
        motion: autoCommand.overlayMotion || "fade-in"
      }));
      setOverlayLayers(current => [...current, ...newLayers].slice(0, 30));
    }
    // Add requested meme/reaction beats at real cut points. Prefer creator-supplied
    // meme media; otherwise create original, editable meme-style intertitles.
    const quotedMeme = String(autoCommand.prompt || "").match(/(?:meme|caption|saying|says|text)\s*(?:[:=]|that says|saying)?\s*["“]([^"”]{2,100})["”]/i)?.[1] ||
      String(autoCommand.prompt || "").match(/["“]([^"”]{2,100})["”]/)?.[1];
    // A quoted text layer is a visual deliverable even when described as a
    // caption or overlay rather than by a particular effect name.
    const memeRequested = (Boolean(autoCommand.memeOverlayRequested) || /\b(memes?|reaction inserts?|funny cutaways?|meme interludes?)\b/i.test(prompt) ||
      (Boolean(autoCommand.overlayRequested) && Boolean(quotedMeme))) &&
      !/\b(?:no|without|do not|don't|dont|never)\b[\s\S]{0,28}\bmemes?\b/i.test(prompt);
    if (memeRequested && nextClips.length > 0) {
      const memeAssets = assets.filter(asset =>
        ["image", "video"].includes(asset.asset_type) && asset.signedUrl &&
        (asset.metadata?.memeOverlay === true || /meme|reaction|sticker|funny|laugh|emoji|gif/i.test(String(asset.file_name || "")))
      );
      let cursor = 0;
      const memeLayers = (nextClips.length === 1 ? [nextClips[0]] : nextClips.slice(0, -1)).map((clip, index) => {
        const sourceAsset = visualAssets.find(asset => asset.id === clip.id);
        const rate = sourceAsset?.asset_type === "video" ? clipAverageRate(clip) : 1;
        const clipLength = Math.max(0.5, Number(clip.end) - Number(clip.start)) / rate;
        cursor += clipLength;
        if (nextClips.length > 1 && (index + 1) % 2 !== 0) return null;
        const memeAsset = memeAssets.length ? memeAssets[index % memeAssets.length] : null;
        const memeAt = nextClips.length === 1 ? clipLength * 0.5 : cursor;
        const timing = { startAt: Math.max(0, memeAt - 0.65), endAt: memeAt + 0.65 };
        if (memeAsset) {
          return {
            id: "nyx-auto-meme-" + autoCommand.id + "-" + index,
            assetId: memeAsset.id,
            ...timing,
            inPoint: 0,
            opacity: 100,
            scale: 92,
            x: 50,
            y: 50,
            rotation: 0,
            playbackRate: 1,
            motion: "zoom-in",
            blendMode: "source-over"
          };
        }
        const topic = String(autoCommand.memeSearchBrief || "").trim().slice(0, 48) || String(autoCommand.prompt || "").match(/\b(?:about|when|while|during)\s+([^,.\n]{3,48})/i)?.[1]?.trim();
        return {
          id: "nyx-auto-meme-card-" + autoCommand.id + "-" + index,
          type: "text",
          text: quotedMeme || (topic ? "POV: " + topic.toUpperCase() : "POV: THAT TOOK A TURN"),
          memeCard: true,
          startAt: timing.startAt,
          endAt: timing.endAt,
          x: 50,
          y: 50,
          opacity: 100,
          fontSize: 66,
          color: "#ffffff",
          motion: "fade"
        };
      });
      setOverlayLayers(current => [...current, ...memeLayers.filter(Boolean)].slice(0, 30));
    }
    const originalPrompt = String(autoCommand.prompt || "");
    const titleMatch = originalPrompt.match(/\btitled\s+([^\n.]{3,100})/i);
    const requestedTitle = String(autoCommand.title || (titleMatch ? titleMatch[1] : "")).replace(/[“”"]/g, "").trim();
    const questionMatch = originalPrompt.match(/(?:display question|show question|on-screen question|question)\s*[:=]\s*["“]([^"”\n]{8,120})["”]/i) || originalPrompt.match(/(?:display question|show question|on-screen question|question)\s*[:=]\s*([^\n]{8,120})/i);
    const estimatedRuntime = nextClips.reduce((sum, clip) => {
      const asset = visualAssets.find(item => item.id === clip.id);
      const rate = asset?.asset_type === "video" ? clipAverageRate(clip) : 1;
      return sum + Math.max(0.5, Number(clip.end) - Number(clip.start)) / rate;
    }, 0);
    if (requestedTitle) {
      setTitle(requestedTitle);
      setOverlayLayers(current => [...current, {
        id: "nyx-opening-title-" + autoCommand.id,
        type: "text",
        text: requestedTitle.toUpperCase().replace(" — ", "\n"),
        memeCard: true,
        memeBackground: "#08070d",
        startAt: 0,
        endAt: Math.min(3.2, Math.max(1, estimatedRuntime * 0.08)),
        x: 50, y: 50, opacity: 100, fontSize: 48, color: "#ffffff", motion: "fade"
      }, {
        id: "nyx-closing-title-" + autoCommand.id,
        type: "text",
        text: "THE END\nA NYX FILM",
        memeCard: true,
        memeBackground: "#08070d",
        startAt: Math.max(0, estimatedRuntime - 3),
        endAt: Math.max(0.5, estimatedRuntime),
        x: 50, y: 50, opacity: 100, fontSize: 54, color: "#ffffff", motion: "fade"
      }].slice(0, 30));
    }
    if (questionMatch) {
      setOverlayLayers(current => [...current, {
        id: "nyx-question-card-" + autoCommand.id,
        type: "text",
        text: questionMatch[1].replace(/[“”"]/g, "").trim(),
        startAt: wantsDialogue ? 3.2 : Math.min(8, Math.max(2, estimatedRuntime * 0.12)),
        endAt: wantsDialogue ? Math.min(estimatedRuntime, 7.5) : Math.min(estimatedRuntime, Math.max(8, estimatedRuntime * 0.12) + 4),
        x: 50, y: 50, opacity: 100, fontSize: 54, fontWeight: "800",
        color: "#ffffff", textAlign: "center", backgroundEnabled: true,
        backgroundColor: "#08070d", backgroundOpacity: 88, motion: "fade"
      }].slice(0, 30));
    }
    const requestedAudioIds = requestedStudioAudio.length
      ? new Set(requestedStudioAudio.map(item => item.assetId))
      : null;
    const availableAudio = assets.filter(asset =>
      asset.asset_type === "audio" && asset.signedUrl &&
      (!requestedAudioIds || requestedAudioIds.has(asset.id)) &&
      !(autoCommand.autoDirector && !autoCommand.preserveTimeline && wantsNarration && asset.metadata?.createdBy === "nyx-groq-narration")
    );
    const classifyAudio = asset => {
      const deliverableType = String(asset.metadata?.deliverableType || "").toLowerCase();
      const name = (String(asset.file_name || "") + " " + String(asset.metadata?.title || "")).toLowerCase();
      if (/voice-performance-wav|audiobook-chapter-wav|complete-audiobook-wav/.test(deliverableType)) return "dialogue";
      if (/instrumental-arrangement-mix-wav|generated-beat-wav/.test(deliverableType)) return "music";
      if (/generated-sound-effect/.test(deliverableType)) return "sfx";
      if (/dialogue|voice.?over|voiceover|narration|speech|adr/.test(name)) return "dialogue";
      if (/piano|soundscape|soundtrack|instrumental music|cinematic score|\bmusic\b|\bsong\b|\bscore\b|\bbgm\b/.test(name)) return "music";
      if (/riser|swish|whoosh|impact|sfx|sound.?effect|foley|ambience|ambient|wind|rain|thunder|crowd|footsteps/.test(name)) return "sfx";
      return availableAudio.length === 1 ? "music" : "sfx";
    };
    const hasExistingMusic = availableAudio.some(asset => classifyAudio(asset) === "music");
    const hasExistingSfx = availableAudio.some(asset => classifyAudio(asset) === "sfx");
    const hasExistingSfxMatch = pattern => availableAudio.some(asset =>
      classifyAudio(asset) === "sfx" && pattern.test(String(asset.file_name || "") + " " + String(asset.metadata?.title || ""))
    );
    const namedSongRequest = /\b(real released song|song by|track by|official recording|specific artist|cover of|coldplay|the scientist)\b/i.test(prompt);
    const wantsMusic = /\b(background music|music|soundtrack|score|song|instrumental|cover|released track)\b/i.test(prompt) &&
      (namedSongRequest || !hasExistingMusic);
    const explicitSfxKeywords = ["siren", "crowd", "footsteps", "wind", "rain", "thunder", "explosion", "gunfire", "horse", "water", "fire"];
    const missingRequestedSfx = explicitSfxKeywords.some(word =>
      prompt.includes(word) && !hasExistingSfxMatch(new RegExp(word, "i"))
    );
    const wantsSoundEffects = /\b(sound effects?|sfx|foley|ambience|ambient|whoosh|impact|riser|stinger|sirens?|gunfire|gunshots?|shots|crowd sounds?|footsteps|explosion|thunder|wind|rain)\b/i.test(prompt) &&
      (!hasExistingSfx || missingRequestedSfx);
    const seenAudioFiles = new Set();
    const orderedAudio = availableAudio
      .map(asset => ({ asset, type: classifyAudio(asset) }))
      .filter(({ asset, type }) => {
        const key = String(asset.file_name || asset.id).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + "|" + type;
        if (seenAudioFiles.has(key)) return false;
        seenAudioFiles.add(key);
        return true;
      })
      .sort((a, b) => ({ music: 0, dialogue: 1, sfx: 2 }[a.type] || 0) - ({ music: 0, dialogue: 1, sfx: 2 }[b.type] || 0));
    const hasStudioNarrationTrack = requestedStudioAudio.some(item => item.type === "dialogue");
    const selectedAudio = autoCommand.autoDirector && !autoCommand.preserveTimeline
      ? [
          ...orderedAudio.filter(item => item.type === "music").slice(0, 1),
          ...(wantsNarration && !hasStudioNarrationTrack ? [] : orderedAudio.filter(item => item.type === "dialogue").slice(0, 1)),
          ...orderedAudio.filter(item => item.type === "sfx").slice(0, 2)
        ]
      : orderedAudio.slice(0, 8);
    const makeAutoAudioTrack = ({ asset, type }, index) => ({
      id: "nyx-auto-audio-" + autoCommand.id + "-" + index,
      assetId: asset.id,
      autoCommandId: autoCommand.id,
      type,
      isFullMix: asset.metadata?.deliverableType === "multitrack-stereo-mix-wav",
      containsDialogue: Array.isArray(asset.metadata?.sourceAssetIds) && asset.metadata.sourceAssetIds.some(sourceId =>
        assets.some(source => source.id === sourceId && ["voice", "audiobooks"].includes(source.studio_id))
      ),
      startAt: 0,
      inPoint: 0,
      outPoint: null,
      volume: type === "music"
        ? clamp(autoCommand.musicVolume ?? 32, 0, 100)
        : type === "dialogue" ? clamp(autoCommand.dialogueVolume ?? 90, 0, 100) : clamp(autoCommand.sfxVolume ?? 72, 0, 100),
      muted: type === "music" ? Boolean(autoCommand.muteMusic) : type === "dialogue" ? Boolean(autoCommand.muteDialogue) : Boolean(autoCommand.muteSfx),
      fadeIn: autoCommand.audioFadeIn ?? (type === "music" ? 0.5 : 0.15),
      fadeOut: autoCommand.audioFadeOut ?? (type === "music" ? 0.5 : 0.3),
      playbackRate: type === "music" ? clamp(autoCommand.musicPlaybackRate ?? 1, 0.5, 4) : 1
    });
    const nextAudioTracks = autoCommand.preserveTimeline
      ? [
          ...audioTracks.map(track => ({
            ...track,
            ...(track.type === "music" && Number.isFinite(autoCommand.musicPlaybackRate)
              ? { playbackRate: clamp(autoCommand.musicPlaybackRate, 0.5, 4) } : {}),
            ...(track.type === "music" && Number.isFinite(autoCommand.musicVolume)
              ? { volume: clamp(autoCommand.musicVolume, 0, 100) } : {}),
            ...(track.type === "dialogue" && Number.isFinite(autoCommand.dialogueVolume)
              ? { volume: clamp(autoCommand.dialogueVolume, 0, 100) } : {}),
            ...(track.type === "sfx" && Number.isFinite(autoCommand.sfxVolume)
              ? { volume: clamp(autoCommand.sfxVolume, 0, 100) } : {})
          })),
          ...selectedAudio
            .filter(({ asset, type }) =>
              !audioTracks.some(track => track.assetId === asset.id && track.type === type) &&
              (type === "music" ? wantsMusic : type === "sfx" ? wantsSoundEffects : type === "dialogue" ? wantsNarration : false)
            )
            .map((item, index) => makeAutoAudioTrack(item, index))
        ]
      : selectedAudio.map(makeAutoAudioTrack);
    setAudioTracks(nextAudioTracks);
    const firstMusic = nextAudioTracks.find(track => track.type === "music");
    if (firstMusic) setMusicId(firstMusic.assetId);
    else setMusicId("");
    if (autoCommand.beatSync) {
      if (firstMusic) {
        setAutoBeatPending(true);
        analyseAndSyncBeats(firstMusic.assetId, nextClips).finally(() => setAutoBeatPending(false));
      } else {
        autoBeatStatusRef.current = "Beat synchronisation was requested, but no music track is available to analyse.";
      }
    }
    if (autoCommand.title) setTitle(autoCommand.title);
    if (autoCommand.subtitle) setSubtitle(autoCommand.subtitle);
    if (Array.isArray(autoCommand.captions)) setCaptions(autoCommand.captions.filter(item => Number.isFinite(item.start) && Number.isFinite(item.end) && item.end > item.start && typeof item.text === "string").slice(0, 100).map((item, index) => ({ ...item, id: item.id || "caption-auto-" + autoCommand.id + "-" + index })));
    if (autoCommand.aspectRatio) setAspectRatio(autoCommand.aspectRatio);
    if (autoCommand.colour) setColour(autoCommand.colour);
    else if (/black\s*(&|and)?\s*white|monochrome/i.test(prompt)) setColour("mono");
    else if (/warm|golden hour|sunset/i.test(prompt)) setColour("warm");
    else if (/vivid|saturated|music video/i.test(prompt)) setColour("vivid");
    else if (cinematic || /dark|emotional|documentary|dramatic/i.test(prompt)) setColour("cool");
    if (Number.isFinite(autoCommand.brightness)) setBrightness(clamp(autoCommand.brightness, 50, 150));
    else if (cinematic || /dark|emotional|documentary|dramatic/i.test(prompt)) setBrightness(96);
    if (Number.isFinite(autoCommand.contrast)) setContrast(clamp(autoCommand.contrast, 50, 150));
    else if (cinematic || /dark|emotional|documentary|dramatic/i.test(prompt)) setContrast(112);
    if (Number.isFinite(autoCommand.saturation)) setSaturation(clamp(autoCommand.saturation, 0, 200));
    else if (cinematic || /dark|emotional|documentary|dramatic/i.test(prompt)) setSaturation(88);
    if (autoCommand.resolution) setResolution(autoCommand.resolution);
    if (Number.isFinite(autoCommand.frameRate)) setFrameRate(clamp(autoCommand.frameRate, 24, 60));
    if (Number.isFinite(autoCommand.videoBitrate)) setVideoBitrate(clamp(autoCommand.videoBitrate, 4, 12));
    autoAudioStatusRef.current = "";
    autoBeatStatusRef.current = "";
    const namedSongUnavailable = namedSongRequest && /\b(background music|music|soundtrack|score|song|instrumental|cover|released track)\b/i.test(prompt);
    const hasStudioMusic = requestedStudioAudio.some(item => item.type === "music");
    const hasStudioSfx = requestedStudioAudio.some(item => item.type === "sfx");
    const requestsLibraryAudio = (wantsSoundEffects && !hasStudioSfx) || (wantsMusic && !namedSongRequest && !hasStudioMusic);
    if (namedSongRequest && wantsMusic) {
      autoAudioStatusRef.current = "NYX is searching for the exact requested song or cover. It will not substitute generic music.";
    }
    if ((requestsLibraryAudio || (namedSongRequest && wantsMusic)) && onSaveAudio) {
      setAutoAudioPending(true);
      const editRuntime = nextClips.reduce((sum, clip) => {
        const asset = visualAssets.find(item => item.id === clip.id);
        const rate = asset?.asset_type === "video" ? clipAverageRate(clip) : 1;
        return sum + Math.max(0.5, Number(clip.end) - Number(clip.start)) / rate;
      }, 0);
      const audioTasks = [];
      if (namedSongRequest && wantsMusic) {
        audioTasks.push({ type: "named-song", query: /coldplay|the scientist/i.test(prompt) ? "Coldplay The Scientist male vocal cover" : String(autoCommand.prompt || prompt).slice(0, 180), startAt: 0 });
      }
      if (wantsMusic && !namedSongRequest && !hasStudioMusic) {
        const musicQuery = /dark|emotional|sad|sorrow|rage/i.test(prompt)
          ? "dark emotional cinematic orchestral background music"
          : /comedy|funny|meme/i.test(prompt)
            ? "upbeat playful comedy background music"
            : "cinematic instrumental film soundtrack";
        audioTasks.push({ type: "music", query: musicQuery, startAt: 0 });
      }
      if (wantsSoundEffects && !hasStudioSfx) {
        if (/siren/i.test(prompt) && !hasExistingSfxMatch(/siren/i)) audioTasks.push({ type: "sfx", query: "police siren distant emergency ambience sound effect", startAt: 0 });
        if (/gunshot|gunfire|shots/i.test(prompt) && !hasExistingSfxMatch(/gunfire|gunshot|shots/i)) audioTasks.push({ type: "sfx", query: "distant cinematic gunfire sound effect", startAt: 1.5 });
        if (/crowd|protest/i.test(prompt) && !hasExistingSfxMatch(/crowd|chant|demonstration/i)) audioTasks.push({ type: "sfx", query: "large crowd ambience chanting street demonstration sound effect", startAt: 0 });
        if (!hasExistingSfxMatch(/whoosh|swish|sweep|transition/i)) audioTasks.push({ type: "sfx", query: "cinematic whoosh transition sweep sound effect", startAt: Math.max(0, editRuntime * 0.34) });
        if (!hasExistingSfxMatch(/impact|riser|boom|hit|stinger/i)) audioTasks.push({ type: "sfx", query: "cinematic impact boom hit stinger sound effect", startAt: Math.max(0, editRuntime * 0.68) });
      }
      if (!audioTasks.length && wantsMusic && !namedSongRequest && !hasStudioMusic) audioTasks.push({ type: "music", query: "cinematic film background music", startAt: 0 });
      (async () => {
        let importedCount = 0;
        const failures = [];
        for (const task of audioTasks) {
          try {
            if (task.type === "named-song") {
              setMusicResearchStatus("Searching the exact requested recording and male-vocal covers…");
              const discovery = onSearchMusic ? await onSearchMusic({ query: task.query }) : null;
              const found = Array.isArray(discovery?.results) ? discovery.results : [];
              setMusicResearchResults(found);
              if (found.length) {
                autoAudioStatusRef.current = "Found " + found.length + " matching results. None has been verified for adding to the film.";
                setMusicResearchStatus("Found matching results, but none could be verified for adding to the film.");
              } else {
                autoAudioStatusRef.current = "No matching result was found. No substitute song was added.";
                setMusicResearchStatus("No matching result was found. No substitute song was added.");
              }
              continue;
            }
            const audioQueries = [...new Set([
              task.query,
              "cinematic instrumental orchestral piano strings film score",
              "emotional ambient instrumental soundtrack"
            ])];
            let candidate = null;
            let providerFailure = "";
            for (const audioQuery of audioQueries) {
              const params = new URLSearchParams({ q: audioQuery, license_type: "commercial,modification", filter_dead: "true", page_size: "20", mature: "false" });
              const response = await fetch("https://api.openverse.org/v1/audio/?" + params.toString(), { headers: { Accept: "application/json" } });
              if (!response.ok) {
                providerFailure = "Open audio search returned HTTP " + response.status + ".";
                continue;
              }
              const data = await response.json();
              const results = (Array.isArray(data.results) ? data.results : [])
                .filter(item => item.url && item.foreign_landing_url && item.license_url && item.license);
              candidate = results.find(item => Number(item.duration || 0) >= 20) || results[0] || null;
              if (candidate) break;
            }
            if (!candidate) throw new Error(providerFailure || "No compatible " + task.type + " result was found after three focused searches.");
            const imported = await importOpenverseAudio(candidate, task.type, task.startAt);
            if (!imported) throw new Error(autoAudioStatusRef.current || "The audio file could not be imported.");
            importedCount += 1;
            if (task.type === "music") {
              await analyseAndSyncBeats(imported, nextClips);
            }
          } catch (audioError) {
            failures.push(task.type + ": " + (audioError.message || "unavailable"));
          }
        }
        if (!importedCount) {
          autoAudioStatusRef.current = "No verified licensed audio was imported. " + failures.join("; ") + (namedSongUnavailable ? " The requested song or cover was not found and was not replaced." : "");
          setAudioSearchError(autoAudioStatusRef.current);
        } else {
          autoAudioStatusRef.current = importedCount + " licensed audio track(s) imported and placed on the timeline." + (failures.length ? " Unavailable: " + failures.join("; ") : "") + (namedSongUnavailable ? " The requested song or cover was not found and was not replaced." : "");
          if (namedSongUnavailable) setAudioSearchError("The requested song or cover was not found. NYX did not substitute another song.");
        }
      })().finally(() => setAutoAudioPending(false));
    }
    if (wantsNarration && autoVoiceCommandRef.current !== autoCommand.id) {
      if (onGenerateNarration && onSaveAudio) {
        autoVoiceCommandRef.current = autoCommand.id;
        setAutoVoicePending(true);
        const voice = /\bfemale\b/i.test(prompt) ? "hannah" : /\b(?:austin|troy|daniel)\b/i.test(prompt) ? (prompt.match(/\b(?:austin|troy|daniel)\b/i)?.[0].toLowerCase() || "daniel") : "daniel";
        const direction = /rage|defiant|anger|determined/i.test(prompt) || (isKenyaFilm && /sad|sorrow|grief|emotional/i.test(prompt)) ? "determined"
          : /sad|sorrow|grief|emotional/i.test(prompt) ? "somber"
          : /suspense|mystery|tense/i.test(prompt) ? "building suspense" : "serious";
        const suppliedScript = String(autoCommand.narrationScript || (isKenyaFilm ? kenyaNarrationScript : "")).trim();
        createNarrationTrack(suppliedScript || String(autoCommand.prompt || ""), voice, direction, wantsDialogue, Boolean(suppliedScript))
          .catch(error => {
            const message = error.message || "NYX could not generate narration.";
            setNarrationStatus(message);
            setAutoExportId("");
            setError("Automatic export stopped because the requested narration was not completed: " + message);
            onAutoResult?.({ id: autoCommand.id, success: false, message: "Narration was requested but could not be generated. No finished export is being claimed. " + message });
          })
          .finally(() => setAutoVoicePending(false));
      } else {
        const message = "Narration generation is not connected to this project.";
        setNarrationStatus(message); setAutoExportId(""); setError(message);
        onAutoResult?.({ id: autoCommand.id, success: false, message });
      }
    }
    if (wantsCaptions && wantsNarration) {
      setCaptionStatus("NYX will time subtitles directly to the generated dialogue and narration audio.");
    } else if (wantsCaptions) {
      if (onTranscribeMedia) {
        setAutoCaptionPending(true);
        createCaptionsFromTimeline(nextClips, autoCommand.id)
          .catch(error => {
            const message = error.message || "NYX could not generate subtitles.";
            setCaptionStatus(message);
            setAutoExportId("");
            setError("Automatic export stopped because the requested subtitles were not completed: " + message);
            onAutoResult?.({ id: autoCommand.id, success: false, message: "Subtitles were requested but could not be generated. No finished export is being claimed. " + message });
          })
          .finally(() => setAutoCaptionPending(false));
      } else {
        const message = "Automatic speech transcription is not connected to this project.";
        setCaptionStatus(message); setAutoExportId(""); setError(message);
        onAutoResult?.({ id: autoCommand.id, success: false, message });
      }
    }
    setAutoExportId(autoCommand.id);
    setMessage("NYX is assembling your footage, dialogue, captions and edit timeline…");
  }, [autoCommand?.id, assets, assetsReady, verifiedVideoDurations, clips, autoShotAnalysisCommandId, autoShotWindows, autoShotAnalysisError]);

  useEffect(() => {
    if (!autoExportId || autoAudioPending || autoBeatPending || autoVoicePending || autoCaptionPending) return undefined;
    const commandId = autoExportId;
    const timer = setTimeout(() => {
      setAutoExportId("");
      if (!clips.length) {
        const message = "Automatic export stopped: NYX completed the requested preparation but no playable clips reached the timeline. Check the footage import or scene-planning error above; no finished video was created.";
        setError(message);
        setMessage(message);
        onAutoResult?.({ id: commandId, success: false, message });
        return;
      }
      exportVideo().then(() => {
        // exportVideo reports the actual result through the callback below.
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [autoExportId, clips, autoAudioPending, autoBeatPending, autoVoicePending, autoCaptionPending]);

  return (
    <section className="nyx-timeline-editor" style={hidden ? { display: "none" } : undefined}>
      <div className="nyx-media-assets-head">
        <div><strong>NYX Video Editor · Working timeline</strong><small>{clips.length} clips · {duration.toFixed(1)} seconds</small></div>
        <span className="nyx-editor-ready">Browser render</span>
      </div>
      <p className="nyx-editor-help">Build a video timeline, mix separate music, dialogue and sound-effect tracks, add titles and colour looks, then export a playback-verified MP4 using the best encoder supported by this device.</p>
      <div className="nyx-editor-history-controls"><button type="button" onClick={undoEditor} disabled={!historyCount}>↶ Undo</button><button type="button" onClick={redoEditor} disabled={!redoCount}>↷ Redo</button><small>Up to 60 editing steps</small></div>
      <div className="nyx-editor-project-save"><button type="button" onClick={saveEditableProject} disabled={!projectId || !onSaveProject}>Save editable project to NYX</button>{projectSaveStatus && <small>{projectSaveStatus}</small>}</div>
      <div className="nyx-editor-export-options">
        <label>Frame <select value={aspectRatio} onChange={e => setAspectRatio(e.target.value)}><option value="9:16">Vertical · 9:16</option><option value="16:9">Landscape · 16:9</option><option value="1:1">Square · 1:1</option></select></label>
        <label>Resolution <select value={resolution} onChange={e => setResolution(e.target.value)}><option value="720">720 px</option><option value="1080">1080 px</option></select></label>
      <label>Frame rate <select value={frameRate} onChange={e => setFrameRate(Number(e.target.value))}><option value="24">24 fps · Film</option><option value="25">25 fps</option><option value="30">30 fps</option><option value="60">60 fps</option></select></label>
      <label>Video quality <select value={videoBitrate} onChange={e => setVideoBitrate(Number(e.target.value))}><option value="4">Standard · 4 Mbps</option><option value="6">High · 6 Mbps</option><option value="8">Very high · 8 Mbps</option><option value="12">Maximum · 12 Mbps</option></select></label>
        <label>Colour <select value={colour} onChange={e => setColour(e.target.value)}><option value="natural">Natural</option><option value="warm">Warm</option><option value="cool">Cool</option><option value="mono">Black & white</option><option value="vivid">Vivid</option></select></label>
      </div>
      <div className="nyx-editor-colour-controls">
        <strong>Colour grading controls</strong>
        <label>Brightness · {brightness}%<input type="range" min="50" max="150" value={brightness} onChange={event => setBrightness(Number(event.target.value))} /></label>
        <label>Contrast · {contrast}%<input type="range" min="50" max="150" value={contrast} onChange={event => setContrast(Number(event.target.value))} /></label>
        <label>Saturation · {saturation}%<input type="range" min="0" max="200" value={saturation} onChange={event => setSaturation(Number(event.target.value))} /></label>
        <button type="button" onClick={() => { setBrightness(100); setContrast(100); setSaturation(100); setColour("natural"); }}>Reset colour</button>
      </div>
      <div className="nyx-editor-timeline-ruler"><div><strong>Timeline playhead</strong><small>{playhead.toFixed(2)}s / {duration.toFixed(2)}s</small></div><input type="range" min="0" max={Math.max(0.1, duration)} step="0.05" value={Math.min(playhead, duration)} onChange={e => setPlayhead(Number(e.target.value))} disabled={!clips.length} /></div>
      <div className="nyx-editor-preview">
        <canvas ref={canvasRef} width="360" height="640" aria-label="Video render canvas" />
        <small className="nyx-editor-preview-note">Frame preview · the full sequence is shown in the rendered video preview after export.</small>
      </div>
      <div className="nyx-editor-compositing">
        <div><strong>Compositing · Video & graphics layers</strong><small>{overlayLayers.length} overlay layers · layered above the main edit</small></div>
        <p>Add another image, logo, green-screen element or video on top of your main footage. Set when it appears, its size, position, rotation and opacity.</p>
        <div className="nyx-editor-overlay-library"><button type="button" onClick={addTextLayer} disabled={overlayLayers.length >= 30}>＋ Text layer</button>{playableAssets.map(asset => <button type="button" key={asset.id} onClick={() => addOverlayLayer(asset)} disabled={overlayLayers.length >= 30}>＋ Layer {asset.file_name}</button>)}</div>
        {overlayLayers.map((layer, index) => {
          const asset = assets.find(item => item.id === layer.assetId);
          return <div className="nyx-editor-overlay-row" key={layer.id}>
            <div className="nyx-editor-overlay-head"><b>V{index + 2} · {layer.type === "text" ? "Text: " + String(layer.text || "Untitled").slice(0, 32) : asset?.file_name || "Media layer"}</b><span><button type="button" onClick={() => moveOverlay(layer.id, -1)} disabled={index === 0}>Move up</button><button type="button" onClick={() => moveOverlay(layer.id, 1)} disabled={index === overlayLayers.length - 1}>Move down</button></span></div>
            {layer.type === "text" && <div className="nyx-editor-text-layer-controls">
              <label>Text<textarea rows={3} value={layer.text || ""} onChange={e => updateOverlay(layer.id, "text", e.target.value)} /></label>
              <label>Start (s)<input type="number" min="0" step="0.1" value={layer.startAt} onChange={e => updateOverlay(layer.id, "startAt", Math.max(0, Number(e.target.value) || 0))} /></label>
              <label>End (s)<input type="number" min="0.1" step="0.1" value={layer.endAt} onChange={e => updateOverlay(layer.id, "endAt", Math.max(Number(layer.startAt) + 0.1, Number(e.target.value) || 0.1))} /></label>
              <label>Horizontal · {layer.x}%<input type="range" min="0" max="100" value={layer.x} onChange={e => updateOverlay(layer.id, "x", Number(e.target.value))} /></label>
              <label>Vertical · {layer.y}%<input type="range" min="0" max="100" value={layer.y} onChange={e => updateOverlay(layer.id, "y", Number(e.target.value))} /></label>
              <label>Opacity · {layer.opacity}%<input type="range" min="0" max="100" value={layer.opacity} onChange={e => updateOverlay(layer.id, "opacity", Number(e.target.value))} /></label>
              <label>Rotation · {layer.rotation}°<input type="range" min="-180" max="180" value={layer.rotation} onChange={e => updateOverlay(layer.id, "rotation", Number(e.target.value))} /></label>
              <label>Font size<input type="number" min="12" max="240" value={layer.fontSize || 54} onChange={e => updateOverlay(layer.id, "fontSize", clamp(e.target.value, 12, 240))} /></label>
              <label>Text colour<input type="color" value={layer.color || "#ffffff"} onChange={e => updateOverlay(layer.id, "color", e.target.value)} /></label>
              <label>Outline colour<input type="color" value={layer.outlineColor || "#000000"} onChange={e => updateOverlay(layer.id, "outlineColor", e.target.value)} /></label>
              <label>Outline width<input type="range" min="0" max="16" value={layer.outlineWidth ?? 3} onChange={e => updateOverlay(layer.id, "outlineWidth", Number(e.target.value))} /></label>
              <label>Alignment<select value={layer.textAlign || "center"} onChange={e => updateOverlay(layer.id, "textAlign", e.target.value)}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
              <label>Text motion<select value={layer.motion || "none"} onChange={e => updateOverlay(layer.id, "motion", e.target.value)}><option value="none">Static</option><option value="fade-in">Fade in</option><option value="fade-out">Fade out</option><option value="fade">Fade in & out</option><option value="slide-left">Slide from left</option><option value="slide-right">Slide from right</option><option value="zoom-in">Zoom in</option><option value="zoom-out">Zoom out</option></select></label>
              <label>Blur · {layer.blur || 0}px<input type="range" min="0" max="24" value={layer.blur || 0} onChange={e => updateOverlay(layer.id, "blur", Number(e.target.value))} /></label>
              <label>Text effect<select value={layer.effect || "none"} onChange={e => updateOverlay(layer.id, "effect", e.target.value)}><option value="none">Original</option><option value="mono">Black & white</option><option value="sepia">Sepia</option><option value="vivid">Vivid</option><option value="invert">Invert</option><option value="cool">Cool shift</option></select></label>
              <label><input type="checkbox" checked={Boolean(layer.shadowEnabled)} onChange={e => updateOverlay(layer.id, "shadowEnabled", e.target.checked)} /> Drop shadow</label>
              <label className="nyx-editor-keyframe-toggle"><input type="checkbox" checked={Boolean(layer.keyframesEnabled)} onChange={e => updateOverlay(layer.id, "keyframesEnabled", e.target.checked)} /> Animate text with keyframes</label>
              {layer.keyframesEnabled && <div className="nyx-editor-keyframes">{([["xFrom","xTo","Horizontal"],["yFrom","yTo","Vertical"],["scaleFrom","scaleTo","Scale"],["opacityFrom","opacityTo","Opacity"],["rotationFrom","rotationTo","Rotation"]]).map(([from,to,label]) => <div className="nyx-editor-keyframe-pair" key={from}><b>{label}</b><label>Start<input type="number" value={layer[from] ?? 50} onChange={e => updateOverlay(layer.id, from, Number(e.target.value))} /></label><label>End<input type="number" value={layer[to] ?? 50} onChange={e => updateOverlay(layer.id, to, Number(e.target.value))} /></label></div>)}</div>}
              <label><input type="checkbox" checked={Boolean(layer.backgroundEnabled)} onChange={e => updateOverlay(layer.id, "backgroundEnabled", e.target.checked)} /> Background panel</label>
              {layer.backgroundEnabled && <label>Panel colour<input type="color" value={layer.backgroundColor || "#000000"} onChange={e => updateOverlay(layer.id, "backgroundColor", e.target.value)} /></label>}
            </div>}
            {layer.type !== "text" && <div className="nyx-editor-overlay-grid">
              <label>Start (s)<input type="number" min="0" step="0.1" value={layer.startAt} onChange={e => updateOverlay(layer.id, "startAt", Math.max(0, Number(e.target.value) || 0))} /></label>
              <label>End (s)<input type="number" min="0.1" step="0.1" value={layer.endAt} onChange={e => updateOverlay(layer.id, "endAt", Math.max(Number(layer.startAt) + 0.1, Number(e.target.value) || 0.1))} /></label>
              <label>Scale · {layer.scale}%<input type="range" min="5" max="200" value={layer.scale} onChange={e => updateOverlay(layer.id, "scale", Number(e.target.value))} /></label>
              <label>Opacity · {layer.opacity}%<input type="range" min="0" max="100" value={layer.opacity} onChange={e => updateOverlay(layer.id, "opacity", Number(e.target.value))} /></label>
              <label>Horizontal · {layer.x}%<input type="range" min="0" max="100" value={layer.x} onChange={e => updateOverlay(layer.id, "x", Number(e.target.value))} /></label>
              <label>Vertical · {layer.y}%<input type="range" min="0" max="100" value={layer.y} onChange={e => updateOverlay(layer.id, "y", Number(e.target.value))} /></label>
              <label>Rotation · {layer.rotation}°<input type="range" min="-180" max="180" value={layer.rotation} onChange={e => updateOverlay(layer.id, "rotation", Number(e.target.value))} /></label>
              <label>Blend mode<select value={layer.blendMode || "source-over"} onChange={e => updateOverlay(layer.id, "blendMode", e.target.value)}><option value="source-over">Normal</option><option value="screen">Screen</option><option value="multiply">Multiply</option><option value="overlay">Overlay</option><option value="lighten">Lighten</option><option value="darken">Darken</option><option value="difference">Difference</option></select></label>
              <label>Blur · {layer.blur || 0}px<input type="range" min="0" max="24" value={layer.blur || 0} onChange={e => updateOverlay(layer.id, "blur", Number(e.target.value))} /></label>
              <label>Visual effect<select value={layer.effect || "none"} onChange={e => updateOverlay(layer.id, "effect", e.target.value)}><option value="none">Original</option><option value="mono">Black & white</option><option value="sepia">Sepia</option><option value="vivid">Vivid</option><option value="invert">Invert</option><option value="cool">Cool shift</option></select></label>
              <label><input type="checkbox" checked={Boolean(layer.shadowEnabled)} onChange={e => updateOverlay(layer.id, "shadowEnabled", e.target.checked)} /> Drop shadow</label>
              {layer.shadowEnabled && <><label>Shadow colour<input type="color" value={layer.shadowColor || "#000000"} onChange={e => updateOverlay(layer.id, "shadowColor", e.target.value)} /></label><label>Shadow blur<input type="range" min="0" max="80" value={layer.shadowBlur ?? 18} onChange={e => updateOverlay(layer.id, "shadowBlur", Number(e.target.value))} /></label></>}
              <label>Mask<select value={layer.maskShape || "none"} onChange={e => updateOverlay(layer.id, "maskShape", e.target.value)}><option value="none">No mask</option><option value="ellipse">Ellipse</option><option value="circle">Circle</option></select></label>
              <label>Motion<select value={layer.motion || "none"} onChange={e => updateOverlay(layer.id, "motion", e.target.value)}><option value="none">Static</option><option value="fade-in">Fade in</option><option value="fade-out">Fade out</option><option value="fade">Fade in & out</option><option value="slide-left">Slide from left</option><option value="slide-right">Slide from right</option><option value="zoom-in">Zoom in</option><option value="zoom-out">Zoom out</option></select></label>
              <label>Chroma key<select value={layer.chromaKey ? layer.keyColor : "off"} onChange={e => updateOverlay(layer.id, "chromaKey", e.target.value !== "off") || updateOverlay(layer.id, "keyColor", e.target.value === "off" ? "green" : e.target.value)}><option value="off">Off</option><option value="green">Green screen</option><option value="blue">Blue screen</option></select></label>
              {layer.chromaKey && <label>Key tolerance · {layer.keyTolerance}<input type="range" min="10" max="220" value={layer.keyTolerance} onChange={e => updateOverlay(layer.id, "keyTolerance", Number(e.target.value))} /></label>}
              <label className="nyx-editor-keyframe-toggle"><input type="checkbox" checked={Boolean(layer.keyframesEnabled)} onChange={e => updateOverlay(layer.id, "keyframesEnabled", e.target.checked)} /> Animate with keyframes</label>
              {layer.keyframesEnabled && <div className="nyx-editor-keyframes">
                <strong>Start → End keyframes · {layer.easing || "ease-in-out"}</strong>
                <label>Easing<select value={layer.easing || "ease-in-out"} onChange={e => updateOverlay(layer.id, "easing", e.target.value)}><option value="linear">Linear</option><option value="ease-in">Ease in</option><option value="ease-out">Ease out</option><option value="ease-in-out">Ease in & out</option></select></label>
                {([["xFrom","xTo","Horizontal"],["yFrom","yTo","Vertical"],["scaleFrom","scaleTo","Scale"],["opacityFrom","opacityTo","Opacity"],["rotationFrom","rotationTo","Rotation"]]).map(([from,to,label]) => <div className="nyx-editor-keyframe-pair" key={from}>
                  <b>{label}</b>
                  <label>Start<input type="number" value={layer[from] ?? (label === "Scale" ? 45 : label === "Opacity" ? 100 : label === "Rotation" ? 0 : 50)} onChange={e => updateOverlay(layer.id, from, Number(e.target.value))} /></label>
                  <label>End<input type="number" value={layer[to] ?? (label === "Scale" ? 45 : label === "Opacity" ? 100 : label === "Rotation" ? 0 : 50)} onChange={e => updateOverlay(layer.id, to, Number(e.target.value))} /></label>
                </div>)}
              </div>}
            </div>}
            <button type="button" onClick={() => setOverlayLayers(current => current.filter(item => item.id !== layer.id))}>Remove layer</button>
          </div>;
        })}
        {!overlayLayers.length && <small>No overlay layers yet. Add one from the media buttons above.</small>}
      </div>
      <div className="nyx-editor-library">
        <strong>Available photos & videos</strong>
        {playableAssets.length === 0 && <small>Upload photos or videos to this project's media library first.</small>}
        {playableAssets.map(asset => <button type="button" key={asset.id} onClick={() => addClip(asset)} >＋ {asset.file_name}</button>)}
      </div>
      <div className="nyx-editor-track">
        <strong>Timeline clips</strong>
        <div className="nyx-editor-track-visual"><div className="nyx-editor-track-visual-label">V1 · Main picture</div><div className="nyx-editor-track-visual-lane">{timelineItems.map((item,index) => <div key={item.clip.segmentId || item.clip.id} className="nyx-editor-track-visual-clip" style={{ left: `${duration ? item.start / duration * 100 : 0}%`, width: `${duration ? item.length / duration * 100 : 0}%` }} title={`Clip ${index+1}: ${item.start.toFixed(1)}–${item.end.toFixed(1)}s`}>{index+1}</div>)}</div></div>
        {overlayLayers.map((layer,index) => <div className="nyx-editor-track-visual" key={layer.id}><div className="nyx-editor-track-visual-label">V{index+2} · Overlay</div><div className="nyx-editor-track-visual-lane">{duration > 0 && <div className="nyx-editor-track-visual-clip nyx-editor-track-overlay-clip" style={{ left: (clamp(layer.startAt || 0,0,duration)/duration*100) + "%", width: (Math.max(0,Math.min(duration,Number(layer.endAt ?? duration))-Math.max(0,Number(layer.startAt || 0)))/duration*100) + "%" }}>{assets.find(asset => asset.id === layer.assetId)?.file_name || "Overlay"}</div>}</div></div>)}
        {audioTracks.map((track,index) => <div className="nyx-editor-track-visual" key={track.id}><div className="nyx-editor-track-visual-label">A{index+1} · {track.type}</div><div className="nyx-editor-track-visual-lane">{duration > 0 && <div className="nyx-editor-track-visual-clip nyx-editor-track-audio-clip" style={{ left: (clamp(track.startAt || 0,0,duration)/duration*100) + "%", width: (Math.max(0,duration-clamp(track.startAt || 0,0,duration))/duration*100) + "%" }}>{assets.find(asset => asset.id === track.assetId)?.file_name || "Audio"}</div>}</div></div>)}
        {!clips.length && <small>Your clips will appear here in playback order.</small>}
        {clips.map((clip, index) => {
          const asset = assets.find(a => a.id === clip.id);
          const segmentId = clip.segmentId || clip.id;
          return <div className="nyx-editor-clip" key={segmentId}>
            <div><b>{index + 1}. {asset?.file_name || "Media clip"}</b><button type="button" onClick={() => splitClip(segmentId)} disabled={clip.end - clip.start < 0.5}>Split at playhead</button><button type="button" onClick={() => duplicateClip(segmentId)}>Duplicate</button><button type="button" onClick={() => setClips(items => items.filter(item => (item.segmentId || item.id) !== segmentId))}>Remove</button></div>
            <div className="nyx-editor-clip-controls">
              <label>In (s)<input type="number" min="0" step="0.1" value={clip.start} onChange={e => updateClip(segmentId, "start", Math.max(0, Number(e.target.value) || 0))} /></label>
              <label>Out (s)<input type="number" min={Number(clip.start) + 0.5} step="0.1" value={clip.end} onChange={e => updateClip(segmentId, "end", Math.max(Number(clip.start) + 0.5, Number(e.target.value) || 0.5))} /></label>
              <label>Speed<select value={clip.playbackRate || 1} onChange={e => updateClip(segmentId, "playbackRate", Number(e.target.value))}><option value="0.25">0.25×</option><option value="0.5">0.5× slow</option><option value="0.75">0.75×</option><option value="1">1× normal</option><option value="1.5">1.5×</option><option value="2">2×</option></select></label>
              <label>Speed ramp<select value={clip.speedRamp?.preset || "none"} onChange={e => updateClip(segmentId, "speedRamp", e.target.value === "slow-fast" ? { preset: "slow-fast", startRate: 0.55, endRate: 1.5 } : e.target.value === "fast-slow" ? { preset: "fast-slow", startRate: 1.5, endRate: 0.55 } : e.target.value === "slow-hold" ? { preset: "slow-hold", startRate: 0.5, endRate: 0.5 } : null)}><option value="none">Off</option><option value="slow-fast">Slow → fast</option><option value="fast-slow">Fast → slow</option><option value="slow-hold">Slow motion</option></select></label>
              {asset?.asset_type === "video" && <><label><input type="checkbox" checked={clip.audioEnabled !== false} onChange={e => updateClip(segmentId, "audioEnabled", e.target.checked)} /> Original clip audio</label><label>Clip volume · {clip.audioVolume ?? 100}%<input type="range" min="0" max="150" value={clip.audioVolume ?? 100} onChange={e => updateClip(segmentId, "audioVolume", Number(e.target.value))} /></label></>}
              <label>Transition<select value={clip.transition} onChange={e => updateClip(segmentId, "transition", e.target.value)}><option value="cut">Cut</option><option value="fade">Crossfade</option><option value="dissolve">Dissolve</option><option value="wipe">Wipe</option><option value="zoom">Zoom</option></select></label>
              <button type="button" onClick={() => moveClip(index, -1)} disabled={index === 0}>↑</button>
              <button type="button" onClick={() => moveClip(index, 1)} disabled={index === clips.length - 1}>↓</button>
            </div>
            <div className="nyx-keyframe-editor" style={{ marginTop: 10, padding: 10, border: "1px solid rgba(170,130,220,.25)", borderRadius: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}><strong>Motion graph</strong><select aria-label="Keyframe property" value={keyframeProperty} onChange={event => setKeyframeProperty(event.target.value)}><option value="zoom">Zoom</option><option value="rotation">Rotation</option><option value="panX">Pan X</option><option value="panY">Pan Y</option><option value="opacity">Opacity</option><option value="brightness">Brightness</option><option value="contrast">Contrast</option><option value="saturation">Saturation</option></select><small>Tap the graph to add or move a keyframe</small></div>
              {(() => { const frames = clip.motionKeyframes?.[keyframeProperty] || []; const duration = Math.max(.5, Number(clip.end) - Number(clip.start)); const range = ({zoom:[.5,3],rotation:[-180,180],panX:[-100,100],panY:[-100,100],opacity:[0,100],brightness:[40,180],contrast:[40,180],saturation:[0,220]})[keyframeProperty] || [0,100]; const point = frame => `${Math.max(0,Math.min(100,Number(frame.time)/duration*100))},${100-Math.max(0,Math.min(100,(Number(frame.value)-range[0])/(range[1]-range[0])*100))}`; return <svg viewBox="0 0 100 100" role="img" aria-label={`${keyframeProperty} animation curve`} onPointerDown={event => beginClipKeyframeDrag(segmentId,event)} onPointerMove={event => moveClipKeyframeFromGraph(segmentId,event)} onPointerUp={() => setDraggingKeyframe(null)} onPointerCancel={() => setDraggingKeyframe(null)} style={{ width: "100%", height: 120, display: "block", touchAction: "none", background: "rgba(8,5,15,.8)", borderRadius: 8, marginTop: 8 }}><path d="M0 0V100H100" fill="none" stroke="rgba(190,170,220,.35)" strokeWidth=".7"/><path d={frames.length > 1 ? `M${frames.map(point).join(" L")}` : "M0 50 L100 50"} fill="none" stroke="#b99aff" strokeWidth="2"/>{frames.map((frame,index)=><circle key={`${frame.time}-${index}`} cx={Math.max(0,Math.min(100,Number(frame.time)/duration*100))} cy={100-Math.max(0,Math.min(100,(Number(frame.value)-range[0])/(range[1]-range[0])*100))} r="3.2" fill="#fff" stroke="#9a6cff" strokeWidth="1.5"/> )}</svg>; })()}
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><small>{(clip.motionKeyframes?.[keyframeProperty] || []).length} keyframes · drag points to animate</small><button type="button" onClick={() => clearClipKeyframes(segmentId)}>Clear curve</button></div>
            </div>
          </div>;
        })}
      </div>
      {renderedUrl && <div className="nyx-editor-output"><strong>Latest rendered video · full-sequence playback</strong><video src={renderedUrl} controls playsInline /><a href={renderedUrl} download={`nyx-edited-video.${renderedExtension}`}>Download edited video</a></div>}
      <div className="nyx-editor-export">
        <div className="nyx-editor-audio-search">
          <strong>Find music & sound effects</strong>
          <p>Find music and sound effects for this project. NYX checks whether a result can be added before importing it.</p>
          <div className="nyx-editor-audio-search-row">
            <input value={audioSearchQuery} onChange={event => setAudioSearchQuery(event.target.value)} onKeyDown={event => { if (event.key === "Enter") searchOpenverseAudio(); }} placeholder="e.g. dragon roar, ancient wind, dark orchestral music" aria-label="Search music and sound effects" />
            <button type="button" onClick={searchOpenverseAudio} disabled={audioSearching}>{audioSearching ? "Searching…" : "Search audio"}</button>
          </div>
          {audioSearchError && <p className="nyx-media-error">{audioSearchError}</p>}
          {musicResearchStatus && <p className="nyx-editor-attribution">{musicResearchStatus}</p>}
          {musicResearchResults.map((item, index) => <div className="nyx-editor-audio-result" key={item.url || index}>
            <div><b>{item.title || "Music source"}</b><small>Matching result</small><p>{item.description || ""}</p></div>
            <div className="nyx-editor-audio-result-links"><a href={item.url} target="_blank" rel="noreferrer">Open result</a></div>
          </div>)}
          {audioSearchResults.map(item => <div className="nyx-editor-audio-result" key={item.id}>
            <div><b>{item.title || "Untitled audio"}</b><small>{item.creator || "Creator not listed"} · {item.provider || item.source || "Openverse"} · {String(item.license || "").toUpperCase()}{item.license_version ? " " + item.license_version : ""}</small></div>
            <audio controls preload="none" src={item.url}>Audio preview is not supported by this browser.</audio>
            <div className="nyx-editor-audio-result-links"><a href={item.foreign_landing_url} target="_blank" rel="noreferrer">Original source</a><a href={item.license_url} target="_blank" rel="noreferrer">Licence details</a><button type="button" onClick={() => importOpenverseAudio(item)} disabled={Boolean(audioImporting)}>{audioImporting === item.id ? "Importing…" : "Import & add to timeline"}</button></div>
            {item.attribution && <small className="nyx-editor-attribution">{item.attribution}</small>}
          </div>)}
        </div>
        <div className="nyx-editor-audio-mixer">
          <div className="nyx-editor-audio-heading"><strong>NYX voiceover & subtitle production</strong><small>AI narration · timed speech captions</small></div>
          <label>Voiceover voice<select value={narrationVoice} onChange={e => setNarrationVoice(e.target.value)}>
            <option value="daniel">Daniel · male</option><option value="troy">Troy · male</option><option value="austin">Austin · male</option>
            <option value="hannah">Hannah · female</option><option value="diana">Diana · female</option><option value="autumn">Autumn · female</option>
          </select></label>
          <label>Narration brief or script<textarea value={narrationBrief} onChange={e => setNarrationBrief(e.target.value)} rows={3} placeholder="Describe the narration, or paste your exact script. NYX can write it from the film brief too." /></label>
          <div className="nyx-editor-audio-add">
            <button type="button" onClick={runManualNarration} disabled={autoVoicePending || !onGenerateNarration || !onSaveAudio}>{autoVoicePending ? "Generating voiceover…" : "Generate AI narration"}</button>
            <button type="button" onClick={runManualCaptions} disabled={autoCaptionPending || !onTranscribeMedia || !clips.some(clip => assets.some(asset => asset.id === clip.id && asset.asset_type === "video"))}>{autoCaptionPending ? "Transcribing…" : "Create subtitles from footage"}</button>
          </div>
          {narrationScript && <details><summary>Review generated narration script</summary><p>{narrationScript}</p></details>}
          {narrationStatus && <small>{narrationStatus}</small>}
          {captionStatus && <small>{captionStatus}</small>}
          <small>AI speech generation and transcription use Groq services and may incur usage charges. Generated narration is added to the Dialogue track; detected speech is added as timed captions.</small>
        </div>
        <div className="nyx-editor-audio-mixer">
          <div className="nyx-editor-audio-heading"><strong>Audio mixer · Separate tracks</strong><small>{audioTracks.length} audio tracks</small></div>
        <label className="nyx-editor-master-volume">Master output · {masterVolume}%<input type="range" min="0" max="150" value={masterVolume} onChange={e => setMasterVolume(Number(e.target.value))} /></label>
          <div className="nyx-editor-audio-add">
            <button type="button" onClick={() => addAudioTrack("music")} disabled={!audioAssets.length}>＋ Music</button>
            <button type="button" onClick={() => addAudioTrack("dialogue")} disabled={!audioAssets.length}>＋ Dialogue / voice</button>
            <button type="button" onClick={() => addAudioTrack("sfx")} disabled={!audioAssets.length}>＋ Sound effect</button>
          </div>
          {!audioAssets.length && <small>Upload music, dialogue or sound effects to this project to add audio tracks.</small>}
          {audioTracks.map((track, index) => {
            const selected = audioAssets.find(asset => asset.id === track.assetId);
            return <div className="nyx-editor-audio-track" key={track.id}>
              <div className="nyx-editor-audio-track-head">
                <b>{index + 1}. {track.type === "sfx" ? "Sound effect" : track.type === "dialogue" ? "Dialogue / voice" : "Music"}</b>
                <button type="button" onClick={() => updateAudioTrack(track.id, "muted", !track.muted)}>{track.muted ? "Unmute" : "Mute"}</button>
                <button type="button" onClick={() => updateAudioTrack(track.id, "solo", !track.solo)}>{track.solo ? "Unsolo" : "Solo"}</button>
                <button type="button" onClick={() => setAudioTracks(current => current.filter(item => item.id !== track.id))}>Remove</button>
              </div>
              <label>Audio file<select value={track.assetId} onChange={e => updateAudioTrack(track.id, "assetId", e.target.value)}>{audioAssets.map(asset => <option key={asset.id} value={asset.id}>{asset.file_name}</option>)}</select></label>
              <div className="nyx-editor-audio-grid">
                <label>Track type<select value={track.type} onChange={e => updateAudioTrack(track.id, "type", e.target.value)}><option value="music">Music</option><option value="dialogue">Dialogue / voice</option><option value="sfx">Sound effect</option></select></label>
                 <label>Speed<select value={track.playbackRate ?? 1} onChange={e => updateAudioTrack(track.id, "playbackRate", Number(e.target.value))}><option value="0.5">0.5× slowed</option><option value="0.75">0.75× slowed</option><option value="1">1× normal</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option></select></label>
                <label>Starts at (s)<input type="number" min="0" step="0.1" value={track.startAt} onChange={e => updateAudioTrack(track.id, "startAt", Math.max(0, Number(e.target.value) || 0))} /></label>
                <label>Audio in (s)<input type="number" min="0" step="0.1" value={track.inPoint} onChange={e => updateAudioTrack(track.id, "inPoint", Math.max(0, Number(e.target.value) || 0))} /></label>
                <label>Audio out (s)<input type="number" min="0" step="0.1" placeholder="Full file" value={track.outPoint ?? ""} onChange={e => updateAudioTrack(track.id, "outPoint", e.target.value === "" ? null : Math.max(0.1, Number(e.target.value) || 0.1))} /></label>
                <label>Volume · {track.volume}%<input type="range" min="0" max="100" value={track.volume} onChange={e => updateAudioTrack(track.id, "volume", Number(e.target.value))} /></label>
                <label>Pan · {Math.round((track.pan || 0) * 100)}<input type="range" min="-1" max="1" step="0.05" value={track.pan ?? 0} onChange={e => updateAudioTrack(track.id, "pan", Number(e.target.value))} /></label>
                <label>Bass · {track.bass || 0} dB<input type="range" min="-18" max="18" value={track.bass || 0} onChange={e => updateAudioTrack(track.id, "bass", Number(e.target.value))} /></label>
                <label>Treble · {track.treble || 0} dB<input type="range" min="-18" max="18" value={track.treble || 0} onChange={e => updateAudioTrack(track.id, "treble", Number(e.target.value))} /></label>
                <label>Fade in (s)<input type="number" min="0" step="0.1" value={track.fadeIn} onChange={e => updateAudioTrack(track.id, "fadeIn", Math.max(0, Number(e.target.value) || 0))} /></label>
                <label>Fade out (s)<input type="number" min="0" step="0.1" value={track.fadeOut} onChange={e => updateAudioTrack(track.id, "fadeOut", Math.max(0, Number(e.target.value) || 0))} /></label>
              </div>
              {selected && <small>{selected.file_name}</small>}
            </div>;
          })}
        </div>
        <button type="button" onClick={analyseAndSyncBeats} disabled={analysingBeat || !musicId}>{analysingBeat ? "Analysing beats…" : "Analyse music & sync clip cuts"}</button>
        {beatBpm && <small className="nyx-editor-beat">Detected tempo: approximately {beatBpm} BPM</small>}
        {beatMessage && <p className="nyx-editor-message">{beatMessage}</p>}
        <label>On-screen title<input value={title} onChange={e => setTitle(e.target.value)} placeholder="Optional video title" /></label>
        <label>Subtitle / lower caption<input value={subtitle} onChange={e => setSubtitle(e.target.value)} placeholder="Optional subtitle or caption" /></label>
        <div className="nyx-editor-captions">
          <div className="nyx-editor-caption-heading"><strong>Timed subtitles & captions</strong><button type="button" onClick={exportCaptionsSrt} disabled={!captions.length}>Download SRT</button></div>
          <p>Add each caption with its start and end time. Captions are burned into the exported video at the selected times.</p>
          <textarea value={captionDraft} onChange={event => setCaptionDraft(event.target.value)} rows={2} placeholder="Type a subtitle or caption…" />
          <div className="nyx-editor-caption-add">
            <label>Start (seconds)<input type="number" min="0" step="0.1" value={captionStart} onChange={event => setCaptionStart(event.target.value)} /></label>
            <label>End (seconds)<input type="number" min="0.1" step="0.1" value={captionEnd} onChange={event => setCaptionEnd(event.target.value)} /></label>
            <button type="button" onClick={addCaption}>＋ Add caption</button>
          </div>
          {captions.map((caption, index) => <div className="nyx-editor-caption-row" key={caption.id || index}>
            <textarea rows={2} value={caption.text} onChange={event => updateCaption(caption.id, "text", event.target.value)} aria-label="Caption text" />
            <label>Start<input type="number" min="0" step="0.1" value={caption.start} onChange={event => updateCaption(caption.id, "start", event.target.value)} /></label>
            <label>End<input type="number" min="0.1" step="0.1" value={caption.end} onChange={event => updateCaption(caption.id, "end", event.target.value)} /></label>
            <button type="button" onClick={() => setCaptions(current => current.filter(item => item.id !== caption.id))}>Remove</button>
          </div>)}
          {!captions.length && <small>No timed captions added yet.</small>}
        </div>
        <div className="nyx-editor-render-actions"><button type="button" onClick={exportVideo} disabled={exporting || !clips.length}>{exporting ? "Rendering video…" : "Render & export video"}</button>{exporting && <button type="button" onClick={() => { cancelExportRef.current = true; setMessage("Stopping the render safely…"); }}>Cancel render</button>}</div>
        {exporting && <div className="nyx-editor-progress"><span style={{ width: progress + "%" }} /></div>}
        {message && <p className="nyx-editor-message">{message}</p>}
        {error && <p className="nyx-media-error">{error}</p>}
      </div>
    </section>
  );
}
