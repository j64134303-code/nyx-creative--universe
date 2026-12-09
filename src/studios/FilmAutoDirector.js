// NYX Auto Director: turn long source files into an edited sequence of short, non-repeating shots.
// This is a deterministic editorial assembly pass; it never claims to understand visual events
// that have not been inspected by a connected vision model.
const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || min));

export function inferTargetRuntime(prompt, availableSeconds) {
  const text = String(prompt || "").toLowerCase();
  const match = text.match(/\b(\d+(?:\.\d+)?)\s*[- ]?\s*(minutes?|mins?|seconds?|secs?)\b/i);
  if (match) {
    const afterMatch = text.slice((match.index || 0) + match[0].length);
    const isPerClipDuration = /^\s*(?:each|per\s+(?:clip|photo|image|shot))\b/i.test(afterMatch);
    if (!isPerClipDuration) {
      const amount = Number(match[1]);
      return clamp(/min/i.test(match[2]) ? amount * 60 : amount, 15, 3600);
    }
  }
  if (/\b(feature|documentary|full film|film|long.?form|short film)\b/.test(text)) return 180;
  if (/\b(reel|shorts?|tiktok|instagram)\b/.test(text)) return 60;
  return Math.min(180, Math.max(15, Number(availableSeconds) || 60));
}


export async function analyzeVideoShotWindows(url, duration, options = {}) {
  const shotLength = clamp(options.shotLength || 5, 2, 12);
  const fallback = () => {
    const windows = [];
    for (let start = 0; start + 1.5 <= duration; start += shotLength) {
      windows.push({ start, end: Math.min(duration, start + shotLength), score: 0, semanticScore: 0, analysisMode: "deterministic" });
    }
    return windows;
  };
  if (typeof document === "undefined" || !url || !(duration > 0)) throw new Error("NYX cannot inspect this source video in the current browser.");
  if (typeof options.onAnalyzeFrames !== "function") {
    if (options.allowDeterministicFallback) return fallback();
    throw new Error("NYX's visual scene-analysis service is not connected.");
  }

  const video = document.createElement("video");
  const canvas = document.createElement("canvas");
  canvas.width = 384;
  canvas.height = 216;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("NYX could not initialise the video frame analyser.");
  video.crossOrigin = "anonymous";
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;

  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Video analysis timed out while loading a source.")), 15000);
      video.onloadedmetadata = () => { clearTimeout(timeout); resolve(); };
      video.onerror = () => { clearTimeout(timeout); reject(new Error("A source video could not be decoded for scene analysis.")); };
      video.src = url;
      video.load();
    });

    const sampleTimes = [0.12, 0.5, 0.88].map(ratio => Math.min(Math.max(0, duration - 0.2), duration * ratio));
    const frames = [];
    let sourceFramesReady = false;
    for (let index = 0; index < sampleTimes.length; index += 1) {
      const time = sampleTimes[index];
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("NYX could not seek to a source frame for scene analysis.")), 5000);
        video.onseeked = () => { clearTimeout(timeout); resolve(); };
        video.onerror = () => { clearTimeout(timeout); reject(new Error("NYX could not read a source frame for scene analysis.")); };
        video.currentTime = time;
      });
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push({ frameId: String(index), time, image: canvas.toDataURL("image/jpeg", 0.5) });
    }
    sourceFramesReady = frames.length === sampleTimes.length;

    const annotations = [];
    for (let offset = 0; offset < frames.length; offset += 3) {
      const analysed = await options.onAnalyzeFrames({
        prompt: String(options.prompt || "").slice(0, 1000),
        frames: frames.slice(offset, offset + 3).map(({ frameId, image }) => ({ frameId, image }))
      });
      const batch = Array.isArray(analysed?.frames) ? analysed.frames : [];
      if (batch.length !== Math.min(3, frames.length - offset) || batch.some(item => !Number.isFinite(Number(item.relevance)))) {
        throw new Error("NYX's scene-analysis service returned incomplete frame assessments.");
      }
      annotations.push(...batch);
    }

    const windows = [];
    for (let start = 0; start + 1.5 <= duration; start += shotLength) {
      const end = Math.min(duration, start + shotLength);
      const centre = start + (end - start) / 2;
      const nearestIndex = frames.reduce((best, frame, index) =>
        Math.abs(frame.time - centre) < Math.abs(frames[best].time - centre) ? index : best, 0);
      const annotation = annotations[nearestIndex];
      const relevance = clamp(Number(annotation.relevance) || 0, 0, 5);
      const quality = clamp(Number(annotation.quality) || 0, 0, 5);
      const semanticScore = relevance * 0.8 + quality * 0.2;
      windows.push({
        start,
        end,
        score: semanticScore,
        semanticScore,
        scene: String(annotation.description || "").slice(0, 240),
        category: String(annotation.category || "other").slice(0, 48),
        relevance,
        quality
      });
    }
    return windows.sort((left, right) => right.semanticScore - left.semanticScore || left.start - right.start);
  } catch (error) {
    // Deterministic cuts are safe only after the source has decoded and all
    // requested frames were extracted. Never disguise a broken source file
    // or failed seek as a successful scene analysis.
    if (options.allowDeterministicFallback && sourceFramesReady) return fallback();
    throw new Error(error?.message || "NYX could not complete visual scene analysis.");
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
}

export function buildAutomaticEditPlan(assets, durations, options = {}) {
  const prompt = String(options.prompt || "").toLowerCase();
  const fast = /energetic|exciting|fast.?paced|action|quick cuts|beat.?sync/.test(prompt);
  const emotional = /emotional|sad|sorrow|rage|grief|reflective/.test(prompt);
  const cinematic = /cinematic|documentary|storytelling|dramatic|film look/.test(prompt);
  const shotLength = fast ? 3.2 : emotional ? 5.8 : cinematic ? 5.2 : 4.4;
  const sources = (Array.isArray(assets) ? assets : []).map(asset => {
    const rawDuration = asset.asset_type === "image"
      ? shotLength
      : Number(durations?.[asset.id] ?? asset.metadata?.durationSeconds ?? asset.metadata?.duration ?? 0);
    const duration = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0;
    return { asset, duration };
  }).filter(item => item.asset?.signedUrl && (item.asset.asset_type === "image" || item.duration >= 1.5));
  const availableSeconds = sources.reduce((sum, item) => sum + item.duration, 0);
  const requestedDuration = Number(options.targetDuration);
  const targetSeconds = clamp(Number.isFinite(requestedDuration) && requestedDuration > 0
    ? requestedDuration
    : inferTargetRuntime(prompt, availableSeconds), 15, 3600);
  if (!sources.length) return { clips: [], availableSeconds: 0, targetSeconds, plannedSeconds: 0, complete: false };

  const pools = sources.map(({ asset, duration }) => {
    if (asset.asset_type === "image") return [{ start: 0, end: shotLength, score: 0 }];
    const analysed = options.shotWindowsByAsset?.[asset.id];
    if (Array.isArray(analysed) && analysed.length) return [...analysed].sort((left, right) =>
      Number(right.semanticScore ?? right.score ?? 0) - Number(left.semanticScore ?? left.score ?? 0) || left.start - right.start
    );
    const windows = [];
    for (let start = 0; start + 1.5 <= duration; start += shotLength) {
      windows.push({ start, end: Math.min(duration, start + shotLength), score: 0 });
    }
    if (!windows.length && duration > 0) windows.push({ start: 0, end: duration, score: 0 });
    return windows;
  });
  const semanticWindows = pools.flat().filter(window => Number.isFinite(Number(window.relevance)));
  if (semanticWindows.length) {
    const bestRelevance = Math.max(...semanticWindows.map(window => Number(window.relevance)));
    if (bestRelevance < 2.5) {
      return { clips: [], availableSeconds, targetSeconds, plannedSeconds: 0, complete: false, noRelevantScenes: true };
    }
    for (let index = 0; index < pools.length; index += 1) {
      pools[index] = pools[index].filter(window => Number(window.relevance) >= 2.0);
    }
  }

  const cursors = pools.map(() => 0);
  const clips = [];
  let runtime = 0;
  let round = 0;
  const maxShots = 120;
  while (runtime < targetSeconds - 0.25 && clips.length < maxShots) {
    let added = false;
    for (let offset = 0; offset < sources.length && runtime < targetSeconds - 0.25; offset += 1) {
      const index = (round + offset) % sources.length;
      const window = pools[index][cursors[index]];
      if (!window) continue;
      const asset = sources[index].asset;
      const sourceLength = window.end - window.start;
      const remaining = targetSeconds - runtime;
      const playbackRate = asset.asset_type === "video" && /slow motion|slow.?mo|half speed/.test(prompt) && clips.length % 5 === 2 ? 0.75 : 1;
      const visibleLength = Math.min(sourceLength / playbackRate, remaining);
      const sourceEnd = Math.min(window.end, window.start + visibleLength * playbackRate);
      if (sourceEnd - window.start < 0.5) continue;
      const shotIndex = clips.length;
      clips.push({
        id: asset.id,
        segmentId: "nyx-director-shot-" + String(options.commandId || "auto") + "-" + shotIndex,
        start: window.start,
        end: sourceEnd,
        playbackRate,
        speedRamp: null,
        transition: shotIndex === 0 ? "cut" : (fast ? (shotIndex % 4 === 0 ? "wipe" : "cut") : (shotIndex % 3 === 0 ? "dissolve" : "fade")),
        audioEnabled: true,
        audioVolume: options.wantsNarration ? 32 : 45,
        fitMode: "cover",
        zoom: 1
      });
      runtime += (sourceEnd - window.start) / playbackRate;
      cursors[index] += 1;
      added = true;
    }
    if (!added) break;
    round = (round + 1) % sources.length;
  }
  return {
    clips,
    availableSeconds,
    targetSeconds,
    plannedSeconds: runtime,
    complete: runtime >= targetSeconds - 0.75,
    noRelevantScenes: false
  };
}
