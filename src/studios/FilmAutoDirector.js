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
    if (asset.asset_type === "image") return [{ start: 0, end: shotLength }];
    const windows = [];
    for (let start = 0; start + 1.5 <= duration; start += shotLength) {
      windows.push({ start, end: Math.min(duration, start + shotLength) });
    }
    if (!windows.length && duration > 0) windows.push({ start: 0, end: duration });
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
