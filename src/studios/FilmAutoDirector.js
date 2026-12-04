// NYX Auto Director: turn long source files into an edited sequence of short, non-repeating shots.
// This is a deterministic editorial assembly pass; it never claims to understand visual events
// that have not been inspected by a connected vision model.
const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || min));

export function inferTargetRuntime(prompt, availableSeconds) {
  const text = String(prompt || "").toLowerCase();
  const match = text.match(/(?:at least|minimum|min(?:imum)?|for|make it|create(?: a)?|make(?: a)?)\s*(\d+(?:\.\d+)?)\s*(minutes?|mins?|seconds?|secs?)/i);
  if (match) {
    const amount = Number(match[1]);
    return clamp(/min/i.test(match[2]) ? amount * 60 : amount, 15, 3600);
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
      windows.push({ start, end: Math.min(duration, start + shotLength), score: 0 });
    }
    return windows.slice(0, 40);
  };
  if (typeof document === "undefined" || !url || !(duration > 0)) return fallback();
  const video = document.createElement("video");
  const canvas = document.createElement("canvas");
  canvas.width = 64; canvas.height = 36;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return fallback();
  video.crossOrigin = "anonymous"; video.preload = "auto"; video.muted = true; video.playsInline = true;
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Video analysis timed out.")), 12000);
      video.onloadedmetadata = () => { clearTimeout(timeout); resolve(); };
      video.onerror = () => { clearTimeout(timeout); reject(new Error("Video metadata could not be read.")); };
      video.src = url; video.load();
    });
    const sampleCount = Math.min(12, Math.max(4, Math.ceil(duration / 30)));
    const samples = [];
    let previous = null;
    for (let index = 0; index < sampleCount; index += 1) {
      const time = Math.min(Math.max(0, duration - 0.15), duration * (index + 0.5) / sampleCount);
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("Frame seek timed out.")), 5000);
        video.onseeked = () => { clearTimeout(timeout); resolve(); };
        video.onerror = () => { clearTimeout(timeout); reject(new Error("Frame seek failed.")); };
        video.currentTime = time;
      });
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let sum = 0, sumSquares = 0, edge = 0, motion = 0, count = 0;
      const luminance = new Float32Array(canvas.width * canvas.height);
      for (let pixel = 0, offset = 0; pixel < luminance.length; pixel += 1, offset += 4) {
        const value = (pixels[offset] * 0.2126 + pixels[offset + 1] * 0.7152 + pixels[offset + 2] * 0.0722) / 255;
        luminance[pixel] = value; sum += value; sumSquares += value * value;
        if (pixel % canvas.width) edge += Math.abs(value - luminance[pixel - 1]);
        if (previous) motion += Math.abs(value - previous[pixel]);
        count += 1;
      }
      const mean = sum / count;
      const variance = Math.sqrt(Math.max(0, sumSquares / count - mean * mean));
      const edgeScore = edge / Math.max(1, count - canvas.height);
      const motionScore = previous ? motion / count : 0;
      samples.push({ time, score: variance * 0.35 + edgeScore * 0.25 + motionScore * 0.4 });
      previous = luminance;
    }
    const candidates = [];
    for (let start = 0; start + 1.5 <= duration; start += shotLength) {
      const centre = start + Math.min(shotLength, duration - start) / 2;
      const nearest = samples.reduce((best, sample) => Math.abs(sample.time - centre) < Math.abs(best.time - centre) ? sample : best, samples[0]);
      candidates.push({ start, end: Math.min(duration, start + shotLength), score: nearest?.score || 0 });
    }
    return candidates.sort((a, b) => b.score - a.score || a.start - b.start).slice(0, 40);
  } catch {
    // Cross-origin sources may block canvas inspection. Fall back to spaced shots without claiming visual analysis.
    return fallback();
  } finally {
    video.pause(); video.removeAttribute("src"); video.load();
  }
}

export function buildAutomaticEditPlan(assets, durations, options = {}) {
  const prompt = String(options.prompt || "").toLowerCase();
  const fast = /energetic|exciting|fast.?paced|action|quick cuts|beat.?sync/.test(prompt);
  const emotional = /emotional|sad|sorrow|rage|grief|reflective/.test(prompt);
  const cinematic = /cinematic|documentary|storytelling|dramatic|film look/.test(prompt);
  const shotLength = fast ? 3.2 : emotional ? 5.8 : cinematic ? 5.2 : 4.4;
  const sources = (Array.isArray(assets) ? assets : []).map(asset => {
    const duration = asset.asset_type === "image"
      ? shotLength
      : Number(durations?.[asset.id] || asset.metadata?.durationSeconds || asset.metadata?.duration || 0);
    return { asset, duration };
  }).filter(item => item.asset?.signedUrl && (item.asset.asset_type === "image" || item.duration >= 1.5));
  const availableSeconds = sources.reduce((sum, item) => sum + item.duration, 0);
  const targetSeconds = clamp(options.targetDuration || inferTargetRuntime(prompt, availableSeconds), 15, 3600);
  if (!sources.length) return { clips: [], availableSeconds: 0, targetSeconds, complete: false };

  const pools = sources.map(({ asset, duration }) => {
    if (asset.asset_type === "image") return [{ start: 0, end: shotLength, score: 0 }];
    const analysed = options.shotWindowsByAsset?.[asset.id];
    if (Array.isArray(analysed) && analysed.length) return analysed;
    const windows = [];
    for (let start = 0; start + 1.5 <= duration; start += shotLength) {
      windows.push({ start, end: Math.min(duration, start + shotLength), score: 0 });
    }
    if (!windows.length && duration > 0) windows.push({ start: 0, end: duration, score: 0 });
    return windows;
  });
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
    complete: runtime >= targetSeconds - 0.75
  };
}
