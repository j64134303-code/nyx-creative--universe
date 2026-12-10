const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || min));

function normalizePalette(value) {
  const colors = Array.isArray(value) ? value.filter(item => typeof item === "string" && /^#[0-9a-f]{6}$/i.test(item)).slice(0, 5) : [];
  return colors.length >= 2 ? colors : ["#10091f", "#35205d", "#8b5cf6", "#d8b4fe"];
}

function drawProceduralScene(ctx, width, height, palette, spec = {}) {
  const gradient = ctx.createLinearGradient(0, 0, width * 0.35, height);
  palette.forEach((color, index) => gradient.addColorStop(index / Math.max(1, palette.length - 1), color));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(width * 0.72, height * 0.3, 0, width * 0.72, height * 0.3, width * 0.78);
  glow.addColorStop(0, "rgba(255,255,255,0.22)");
  glow.addColorStop(0.35, "rgba(196,160,255,0.10)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const sceneType = String(spec.sceneType || "abstract").toLowerCase();
  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.strokeStyle = spec.lineColor || "#ffffff";
  ctx.lineWidth = Math.max(1, width / 720);
  for (let index = 0; index < 12; index += 1) {
    const y = height * (0.12 + index * 0.075);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(width * 0.28, y - height * 0.08, width * 0.66, y + height * 0.08, width, y - height * 0.02);
    ctx.stroke();
  }
  ctx.restore();

  if (sceneType === "landscape" || sceneType === "cinematic") {
    const horizon = height * 0.66;
    const sun = ctx.createRadialGradient(width * 0.72, horizon - height * 0.12, 0, width * 0.72, horizon - height * 0.12, height * 0.2);
    sun.addColorStop(0, "rgba(255,230,190,0.85)");
    sun.addColorStop(0.25, "rgba(255,190,150,0.24)");
    sun.addColorStop(1, "rgba(255,190,150,0)");
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, width, height);
    for (let layer = 0; layer < 4; layer += 1) {
      ctx.beginPath();
      ctx.moveTo(0, horizon + layer * height * 0.045);
      for (let x = 0; x <= width; x += width / 8) {
        const y = horizon + layer * height * 0.045 - Math.sin((x / width) * Math.PI * (1.3 + layer * 0.25)) * height * (0.07 + layer * 0.025);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(width, height);
      ctx.lineTo(0, height);
      ctx.closePath();
      ctx.fillStyle = palette[Math.min(layer + 1, palette.length - 1)];
      ctx.globalAlpha = 0.24 + layer * 0.1;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else {
    for (let index = 0; index < 7; index += 1) {
      const x = width * (0.08 + ((index * 37) % 86) / 100);
      const y = height * (0.12 + ((index * 23) % 72) / 100);
      const radius = width * (0.035 + (index % 3) * 0.018);
      const orb = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.3, 0, x, y, radius);
      orb.addColorStop(0, "rgba(255,255,255,0.25)");
      orb.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = orb;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const vignette = ctx.createRadialGradient(width / 2, height / 2, width * 0.15, width / 2, height / 2, Math.max(width, height) * 0.72);
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(0,0,0,0.42)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);
}

export async function createProceduralFilmVisual({ prompt = "", visualSpec = {}, aspectRatio = "9:16" } = {}) {
  if (typeof document === "undefined") throw new Error("Native visual creation requires a browser canvas.");
  const ratio = aspectRatio === "16:9" ? 16 / 9 : aspectRatio === "1:1" ? 1 : 9 / 16;
  const width = ratio > 1 ? 1280 : ratio === 1 ? 900 : 720;
  const height = Math.round(width / ratio);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("NYX could not create a native visual canvas.");
  const palette = normalizePalette(visualSpec.palette);
  drawProceduralScene(context, width, height, palette, visualSpec);
  const grain = context.createImageData(width, height);
  for (let index = 0; index < grain.data.length; index += 4) {
    const value = Math.floor(Math.random() * 18);
    grain.data[index] = value;
    grain.data[index + 1] = value;
    grain.data[index + 2] = value;
    grain.data[index + 3] = 12;
  }
  context.putImageData(grain, 0, 0);
  const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("NYX could not encode the generated visual.")), "image/png"));
  const safeName = String(visualSpec.name || "nyx-generated-scene").replace(/[^a-z0-9_-]+/gi, "-").slice(0, 60);
  return new File([blob], safeName + ".png", { type: "image/png" });
}

export function resolveFilmVisualDuration(command, fallback = 10) {
  const requested = Number(command?.targetDuration);
  const fallbackValue = Number(fallback);
  return clamp(Number.isFinite(requested) && requested > 0 ? requested : fallbackValue, 0.5, 1800);
}


/**
 * Route generic video generation into NYX's local Film composition pipeline.
 * This conversion does not invoke an external or paid video provider.
 */
/** Recognize an explicit creator request to produce a video, independent of planner output. */
export function isExplicitFilmVideoCreationRequest(message = "") {
  const brief = String(message || "").trim();
  if (!brief) return false;
  const asksToCreate = /\\b(?:create|make|generate|produce|render|build)\\b/i.test(brief);
  const namesVideo = /\\b(?:video|film|clip|mp4)\\b/i.test(brief);
  const isDiscussionOnly = /\\b(?:why|what|how|explain|discuss|plan)\\b/i.test(brief) && !asksToCreate;
  return asksToCreate && namesVideo && !isDiscussionOnly;
}

/** Build a deterministic local Film work order when the AI planner returns no usable operations. */
export function createLocalFilmVideoFallbackOperation(message = "", fallbackDuration = 30) {
  const brief = String(message || "").trim();
  if (!brief) return null;
  const durationMatch = brief.match(/\b(\d+(?:\.\d+)?)\s*[- ]?\s*(?:seconds?|secs?|s)\b/i);
  const parsedDuration = durationMatch ? Number(durationMatch[1]) : Number(fallbackDuration);
  const targetDuration = Math.max(0.5, Math.min(3600, Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : 30));
  const aspectRatio = /\b16\s*:\s*9\b|\bhorizontal\b|\blandscape\b/i.test(brief)
    ? "16:9"
    : /\b1\s*:\s*1\b|\bsquare\b/i.test(brief) ? "1:1" : "9:16";
  const titleMatch = brief.match(/\b(?:titled|called)\s+[“\"']?([^”\"'\n.]{2,100})/i);
  const title = titleMatch?.[1]?.trim() || "NYX Film Production";
  return {
    studioId: "film", operation: "create_timeline",
    parameters: { title, prompt: brief.slice(0, 5000), targetDuration, aspectRatio, outputFormat: "mp4", createVisuals: true, visualSpec: { name: "nyx-local-film-scene", sceneType: "cinematic" } },
    dependsOn: []
  };
}

export function routeFilmVideoOperationToLocal(operation, fallbackDuration = 30) {
  if (!operation || operation.studioId !== "film" || operation.operation !== "generate_video") return operation;
  const parameters = operation.parameters && typeof operation.parameters === "object" ? operation.parameters : {};
  const requested = Number(parameters.targetDuration ?? parameters.durationSeconds ?? parameters.duration ?? fallbackDuration);
  const targetDuration = Math.max(0.5, Math.min(3600, Number.isFinite(requested) && requested > 0 ? requested : fallbackDuration));
  const aspectRatio = ["9:16", "16:9", "1:1"].includes(parameters.aspectRatio) ? parameters.aspectRatio : "9:16";
  return { ...operation, operation: "create_timeline", parameters: { ...parameters, createVisuals: true, targetDuration, aspectRatio, outputFormat: "mp4" } };
}
