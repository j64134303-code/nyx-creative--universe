const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || min));

function normalizePalette(value) {
  const colors = Array.isArray(value) ? value.filter(item => typeof item === "string" && /^#[0-9a-f]{6}$/i.test(item)).slice(0, 5) : [];
  return colors.length >= 2 ? colors : ["#10091f", "#35205d", "#8b5cf6", "#d8b4fe"];
}

function drawDirectedCharacters(ctx, width, height, spec = {}) {
  const characters = Array.isArray(spec.characters) ? spec.characters.slice(0, 6) : [];
  if (!characters.length) return;
  const shot = String(spec.shotType || "").toLowerCase();
  const close = /close|portrait|detail/.test(shot);
  const scale = close ? 1.45 : /wide|establishing/.test(shot) ? 0.78 : 1;
  const floorY = height * 0.82;
  characters.forEach((character, index) => {
    const count = characters.length;
    const fallbackX = count === 1 ? 0.5 : 0.24 + (index / Math.max(1, count - 1)) * 0.52;
    const blocking = String(character.blocking || "").toLowerCase();
    const x = width * (/left/.test(blocking) ? 0.28 : /right/.test(blocking) ? 0.72 : fallbackX);
    const y = floorY - (index % 2) * height * 0.035;
    const h = height * 0.23 * scale, head = h * 0.17, limb = h * 0.27;
    const action = String(character.action || spec.action || "").toLowerCase();
    const running = /run|sprint|charge|rush/.test(action);
    const walking = /walk|approach|advance|move forward/.test(action);
    const kneeling = /kneel|crouch|duck|hide|plant|dig|bury/.test(action);
    const conflict = /confront|fight|strike|attack|defend|protect|draw weapon|sword|shield/.test(action);
    const raised = /raise|signal|surrender|defend|point|reach|wave|hold up/.test(action) || conflict;
    const fallen = /fall|collapse|wounded|down/.test(action);
    const embrace = /embrace|hug|hold each other/.test(action);
    const turn = /turn|look back|look toward/.test(action);
    const swing = running ? 0.72 : walking ? 0.35 : 0;
    const phase = index * 0.7;
    const cloth = /^#[0-9a-f]{6}$/i.test(character.wardrobeColor || "") ? character.wardrobeColor : "#62516f";
    const emotion = String(character.emotion || "").toLowerCase();
    ctx.save(); ctx.translate(x, y);
    if (fallen) ctx.rotate(-0.72);
    else if (/fear|terrified|grief|exhausted/.test(emotion)) ctx.rotate(-0.08);
    else if (/determined|defiant|angry|resolute/.test(emotion)) ctx.rotate(0.06);
    if (kneeling) ctx.translate(0, h * 0.12);
    ctx.scale(scale, scale);
    ctx.fillStyle = "rgba(0,0,0,0.24)";
    ctx.beginPath(); ctx.ellipse(0, h * 0.06, h * 0.23, h * 0.055, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#9a7057";
    ctx.beginPath(); ctx.arc(0, -h * 0.78, head, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = cloth;
    ctx.beginPath(); ctx.moveTo(-h * 0.14, -h * 0.62); ctx.lineTo(h * 0.14, -h * 0.62); ctx.lineTo(h * 0.2, -h * 0.2); ctx.lineTo(-h * 0.2, -h * 0.2); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = cloth; ctx.lineWidth = Math.max(4, h * 0.075); ctx.lineCap = "round";
    const leftArm = raised ? -1.05 : embrace ? -0.8 : swing * Math.sin(phase + 1);
    const rightArm = raised ? -2.35 : embrace ? 0.8 : -swing * Math.sin(phase + 1);
    ctx.beginPath();
    ctx.moveTo(-h * 0.13, -h * 0.56); ctx.lineTo(-h * 0.25 + Math.sin(leftArm) * limb, -h * 0.43 + Math.cos(leftArm) * limb * 0.42);
    ctx.moveTo(h * 0.13, -h * 0.56); ctx.lineTo(h * 0.25 + Math.sin(rightArm) * limb, -h * 0.43 + Math.cos(rightArm) * limb * 0.42);
    ctx.stroke();
    ctx.strokeStyle = "#29232d"; ctx.lineWidth = Math.max(5, h * 0.09);
    const stride = running || walking ? Math.sin(phase + 1.1) * limb * (running ? 1.15 : 0.65) : 0;
    ctx.beginPath();
    if (kneeling) {
      ctx.moveTo(-h * 0.06, -h * 0.22); ctx.lineTo(-h * 0.28, -h * 0.04); ctx.lineTo(-h * 0.42, -h * 0.04);
      ctx.moveTo(h * 0.06, -h * 0.22); ctx.lineTo(h * 0.22, -h * 0.02); ctx.lineTo(h * 0.38, -h * 0.02);
    } else {
      ctx.moveTo(-h * 0.07, -h * 0.22); ctx.lineTo(-h * 0.1 + stride, h * 0.02);
      ctx.moveTo(h * 0.07, -h * 0.22); ctx.lineTo(h * 0.1 - stride, h * 0.02);
    }
    ctx.stroke();
    if (turn) { ctx.fillStyle = "rgba(255,225,190,0.65)"; ctx.beginPath(); ctx.arc(-head * 0.72, -h * 0.8, Math.max(2, head * 0.13), 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  });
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
  const sceneDescription = String(spec.sceneDescription || spec.title || spec.action || "").toLowerCase();
  if (sceneType === "rooftop-garden") {
    const skylineBase = height * 0.72;
    for (let index = 0; index < 9; index += 1) {
      const buildingWidth = width * (0.07 + (index % 3) * 0.025);
      const x = index * width * 0.112;
      const buildingHeight = height * (0.16 + ((index * 17) % 24) / 100);
      ctx.fillStyle = index % 2 ? "#29283b" : "#39344b";
      ctx.fillRect(x, skylineBase - buildingHeight, buildingWidth, buildingHeight);
      ctx.fillStyle = "rgba(255,220,160,0.48)";
      for (let row = 0; row < 4; row += 1) for (let col = 0; col < 2; col += 1) {
        ctx.fillRect(x + buildingWidth * (0.2 + col * 0.42), skylineBase - buildingHeight + height * (0.035 + row * 0.045), Math.max(2, buildingWidth * 0.12), height * 0.018);
      }
    }
    ctx.fillStyle = "#514455";
    ctx.fillRect(0, skylineBase, width, height * 0.28);
    ctx.fillStyle = "#8a6b51";
    ctx.fillRect(width * 0.12, height * 0.82, width * 0.76, height * 0.1);
    const matureTree = /tree|canopy|leaves|growth|grown|erupts|towering/.test(sceneDescription);
    const sprout = /sprout|shoot|seed|plant|soil|dig/.test(sceneDescription);
    if (matureTree) {
      ctx.fillStyle = "#684a35";
      ctx.beginPath(); ctx.moveTo(width * 0.49, height * 0.84); ctx.lineTo(width * 0.46, height * 0.43); ctx.lineTo(width * 0.54, height * 0.43); ctx.lineTo(width * 0.52, height * 0.84); ctx.fill();
      ctx.fillStyle = "#315d43";
      [[0.5,0.34,0.16],[0.39,0.43,0.12],[0.61,0.43,0.13],[0.5,0.49,0.18],[0.5,0.25,0.1]].forEach(([x,y,r]) => { ctx.beginPath(); ctx.arc(width*x,height*y,width*r,height*r,0,Math.PI*2); ctx.fill(); });
      ctx.fillStyle = "rgba(192,255,185,0.55)";
      for (let i=0;i<22;i+=1) { const x=width*(0.34+((i*29)%33)/100), y=height*(0.23+((i*17)%31)/100); ctx.beginPath(); ctx.arc(x,y,Math.max(2,width*0.006),0,Math.PI*2); ctx.fill(); }
    } else if (sprout) {
      ctx.strokeStyle = "#6eaa62"; ctx.lineWidth = Math.max(4,width*0.012); ctx.beginPath(); ctx.moveTo(width*0.5,height*0.84); ctx.quadraticCurveTo(width*0.48,height*0.72,width*0.51,height*0.65); ctx.stroke();
      ctx.fillStyle = "#83c96f"; ctx.beginPath(); ctx.ellipse(width*0.47,height*0.68,width*0.045,height*0.018,-0.45,0,Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.ellipse(width*0.53,height*0.65,width*0.045,height*0.018,0.45,0,Math.PI*2); ctx.fill();
    } else {
      ctx.fillStyle = "#b18a62"; ctx.beginPath(); ctx.ellipse(width*0.5,height*0.83,width*0.035,height*0.018,0,0,Math.PI*2); ctx.fill();
      ctx.fillStyle = "#e9d58a"; ctx.beginPath(); ctx.arc(width*0.5,height*0.8,width*0.009,0,Math.PI*2); ctx.fill();
    }
  }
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
  drawDirectedCharacters(ctx, width, height, spec);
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
  const sceneText = [visualSpec.title, visualSpec.sceneDescription, visualSpec.action, visualSpec.lighting].filter(Boolean).join(" ").toLowerCase();
  const resolvedVisualSpec = {
    ...visualSpec,
    sceneType: /rooftop|garden|city skyline|urban garden|magical seed|planting/.test(sceneText) ? "rooftop-garden" : visualSpec.sceneType,
    sceneDescription: sceneText
  };
  drawProceduralScene(context, width, height, palette, resolvedVisualSpec);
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

export function parseRequestedFilmDuration(message = "") {
  const text = String(message || "");
  const match = text.match(/\b(\d+(?:\.\d+)?)\s*[- ]?\s*(seconds?|secs?|s|minutes?|mins?)\b/i);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const seconds = /^(?:minutes?|mins?)$/i.test(match[2]) ? amount * 60 : amount;
  return Math.min(3600, Math.max(0.5, seconds));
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
  const asksToCreate = /\b(?:create|make|generate|produce|render|build)\b/i.test(brief);
  const namesVideo = /\b(?:video|film|clip|mp4)\b/i.test(brief);
  const isDiscussionOnly = /\b(?:why|what|how|explain|discuss|plan)\b/i.test(brief) && !asksToCreate;
  return asksToCreate && namesVideo && !isDiscussionOnly;
}

/** Build a deterministic local Film work order when the AI planner returns no usable operations. */
export function createLocalFilmVideoFallbackOperation(message = "", fallbackDuration = 30) {
  const brief = String(message || "").trim();
  if (!brief) return null;
  const durationMatch = brief.match(/\b(\d+(?:\.\d+)?)\s*[- ]?\s*(?:seconds?|secs?|s)\b/i);
  const minuteMatch = brief.match(/\b(\d+(?:\.\d+)?)\s*[- ]?\s*(?:minutes?|mins?)\b/i);
  const parsedDuration = durationMatch ? Number(durationMatch[1]) : minuteMatch ? Number(minuteMatch[1]) * 60 : Number(fallbackDuration);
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

/**
 * Original AI video must remain on the real video-provider route.
 * The local timeline renderer is for editing and assembling actual clips;
 * it must never silently substitute still-image scenes for a requested video.
 */
export function routeFilmVideoOperationToLocal(operation) {
  return operation;
}

/** Recover a missing planner operation without downgrading video to still images. */
export function createFilmVideoGenerationFallbackOperation(message = "", fallbackDuration = 5) {
  const brief = String(message || "").trim();
  if (!brief) return null;
  const durationMatch = brief.match(/\\b(\\d+(?:\\.\\d+)?)\\s*[- ]?\\s*(?:seconds?|secs?|s)\\b/i);
  const minuteMatch = brief.match(/\\b(\\d+(?:\\.\\d+)?)\\s*[- ]?\\s*(?:minutes?|mins?)\\b/i);
  const requestedDuration = durationMatch ? Number(durationMatch[1]) : minuteMatch ? Number(minuteMatch[1]) * 60 : Number(fallbackDuration);
  const targetDuration = Math.max(3, Math.min(1800, Number.isFinite(requestedDuration) && requestedDuration > 0 ? requestedDuration : 5));
  const aspectRatio = /\\b16\\s*:\\s*9\\b|\\bhorizontal\\b|\\blandscape\\b/i.test(brief)
    ? "16:9"
    : /\\b1\\s*:\\s*1\\b|\\bsquare\\b/i.test(brief) ? "1:1" : "9:16";
  const titleMatch = brief.match(/\\b(?:titled|called)\\s+[“\\"']?([^”\\"'\\n.]{2,100})/i);
  const title = titleMatch?.[1]?.trim() || "NYX Film Production";
  return {
    studioId: "film",
    operation: "generate_video",
    parameters: {
      title,
      promptText: brief.slice(0, 1000),
      requestedDurationSeconds: targetDuration,
      durationSeconds: Math.min(30, Math.max(3, Math.round(targetDuration))),
      aspectRatio
    },
    dependsOn: []
  };
}
