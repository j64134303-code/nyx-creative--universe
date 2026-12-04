// Lightweight, browser-native helpers for NYX's advanced film effects.
// These helpers intentionally avoid heavyweight paid services and keep source media local.
export function estimateFrameTranslation(previous, current, width, height, options = {}) {
  if (!previous || !current || previous.length !== current.length || !width || !height) return { x: 0, y: 0, confidence: 0 };
  const step = Math.max(2, Math.floor(options.step || 6));
  const radius = Math.max(1, Math.min(18, Math.floor(options.radius || 8)));
  const patch = Math.max(2, Math.floor(options.patch || 3));
  const luminance = (data, x, y) => {
    const i = (y * width + x) * 4;
    return data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  };
  const candidates = [];
  for (let y = radius + patch; y < height - radius - patch; y += step * 2) {
    for (let x = radius + patch; x < width - radius - patch; x += step * 2) {
      let best = { x: 0, y: 0, error: Infinity };
      for (let dy = -radius; dy <= radius; dy += 2) {
        for (let dx = -radius; dx <= radius; dx += 2) {
          let error = 0, samples = 0;
          for (let py = -patch; py <= patch; py += 2) for (let px = -patch; px <= patch; px += 2) {
            error += Math.abs(luminance(previous, x + px, y + py) - luminance(current, x + dx + px, y + dy + py));
            samples++;
          }
          error /= Math.max(1, samples);
          if (error < best.error) best = { x: dx, y: dy, error };
        }
      }
      if (best.error < 42) candidates.push(best);
    }
  }
  if (!candidates.length) return { x: 0, y: 0, confidence: 0 };
  candidates.sort((a, b) => a.error - b.error);
  const selected = candidates.slice(0, Math.max(3, Math.ceil(candidates.length * 0.35)));
  const mean = key => selected.reduce((sum, item) => sum + item[key], 0) / selected.length;
  return { x: mean("x"), y: mean("y"), confidence: Math.max(0, 1 - mean("error") / 42) };
}

export function smoothMotionOffsets(offsets, radius = 4) {
  const safeRadius = Math.max(1, Math.min(12, Math.floor(radius)));
  return offsets.map((point, index) => {
    const window = offsets.slice(Math.max(0, index - safeRadius), Math.min(offsets.length, index + safeRadius + 1));
    const average = key => window.reduce((sum, item) => sum + (Number(item[key]) || 0), 0) / Math.max(1, window.length);
    return { x: average("x"), y: average("y"), confidence: average("confidence") };
  });
}

export function calculateReframeCrop(sourceWidth, sourceHeight, targetRatio, subject = null, padding = 1.35) {
  const sw = Math.max(1, Number(sourceWidth) || 1), sh = Math.max(1, Number(sourceHeight) || 1);
  const ratio = Math.max(0.25, Math.min(4, Number(targetRatio) || 9 / 16));
  const box = subject && [subject.x, subject.y, subject.width, subject.height].every(Number.isFinite)
    ? subject : { x: sw * 0.35, y: sh * 0.2, width: sw * 0.3, height: sh * 0.6 };
  let cropHeight = Math.min(sh, Math.max(box.height * padding, sw / ratio));
  let cropWidth = cropHeight * ratio;
  if (cropWidth > sw) { cropWidth = sw; cropHeight = cropWidth / ratio; }
  const centerX = box.x + box.width / 2, centerY = box.y + box.height / 2;
  const x = Math.max(0, Math.min(sw - cropWidth, centerX - cropWidth / 2));
  const y = Math.max(0, Math.min(sh - cropHeight, centerY - cropHeight / 2));
  return { x, y, width: cropWidth, height: cropHeight, centerX: x + cropWidth / 2, centerY: y + cropHeight / 2 };
}

export function applyChromaKeyPixels(imageData, key = { r: 0, g: 255, b: 0 }, tolerance = 70, spill = 0.35) {
  const data = imageData?.data;
  if (!data) return imageData;
  const threshold = Math.max(1, Math.min(255, Number(tolerance) || 70));
  const spillStrength = Math.max(0, Math.min(1, Number(spill) || 0));
  for (let i = 0; i < data.length; i += 4) {
    const dr = data[i] - key.r, dg = data[i + 1] - key.g, db = data[i + 2] - key.b;
    const distance = Math.sqrt(dr * dr + dg * dg + db * db);
    const alpha = Math.max(0, Math.min(255, (distance - threshold * 0.55) / (threshold * 0.45) * 255));
    data[i + 3] = Math.min(data[i + 3], alpha);
    if (key.g > key.r && key.g > key.b) data[i + 1] = Math.max(0, data[i + 1] - Math.max(0, data[i + 1] - Math.max(data[i], data[i + 2])) * spillStrength);
    if (key.b > key.r && key.b > key.g) data[i + 2] = Math.max(0, data[i + 2] - Math.max(0, data[i + 2] - Math.max(data[i], data[i + 1])) * spillStrength);
  }
  return imageData;
}

export function buildAdvancedGradeFilter(grade = {}) {
  const brightness = Math.max(40, Math.min(180, Number(grade.brightness ?? 100)));
  const contrast = Math.max(40, Math.min(180, Number(grade.contrast ?? 100)));
  const saturation = Math.max(0, Math.min(220, Number(grade.saturation ?? 100)));
  const warmth = Math.max(-100, Math.min(100, Number(grade.warmth ?? 0)));
  const tint = Math.max(-100, Math.min(100, Number(grade.tint ?? 0)));
  const fade = Math.max(0, Math.min(40, Number(grade.fade ?? 0)));
  const hue = warmth * 0.12 + tint * -0.08;
  const sepia = Math.abs(warmth) / 500;
  return [`brightness(${brightness}%)`, `contrast(${contrast}%)`, `saturate(${saturation}%)`, `hue-rotate(${hue}deg)`, `sepia(${sepia})`, fade ? `opacity(${100 - fade}%)` : ""].filter(Boolean).join(" ");
}

export function resolveFreezeFrameTime(clip, sourceTime) {
  const freezeAt = Number(clip?.freezeFrameTime);
  return Number.isFinite(freezeAt) && freezeAt >= 0 && Number(sourceTime) >= freezeAt ? freezeAt : Number(sourceTime);
}

export function interpolateFrameBlend(previousAlpha, progress) {
  const p = Math.max(0, Math.min(1, Number(progress) || 0));
  return { previous: 1 - p, current: p, enabled: Number(previousAlpha) > 0 && p > 0 && p < 1 };
}

const personSegmenterPromises = new Map();
export async function createPersonSegmenter(runningMode = "VIDEO") {
  const mode = runningMode === "IMAGE" ? "IMAGE" : "VIDEO";
  if (!personSegmenterPromises.has(mode)) {
    const promise = (async () => {
      const { FilesetResolver, ImageSegmenter } = await import("@mediapipe/tasks-vision");
      const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm");
      const modelAssetPath = "https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Selfie-Square/resolve/main/selfie_segmenter.tflite";
      const options = { baseOptions: { modelAssetPath, delegate: "GPU" }, runningMode: mode, outputCategoryMask: true, outputConfidenceMasks: true };
      try { return await ImageSegmenter.createFromOptions(vision, options); }
      catch (gpuError) {
        return ImageSegmenter.createFromOptions(vision, { ...options, baseOptions: { modelAssetPath, delegate: "CPU" } });
      }
    })().catch(error => { personSegmenterPromises.delete(mode); throw error; });
    personSegmenterPromises.set(mode, promise);
  }
  return personSegmenterPromises.get(mode);
}

export function extractPersonSegmentation(result) {
  const category = result?.categoryMask;
  const categoryData = category?.getAsUint8Array?.();
  if (!categoryData || !category.width || !category.height) return null;
  const confidenceMask = result?.confidenceMasks?.[1];
  const confidence = confidenceMask?.getAsFloat32Array?.();
  return {
    mask: confidence || Float32Array.from(categoryData, value => value === 1 ? 1 : 0),
    width: confidenceMask?.width || category.width,
    height: confidenceMask?.height || category.height,
    bounds: personBoundsFromMask(categoryData, category.width, category.height)
  };
}

export function personBoundsFromMask(mask, width, height) {
  if (!mask || !width || !height) return null;
  let left = width, top = height, right = -1, bottom = -1, count = 0;
  const stride = Math.max(1, Math.floor(Math.max(width, height) / 160));
  for (let y = 0; y < height; y += stride) for (let x = 0; x < width; x += stride) {
    if (mask[y * width + x] !== 1) continue;
    left = Math.min(left, x); top = Math.min(top, y);
    right = Math.max(right, x); bottom = Math.max(bottom, y); count++;
  }
  if (count < 6 || right <= left || bottom <= top) return null;
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

export function applyPersonMaskToImageData(imageData, mask, maskWidth, maskHeight, threshold = 0.32) {
  const data = imageData?.data;
  if (!data || !mask || !maskWidth || !maskHeight) return imageData;
  const width = imageData.width, height = imageData.height;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const mx = Math.min(maskWidth - 1, Math.floor(x * maskWidth / width));
    const my = Math.min(maskHeight - 1, Math.floor(y * maskHeight / height));
    const confidence = Number(mask[my * maskWidth + mx]) || 0;
    const alpha = Math.max(0, Math.min(1, (confidence - threshold) / Math.max(0.01, 0.92 - threshold)));
    data[(y * width + x) * 4 + 3] = Math.round(data[(y * width + x) * 4 + 3] * alpha);
  }
  return imageData;
}

export function interpolateMotionCompensatedFrames(previous, current, width, height, progress = 0.5, options = {}) {
  if (!previous || !current || previous.length !== current.length || !width || !height) return { data: new Uint8ClampedArray(0), width, height };
  const p = Math.max(0, Math.min(1, Number(progress) || 0));
  const columns = Math.max(2, Math.min(16, Math.floor(options.columns || 8)));
  const rows = Math.max(2, Math.min(12, Math.floor(options.rows || 5)));
  const radius = Math.max(1, Math.min(10, Math.floor(options.radius || 4)));
  const patch = Math.max(1, Math.min(5, Math.floor(options.patch || 2)));
  const lum = (data, x, y) => {
    const i = (Math.max(0, Math.min(height - 1, y)) * width + Math.max(0, Math.min(width - 1, x))) * 4;
    return data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  };
  const vectors = [];
  for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < columns; gx++) {
    const cx = Math.round((gx + 0.5) * width / columns);
    const cy = Math.round((gy + 0.5) * height / rows);
    let bestX = 0, bestY = 0, bestError = Infinity;
    for (let dy = -radius; dy <= radius; dy += 2) for (let dx = -radius; dx <= radius; dx += 2) {
      let error = 0, count = 0;
      for (let py = -patch; py <= patch; py += 2) for (let px = -patch; px <= patch; px += 2) {
        error += Math.abs(lum(previous, cx + px, cy + py) - lum(current, cx + dx + px, cy + dy + py));
        count++;
      }
      error /= Math.max(1, count);
      if (error < bestError) { bestError = error; bestX = dx; bestY = dy; }
    }
    vectors.push({ x: bestX, y: bestY });
  }
  const output = new Uint8ClampedArray(current.length);
  const sample = (data, x, y, channel) => {
    const sx = Math.max(0, Math.min(width - 1, x));
    const sy = Math.max(0, Math.min(height - 1, y));
    const x0 = Math.floor(sx), y0 = Math.floor(sy);
    const x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
    const fx = sx - x0, fy = sy - y0;
    const a = data[(y0 * width + x0) * 4 + channel] * (1 - fx) + data[(y0 * width + x1) * 4 + channel] * fx;
    const b = data[(y1 * width + x0) * 4 + channel] * (1 - fx) + data[(y1 * width + x1) * 4 + channel] * fx;
    return a * (1 - fy) + b * fy;
  };
  const vectorAt = (x, y) => {
    const gridX = Math.max(0, Math.min(columns - 1, x * columns / width - 0.5));
    const gridY = Math.max(0, Math.min(rows - 1, y * rows / height - 0.5));
    const x0 = Math.floor(gridX), y0 = Math.floor(gridY);
    const x1 = Math.min(columns - 1, x0 + 1), y1 = Math.min(rows - 1, y0 + 1);
    const fx = gridX - x0, fy = gridY - y0;
    const a = vectors[y0 * columns + x0], b = vectors[y0 * columns + x1];
    const c = vectors[y1 * columns + x0], d = vectors[y1 * columns + x1];
    const blend = key => (a[key] * (1-fx) + b[key] * fx) * (1-fy) + (c[key] * (1-fx) + d[key] * fx) * fy;
    return { x: blend("x"), y: blend("y") };
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const vector = vectorAt(x, y);
    const previousX = x - vector.x * p, previousY = y - vector.y * p;
    const currentX = x + vector.x * (1 - p), currentY = y + vector.y * (1 - p);
    const i = (y * width + x) * 4;
    for (let channel = 0; channel < 3; channel++) {
      output[i + channel] = Math.round(sample(previous, previousX, previousY, channel) * (1 - p) + sample(current, currentX, currentY, channel) * p);
    }
    output[i + 3] = 255;
  }
  return { data: output, width, height };
}

export function evaluateKeyframeCurves(clip, timeSeconds = 0) {
  if (!clip || !clip.motionKeyframes || typeof clip.motionKeyframes !== "object") return clip;
  const time = Math.max(0, Number(timeSeconds) || 0);
  const result = { ...clip };
  for (const [property, frames] of Object.entries(clip.motionKeyframes)) {
    if (!Array.isArray(frames) || !frames.length) continue;
    const ordered = [...frames].filter(frame => Number.isFinite(Number(frame.time)) && Number.isFinite(Number(frame.value))).sort((a, b) => Number(a.time) - Number(b.time));
    if (!ordered.length) continue;
    if (time <= Number(ordered[0].time)) { result[property] = Number(ordered[0].value); continue; }
    if (time >= Number(ordered[ordered.length - 1].time)) { result[property] = Number(ordered[ordered.length - 1].value); continue; }
    let left = ordered[0], right = ordered[ordered.length - 1];
    for (let index = 0; index < ordered.length - 1; index++) {
      if (time >= Number(ordered[index].time) && time <= Number(ordered[index + 1].time)) {
        left = ordered[index]; right = ordered[index + 1]; break;
      }
    }
    const span = Math.max(0.0001, Number(right.time) - Number(left.time));
    let progress = Math.max(0, Math.min(1, (time - Number(left.time)) / span));
    const easing = String(right.easing || left.easing || "linear").toLowerCase();
    if (easing === "ease-in") progress *= progress;
    else if (easing === "ease-out") progress = 1 - (1 - progress) * (1 - progress);
    else if (easing === "ease-in-out") progress = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
    result[property] = Number(left.value) + (Number(right.value) - Number(left.value)) * progress;
  }
  return result;
}


// Track a user-selected visual region even when it is not a person.
// The caller supplies the initial normalized subject rectangle; matching is
// performed on luminance patches with a confidence gate to avoid wild jumps.
export function trackVisualSubject(previous, current, width, height, subject, options = {}) {
  if (!previous || !current || previous.length !== current.length || !width || !height) return null;
  const radius = Math.max(2, Math.min(24, Math.floor(options.radius || 12)));
  const patchRadius = Math.max(2, Math.min(12, Math.floor(options.patchRadius || 5)));
  const cx = Math.round((Number(subject?.x) || 0.5) * width);
  const cy = Math.round((Number(subject?.y) || 0.5) * height);
  const toLum = (data, x, y) => {
    const i = (Math.max(0, Math.min(height - 1, y)) * width + Math.max(0, Math.min(width - 1, x))) * 4;
    return data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  };
  let best = { x: 0, y: 0, error: Infinity }, second = Infinity;
  for (let dy = -radius; dy <= radius; dy += 2) for (let dx = -radius; dx <= radius; dx += 2) {
    let error = 0, count = 0;
    for (let py = -patchRadius; py <= patchRadius; py += 2) for (let px = -patchRadius; px <= patchRadius; px += 2) {
      error += Math.abs(toLum(previous, cx + px, cy + py) - toLum(current, cx + dx + px, cy + dy + py));
      count++;
    }
    error /= Math.max(1, count);
    if (error < best.error) { second = best.error; best = { x: dx, y: dy, error }; }
    else if (error < second) second = error;
  }
  const confidence = Math.max(0, Math.min(1, (second - best.error) / Math.max(8, second)));
  if (!Number.isFinite(best.error) || best.error > 52 || confidence < 0.025) return { ...subject, confidence: 0, lost: true };
  const nextX = Math.max(0.08, Math.min(0.92, cx / width + best.x / width));
  const nextY = Math.max(0.08, Math.min(0.92, cy / height + best.y / height));
  return { ...subject, x: nextX, y: nextY, confidence, lost: false };
}

// Robust multi-region camera motion estimate. Median displacement rejects
// moving foreground objects and isolated bad matches.
export function estimateRobustCameraMotion(previous, current, width, height, options = {}) {
  if (!previous || !current || previous.length !== current.length) return { x: 0, y: 0, confidence: 0 };
  const columns = Math.max(3, Math.min(8, options.columns || 5));
  const rows = Math.max(3, Math.min(6, options.rows || 4));
  const vectors = [];
  const lum = (data, x, y) => {
    const i = (Math.max(0, Math.min(height - 1, y)) * width + Math.max(0, Math.min(width - 1, x))) * 4;
    return data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  };
  for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < columns; gx++) {
    const cx = Math.round((gx + 0.5) * width / columns), cy = Math.round((gy + 0.5) * height / rows);
    let bestX = 0, bestY = 0, best = Infinity;
    for (let dy = -8; dy <= 8; dy += 2) for (let dx = -8; dx <= 8; dx += 2) {
      let error = 0, count = 0;
      for (let py = -3; py <= 3; py += 3) for (let px = -3; px <= 3; px += 3) {
        error += Math.abs(lum(previous, cx + px, cy + py) - lum(current, cx + dx + px, cy + dy + py)); count++;
      }
      error /= count;
      if (error < best) { best = error; bestX = dx; bestY = dy; }
    }
    if (best < 42) vectors.push({ x: bestX, y: bestY, error: best, cx, cy });
  }
  if (vectors.length < 4) return { x: 0, y: 0, confidence: 0 };
  const median = values => { const a = [...values].sort((x,y)=>x-y); return a[Math.floor(a.length/2)]; };
  const x = median(vectors.map(v=>v.x)), y = median(vectors.map(v=>v.y));
  const inliers = vectors.filter(v => Math.hypot(v.x-x, v.y-y) <= 4);
  const centerX = width / 2, centerY = height / 2;
  let numeratorA = 0, numeratorB = 0, denominator = 0;
  for (const v of inliers) {
    const px = v.cx - centerX, py = v.cy - centerY;
    const dx = v.x - x, dy = v.y - y;
    numeratorA += px * dx + py * dy;
    numeratorB += px * dy - py * dx;
    denominator += px * px + py * py;
  }
  const a = denominator ? numeratorA / denominator : 0;
  const b = denominator ? numeratorB / denominator : 0;
  const scale = Math.max(0.94, Math.min(1.06, Math.hypot(1 + a, b)));
  const rotation = Math.max(-0.08, Math.min(0.08, Math.atan2(b, 1 + a)));
  return { x, y, rotation, scale, confidence: inliers.length / vectors.length, inliers: inliers.length };
}
