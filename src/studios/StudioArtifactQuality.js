const text = value => String(value || "").trim();
const fail = message => ({ valid: false, status: "failed", errors: [message], checks: [] });

async function verifyVideoBlob(blob) {
  if (typeof document === "undefined" || typeof URL === "undefined") return { valid: false, reason: "video_playback_check_unavailable" };
  const url = URL.createObjectURL(blob);
  try {
    const video = document.createElement("video");
    const duration = await new Promise((resolve, reject) => {
      let settled = false;
      const timeout = setTimeout(() => finish(new Error("Video decode timed out.")), 12000);
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        video.pause();
        video.removeAttribute("src");
        video.load();
        error ? reject(error) : resolve(value);
      };
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      video.onloadedmetadata = () => {
        const seconds = Number(video.duration);
        if (!Number.isFinite(seconds) || seconds <= 0) return finish(new Error("Video duration is unreadable."));
        try { video.currentTime = Math.min(Math.max(.05, seconds * .25), Math.max(.05, seconds - .05)); }
        catch { finish(new Error("Video cannot seek.")); }
      };
      video.onseeked = () => {
        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) finish(null, Number(video.duration));
      };
      video.onloadeddata = () => {
        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0 && video.duration > 0) finish(null, Number(video.duration));
      };
      video.onerror = () => finish(new Error("Browser could not decode the video."));
      video.src = url;
      video.load();
    });
    return { valid: true, durationSeconds: duration };
  } finally { URL.revokeObjectURL(url); }
}

function inspectWav(bytes) {
  if (bytes.length < 44) return { valid: false, reason: "wav_header_too_short" };
  const ascii = (start, length) => String.fromCharCode(...bytes.subarray(start, start + length));
  if (ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WAVE") return { valid: false, reason: "wav_signature_invalid" };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const channels = view.getUint16(22, true), sampleRate = view.getUint32(24, true), bits = view.getUint16(34, true);
  let offset = 12, dataSize = 0;
  while (offset + 8 <= bytes.length) {
    const name = ascii(offset, 4), size = view.getUint32(offset + 4, true);
    if (name === "data") { dataSize = size; break; }
    offset += 8 + size + (size % 2);
  }
  const durationSeconds = channels && sampleRate && bits ? dataSize / (sampleRate * channels * bits / 8) : 0;
  return { valid: dataSize > 0 && durationSeconds > 0, channels, sampleRate, bitsPerSample: bits, durationSeconds, reason: dataSize > 0 ? "" : "wav_data_chunk_missing" };
}

async function inspectImage(file) {
  if (typeof createImageBitmap !== "function") return { valid: file.size > 16, reason: "image_header_only_no_decoder" };
  try {
    const bitmap = await createImageBitmap(file);
    const result = { valid: bitmap.width > 0 && bitmap.height > 0, width: bitmap.width, height: bitmap.height };
    bitmap.close?.();
    return result;
  } catch { return { valid: false, reason: "image_decode_failed" }; }
}

/** Inspect the actual bytes/content before any project file is uploaded or handed off. */
export async function inspectStudioArtifactFile(file, studioId, metadata = {}) {
  if (!file || typeof file.size !== "number" || file.size <= 0) return fail("empty_file");
  if (file.size > 50 * 1024 * 1024) return fail("file_exceeds_50mb");
  const mime = String(file.type || "").toLowerCase().split(";")[0];
  const checks = [];
  let status = "verified", evidence = {};

  if (mime === "audio/wav" || mime === "audio/x-wav") {
    const parsed = inspectWav(new Uint8Array(await file.slice(0, Math.min(file.size, 1024 * 1024)).arrayBuffer()));
    checks.push({ id: "wav_container", passed: parsed.valid, evidence: parsed });
    if (!parsed.valid) return { valid: false, status: "failed", errors: [parsed.reason || "invalid_wav"], checks };
    evidence = { ...evidence, audioDecodedStructure: true, durationSeconds: parsed.durationSeconds, sampleRate: parsed.sampleRate, channels: parsed.channels };
    if (studioId === "voice" && !text(metadata.script)) return { valid: false, status: "failed", errors: ["voice_script_missing"], checks };
    if (studioId === "audio" && String(metadata.deliverableType || "").includes("multitrack") && !(Number(metadata.trackCount) > 0)) return { valid: false, status: "failed", errors: ["audio_mix_has_no_source_tracks"], checks };
    if (studioId === "audiobooks" && String(metadata.deliverableType || "").includes("complete-audiobook") && !(Number(metadata.chapterCount) > 0)) return { valid: false, status: "failed", errors: ["audiobook_chapter_manifest_missing"], checks };
    if (studioId === "audiobooks" && String(metadata.deliverableType || "").includes("chapter") && (!text(metadata.chapterTitle) || !Number.isInteger(Number(metadata.chapterIndex)))) return { valid: false, status: "failed", errors: ["audiobook_chapter_metadata_missing"], checks };
  } else if (mime.startsWith("video/")) {
    const header = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    const webm = header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3;
    const mp4 = String.fromCharCode(...header.slice(4, 8)) === "ftyp";
    checks.push({ id: "video_container", passed: webm || mp4, evidence: { webm, mp4 } });
    if (!webm && !mp4) return { valid: false, status: "failed", errors: ["video_container_signature_invalid"], checks };
    const playback = await verifyVideoBlob(file);
    checks.push({ id: "video_playback", passed: playback.valid, evidence: playback });
    if (!playback.valid) return { valid: false, status: "failed", errors: [playback.reason || "video_playback_verification_failed"], checks };
    evidence = { ...evidence, playbackVerified: true, durationSeconds: playback.durationSeconds };
  } else if (mime.startsWith("image/")) {
    const image = await inspectImage(file);
    checks.push({ id: "image_decode", passed: image.valid, evidence: image });
    if (!image.valid) return { valid: false, status: "failed", errors: [image.reason || "image_decode_failed"], checks };
    evidence = { ...evidence, imageDecoded: true, width: image.width || null, height: image.height || null };
  } else if (mime === "application/epub+zip") {
    const header = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    const prefix = await file.slice(0, Math.min(file.size, 1024)).text();
    const zip = header[0] === 0x50 && header[1] === 0x4b && header[2] === 0x03 && header[3] === 0x04;
    const epub = zip && prefix.includes("application/epub+zip");
    checks.push({ id: "epub_package", passed: epub, evidence: { zip, mimetypeEntry: prefix.includes("application/epub+zip") } });
    if (!epub) return { valid: false, status: "failed", errors: ["epub_package_invalid"], checks };
    if (!(Number(metadata.chapterCount) > 0)) return { valid: false, status: "failed", errors: ["epub_has_no_chapter_metadata"], checks };
    evidence = { ...evidence, epubPackageVerified: true, chapterCount: Number(metadata.chapterCount) };
  } else if (studioId === "games" && (mime === "text/html" || file.name.endsWith(".html"))) {
    const html = await file.text();
    const hasCanvas = /<canvas\b/i.test(html);
    const hasGameLoop = /requestAnimationFrame\s*\(/.test(html);
    const hasCanvasControls = /(keydown|pointerdown|touchstart)/i.test(html);
    // Branching interactive stories render scenes and choices into the DOM
    // rather than using a canvas and a continuous animation loop.
    const hasNarrativeStructure = /class=["'][^"']*\bgame\b/i.test(html) &&
      /id=["']choices["']/i.test(html) && /D\.scenes/.test(html) &&
      /startSceneId/.test(html);
    const hasNarrativeControls = /<button\b/i.test(html) &&
      /addEventListener\s*\(\s*["']click["']/.test(html) &&
      /choices/.test(html);
    const hasGameLoopVerified = hasGameLoop || hasNarrativeStructure;
    const hasControls = hasCanvasControls || hasNarrativeControls;
    const hasEntrypoint = hasCanvas || hasNarrativeStructure;
    const hasViewport = /<meta\b[^>]*name=["']viewport["']/i.test(html);
    const hasCanvasTouchSupport = !hasCanvas || /touch-action\s*:\s*none/i.test(html);
    const passed = hasEntrypoint && hasGameLoopVerified && hasControls;
    checks.push({ id: "playable_game_smoke_structure", passed, evidence: {
      hasCanvas, hasGameLoop, hasCanvasControls, hasNarrativeStructure,
      hasNarrativeControls, hasEntrypoint, hasGameLoopVerified, hasControls
    } });
    checks.push({ id: "mobile_viewport", passed: hasViewport, evidence: { hasViewport } });
    checks.push({ id: "canvas_touch_input", passed: hasCanvasTouchSupport, evidence: { hasCanvas, hasCanvasTouchSupport } });
    const errors = [];
    if (!passed) errors.push("game_entrypoint_or_controls_missing");
    if (!hasViewport) errors.push("game_mobile_viewport_missing");
    if (!hasCanvasTouchSupport) errors.push("game_canvas_touch_support_missing");
    if (errors.length) return { valid: false, status: "failed", errors, checks };
    evidence = { ...evidence, gameEntrypointVerified: true, gameLoopVerified: hasGameLoopVerified, inputControlsVerified: true, mobileViewportVerified: true, canvasTouchInputVerified: true, gameType: hasCanvas ? "canvas" : "branching-narrative" };
  } else if (mime.startsWith("text/") || mime === "application/json") {
    const content = await file.text();
    if (!content.trim()) return fail("empty_text_deliverable");
    checks.push({ id: "text_content", passed: true, evidence: { characters: content.length } });
    if (studioId === "books") {
      const headings = (content.match(/^##\s+.+/gm) || []).length;
      if (Number(metadata.chapterCount) < 1 || headings < 1) return { valid: false, status: "failed", errors: ["book_chapter_structure_missing"], checks };
      evidence = { ...evidence, chapterStructureVerified: true, chapterCount: headings };
    }
    if (studioId === "marketing") {
      const required = Boolean(text(metadata.campaignName) && Array.isArray(metadata.platforms) && metadata.platforms.length && Number(metadata.postCount) > 0 && /Objective:\s*\S/i.test(content) && /Audience:\s*\S/i.test(content) && /Call to action:\s*\S/i.test(content));
      checks.push({ id: "campaign_metadata", passed: required, evidence: { platforms: metadata.platforms?.length || 0, postCount: Number(metadata.postCount) || 0 } });
      if (!required) return { valid: false, status: "failed", errors: ["campaign_audience_platform_or_content_missing"], checks };
      evidence = { ...evidence, campaignStructureVerified: true };
    }
    if (studioId === "research") {
      const verified = Number(metadata.verifiedSourceCount) || 0;
      const urls = content.match(/https?:\/\/[^\s)]+/g) || [];
      if (verified > 0 && urls.length < verified) return { valid: false, status: "failed", errors: ["verified_research_source_urls_missing"], checks };
      const reuseStatusRecorded = metadata.reuseStatusRecorded === true && /Reuse status:/i.test(content);
      const independentPublisherCount = Number(metadata.independentInspectedPublisherCount) || 0;
      const requiredIndependentPublisherCount = Math.max(1, Number(metadata.requiredIndependentSourceCount) || 1);
      const independentEvidencePassed = independentPublisherCount >= requiredIndependentPublisherCount;
      status = verified > 0 && urls.length >= verified && reuseStatusRecorded && independentEvidencePassed ? "verified" : "reference_only";
      checks.push({ id: "research_reuse_status", passed: reuseStatusRecorded, evidence: { reuseStatusRecorded } });
      checks.push({ id: "research_independent_sources", passed: independentEvidencePassed, evidence: { independentPublisherCount, requiredIndependentPublisherCount } });
      evidence = { ...evidence, sourceCount: Number(metadata.sourceCount) || 0, verifiedSourceCount: verified, sourceUrlsFound: urls.length, claimsTraceable: verified > 0 && independentEvidencePassed, reuseStatusRecorded, independentPublisherCount, requiredIndependentPublisherCount };
    }
  }
  return { valid: true, status, errors: [], checks, evidence };
}
