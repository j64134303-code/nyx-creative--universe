const clamp = (value, min, max) => Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : min));
const number = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const copy = value => value == null ? value : JSON.parse(JSON.stringify(value));
const pairKey = (a, b) => [a, b].sort().join("::");
const DEFAULT_LAYERS = [
  { id: "background", depth: 900, parallax: 0.12, order: 0 },
  { id: "far", depth: 420, parallax: 0.38, order: 1 },
  { id: "world", depth: 0, parallax: 1, order: 2 },
  { id: "foreground", depth: -140, parallax: 1.08, order: 3 }
];

function normalizeLayer(layer = {}, index = 0) {
  return {
    id: String(layer.id || "layer-" + index).slice(0, 100),
    depth: clamp(layer.depth ?? 0, -100000, 100000),
    parallax: clamp(layer.parallax ?? 1, 0, 4),
    order: number(layer.order, index),
    visible: layer.visible !== false,
    opacity: clamp(layer.opacity ?? 1, 0, 1),
    blendMode: String(layer.blendMode || "source-over"),
    tint: layer.tint ? String(layer.tint) : null
  };
}

function normalizeCollider(collider) {
  if (collider === false || collider == null) return null;
  if (collider === true) collider = {};
  return {
    enabled: collider.enabled !== false,
    sensor: collider.sensor === true,
    offsetX: number(collider.offsetX),
    offsetY: number(collider.offsetY),
    width: Math.max(0, number(collider.width ?? collider.w, 32)),
    height: Math.max(0, number(collider.height ?? collider.h, 48)),
    offsetZ: number(collider.offsetZ),
    depth: clamp(collider.depth ?? collider.depthSize ?? 64, 0.1, 100000),
    depthTolerance: clamp(collider.depthTolerance ?? 180, 0, 100000),
    category: clamp(collider.category ?? 1, 1, 0x7fffffff),
    mask: clamp(collider.mask ?? 0x7fffffff, 0, 0x7fffffff)
  };
}

function normalizeBody(body) {
  if (!body) return null;
  const type = ["static", "dynamic", "kinematic"].includes(body.type) ? body.type : "dynamic";
  return {
    type,
    enabled: body.enabled !== false,
    velocity: { x: number(body.velocity?.x), y: number(body.velocity?.y), z: number(body.velocity?.z) },
    acceleration: { x: number(body.acceleration?.x), y: number(body.acceleration?.y), z: number(body.acceleration?.z) },
    gravityScale: clamp(body.gravityScale ?? 1, -10, 10),
    mass: clamp(body.mass ?? 1, 0.001, 100000),
    friction: clamp(body.friction ?? 0.82, 0, 1),
    restitution: clamp(body.restitution ?? 0, 0, 1),
    maxSpeed: clamp(body.maxSpeed ?? 1800, 1, 100000),
    grounded: body.grounded === true,
    fixedRotation: body.fixedRotation !== false
  };
}

function normalizeObject(object = {}, index = 0) {
  const width = clamp(object.width ?? object.w ?? 32, 0, 10000);
  const height = clamp(object.height ?? object.h ?? 32, 0, 10000);
  return {
    id: String(object.id || "object-" + index).slice(0, 120),
    name: String(object.name || object.id || "Object " + (index + 1)).slice(0, 120),
    x: clamp(object.x ?? 0, -1000000, 1000000),
    y: clamp(object.y ?? 0, -1000000, 1000000),
    z: clamp(object.z ?? 0, -100000, 100000),
    width,
    height,
    scaleX: clamp(object.scaleX ?? object.scale ?? 1, 0.01, 100),
    scaleY: clamp(object.scaleY ?? object.scale ?? 1, 0.01, 100),
    rotation: number(object.rotation),
    anchorX: clamp(object.anchorX ?? 0.5, 0, 1),
    anchorY: clamp(object.anchorY ?? 0.5, 0, 1),
    layer: String(object.layer || "world").slice(0, 100),
    zIndex: number(object.zIndex),
    visible: object.visible !== false,
    opacity: clamp(object.opacity ?? 1, 0, 1),
    tags: Array.isArray(object.tags) ? object.tags.map(tag => String(tag).slice(0, 60)).slice(0, 40) : [],
    payload: object.payload && typeof object.payload === "object" ? copy(object.payload) : {},
    collider: normalizeCollider(object.collider),
    body: normalizeBody(object.body),
    controller: object.controller ? {
      enabled: object.controller.enabled !== false,
      speed: clamp(object.controller.speed ?? 260, 0, 5000),
      depthSpeed: clamp(object.controller.depthSpeed ?? object.controller.speed ?? 260, 0, 5000),
      jumpVelocity: clamp(object.controller.jumpVelocity ?? 560, 0, 5000),
      airControl: clamp(object.controller.airControl ?? 0.65, 0, 1)
    } : null,
    animations: object.animations && typeof object.animations === "object" ? copy(object.animations) : {},
    animation: object.animation ? {
      name: String(object.animation.name || "idle"),
      time: Math.max(0, number(object.animation.time)),
      frameIndex: Math.max(0, number(object.animation.frameIndex)),
      playing: object.animation.playing !== false,
      loop: object.animation.loop !== false
    } : null,
    light: object.light ? copy(object.light) : null,
    shadow: object.shadow === false ? null : copy(object.shadow || { opacity: 0.24, scaleX: 0.8, scaleY: 0.22 }),
    interactable: object.interactable === true,
    userData: object.userData && typeof object.userData === "object" ? copy(object.userData) : {}
  };
}

function normalizeParticle(particle = {}, index = 0) {
  const life = clamp(number(particle.life, 0.6), 0.01, 30);
  return {
    id: String(particle.id || "particle-" + index).slice(0, 120),
    x: clamp(number(particle.x, 0), -1000000, 1000000),
    y: clamp(number(particle.y, 0), -1000000, 1000000),
    z: clamp(number(particle.z, 0), -100000, 100000),
    vx: clamp(number(particle.vx, 0), -100000, 100000),
    vy: clamp(number(particle.vy, 0), -100000, 100000),
    vz: clamp(number(particle.vz, 0), -100000, 100000),
    color: String(particle.color || "#ffffff").slice(0, 80),
    size: clamp(number(particle.size, 5), 0.5, 100),
    life,
    remaining: clamp(particle.remaining ?? life, 0, life),
    gravityScale: clamp(number(particle.gravityScale, 0), -10, 10),
    opacity: clamp(number(particle.opacity, 1), 0, 1),
    layer: String(particle.layer || "world").slice(0, 100)
  };
}

function objectBounds(object) {
  const collider = object.collider;
  const width = collider?.width ?? object.width * object.scaleX;
  const height = collider?.height ?? object.height * object.scaleY;
  const x = object.x + (collider?.offsetX || 0);
  const y = object.y + (collider?.offsetY || 0);
  const z = object.z + (collider?.offsetZ || 0);
  const depth = collider?.depth ?? 64;
  return { left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2, near: z - depth / 2, far: z + depth / 2, width, height, depth };
}

function overlaps(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top && a.near < b.far && a.far > b.near;
}

export function createGame2_5DAudioEngine({
  context = null,
  masterVolume = 1,
  muted = false,
  listenerPosition = { x: 0, z: 0 },
  stereoRange = 500
} = {}) {
  let audioContext = context;
  let ownsContext = false;
  if (!audioContext && typeof globalThis !== "undefined") {
    const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (AudioContextClass) {
      try {
        audioContext = new AudioContextClass();
        ownsContext = true;
      } catch { audioContext = null; }
    }
  }
  const sounds = new Map();
  const voices = new Set();
  let currentVolume = clamp(masterVolume, 0, 1);
  let isMuted = Boolean(muted);
  let listener = { x: number(listenerPosition.x), z: number(listenerPosition.z) };
  let masterGain = null;

  if (audioContext?.createGain) {
    masterGain = audioContext.createGain();
    masterGain.gain.value = isMuted ? 0 : currentVolume;
    masterGain.connect(audioContext.destination);
  }

  const output = () => masterGain || audioContext?.destination || null;
  return {
    get available() { return Boolean(audioContext && output()); },
    get soundCount() { return sounds.size; },
    get activeVoiceCount() { return voices.size; },
    registerSound(name, buffer, options = {}) {
      if (!name || !buffer) return { ok: false, reason: "sound-name-and-audio-buffer-required" };
      sounds.set(String(name), { buffer, volume: clamp(options.volume ?? 1, 0, 2), loop: options.loop === true });
      return { ok: true, name: String(name) };
    },
    async loadSound(name, source, options = {}) {
      if (!audioContext?.decodeAudioData || typeof globalThis.fetch !== "function") {
        return { ok: false, reason: "audio-buffer-decoder-or-fetch-unavailable" };
      }
      try {
        const response = await globalThis.fetch(source);
        if (!response.ok) return { ok: false, reason: "audio-asset-fetch-failed", status: response.status };
        const buffer = await audioContext.decodeAudioData(await response.arrayBuffer());
        return this.registerSound(name, buffer, options);
      } catch (error) {
        return { ok: false, reason: "audio-asset-decode-failed", message: String(error?.message || error) };
      }
    },
    removeSound(name) {
      return { ok: sounds.delete(String(name)) };
    },
    setListenerPosition(position = {}) {
      listener = { x: number(position.x), z: number(position.z) };
      return copy(listener);
    },
    setMasterVolume(nextVolume) {
      currentVolume = clamp(nextVolume, 0, 1);
      if (masterGain) masterGain.gain.value = isMuted ? 0 : currentVolume;
      return currentVolume;
    },
    setMuted(nextMuted) {
      isMuted = Boolean(nextMuted);
      if (masterGain) masterGain.gain.value = isMuted ? 0 : currentVolume;
      return isMuted;
    },
    async resume() {
      if (!audioContext?.resume) return { ok: false, reason: "web-audio-unavailable" };
      try { await audioContext.resume(); return { ok: true }; }
      catch (error) { return { ok: false, reason: "audio-context-resume-failed", message: String(error?.message || error) }; }
    },
    play(event = {}) {
      const name = String(event.name || "");
      const sound = sounds.get(name);
      if (!audioContext || !sound || typeof audioContext.createBufferSource !== "function" || !output()) {
        return { ok: false, reason: !audioContext ? "web-audio-unavailable" : "sound-not-registered", name };
      }
      try {
        const options = event.options || {};
        const position = event.position || options.position || listener;
        const dx = number(position.x) - listener.x;
        const dz = number(position.z) - listener.z;
        const distance = Math.hypot(dx, dz);
        const attenuation = 1 / (1 + distance / Math.max(1, stereoRange));
        const source = audioContext.createBufferSource();
        const gain = audioContext.createGain();
        const panner = audioContext.createStereoPanner ? audioContext.createStereoPanner() : null;
        source.buffer = sound.buffer;
        source.loop = options.loop ?? sound.loop;
        if (source.playbackRate) source.playbackRate.value = clamp(options.playbackRate ?? 1, 0.25, 4);
        gain.gain.value = clamp(sound.volume * clamp(options.volume ?? 1, 0, 2) * attenuation, 0, 2);
        source.connect(gain);
        if (panner) {
          panner.pan.value = clamp(dx / Math.max(1, stereoRange), -1, 1);
          gain.connect(panner);
          panner.connect(output());
        } else {
          gain.connect(output());
        }
        const voice = { name, source, gain, panner };
        voices.add(voice);
        source.onended = () => {
          voices.delete(voice);
          try { source.disconnect?.(); } catch {}
          try { gain.disconnect?.(); } catch {}
          try { panner?.disconnect?.(); } catch {}
        };
        source.start(0);
        return { ok: true, name, pan: panner?.pan.value ?? 0, attenuation, stop: () => {
          try { source.stop(); } catch { /* The voice may already have ended. */ }
          voices.delete(voice);
        } };
      } catch (error) {
        return { ok: false, reason: "audio-playback-failed", name, message: String(error?.message || error) };
      }
    },
    stop(name = null) {
      let stopped = 0;
      for (const voice of [...voices]) {
        if (name != null && voice.name !== String(name)) continue;
        try { voice.source.stop(); } catch { /* A completed source cannot be stopped twice. */ }
        voices.delete(voice);
        stopped++;
      }
      return { ok: true, stopped };
    },
    dispose() {
      this.stop();
      sounds.clear();
      try { masterGain?.disconnect?.(); } catch {}
      if (ownsContext) {
        try {
          const closing = audioContext?.close?.();
          closing?.catch?.(() => {});
        } catch { /* Closing an already closed context is harmless. */ }
      }
      return { ok: true };
    }
  };
}

export function createGame2_5DAssetManager({
  createImage = () => typeof Image !== "undefined" ? new Image() : null,
  onProgress = null
} = {}) {
  const assets = new Map();
  const pending = new Map();
  const notify = detail => {
    try { onProgress?.(copy(detail)); } catch { /* Progress observers cannot interrupt asset loading. */ }
  };
  const cancelRequest = (key, reason = "asset-load-cancelled") => {
    const request = pending.get(key);
    if (!request) return false;
    request.cancelled = true;
    pending.delete(key);
    if (request.image) {
      request.image.onload = null;
      request.image.onerror = null;
      try { request.image.src = ""; } catch {}
    }
    request.resolve?.({ ok: false, reason, id: key });
    notify({ id: key, loaded: assets.size, status: "cancelled" });
    return true;
  };
  const register = (id, asset, metadata = {}) => {
    const key = String(id || "").trim();
    if (!key || !asset) return { ok: false, reason: "asset-id-and-source-required" };
    cancelRequest(key, "asset-load-replaced-by-registration");
    const safeMetadata = copy(metadata) || {};
    assets.set(key, { asset, metadata: safeMetadata });
    notify({ id: key, loaded: assets.size, status: "loaded" });
    return { ok: true, id: key, metadata: copy(safeMetadata) };
  };
  return {
    get size() { return assets.size; },
    get pendingCount() { return pending.size; },
    register,
    async loadImage(id, source, options = {}) {
      const key = String(id || "").trim();
      if (!key || !source) return { ok: false, reason: "asset-id-and-image-source-required" };
      if (assets.has(key)) return { ok: true, id: key, cached: true, metadata: copy(assets.get(key).metadata) };
      if (pending.has(key)) return pending.get(key).promise;
      const request = { image: null, resolve: null, promise: null, cancelled: false };
      pending.set(key, request);
      request.promise = new Promise(resolve => {
        request.resolve = resolve;
        let image;
        try { image = createImage?.(); }
        catch (error) {
          pending.delete(key);
          resolve({ ok: false, reason: "image-factory-failed", message: String(error?.message || error) });
          return;
        }
        if (!image) {
          pending.delete(key);
          resolve({ ok: false, reason: "image-loading-unavailable" });
          return;
        }
        request.image = image;
        image.onload = () => {
          if (request.cancelled || pending.get(key) !== request) {
            resolve({ ok: false, reason: "asset-load-cancelled", id: key });
            return;
          }
          const metadata = {
            kind: "image",
            source: String(source),
            width: number(image.naturalWidth || image.width),
            height: number(image.naturalHeight || image.height)
          };
          assets.set(key, { asset: image, metadata });
          pending.delete(key);
          notify({ id: key, loaded: assets.size, status: "loaded" });
          resolve({ ok: true, id: key, metadata: copy(metadata) });
        };
        image.onerror = error => {
          if (pending.get(key) === request) pending.delete(key);
          notify({ id: key, loaded: assets.size, status: "failed" });
          resolve({ ok: false, reason: "image-load-failed", message: String(error?.message || error || "Image could not be loaded.") });
        };
        if ("crossOrigin" in image || options.crossOrigin) image.crossOrigin = options.crossOrigin ?? "anonymous";
        if ("decoding" in image) image.decoding = options.decoding || "async";
        image.src = String(source);
      });
      return request.promise;
    },
    resolve(id) { return assets.get(String(id))?.asset || null; },
    getMetadata(id) { return copy(assets.get(String(id))?.metadata || null); },
    remove(id) {
      const key = String(id);
      const removed = assets.delete(key);
      const cancelled = cancelRequest(key);
      return { ok: removed || cancelled, removed, cancelled };
    },
    snapshot() {
      return [...assets.entries()].map(([id, entry]) => ({ id, metadata: copy(entry.metadata) }));
    },
    clear() {
      const count = assets.size;
      const pendingCount = pending.size;
      for (const key of [...pending.keys()]) cancelRequest(key);
      assets.clear();
      return { ok: true, removed: count, cancelled: pendingCount };
    }
  };
}

export function createGame2_5DScene({
  width = 960,
  height = 540,
  projectionMode = "perspective",
  camera = {},
  layers = [],
  objects = [],
  gravity = 1500,
  worldBounds = null,
  ambientLight = 1,
  fog = null,
  fixedTimeStep = 1 / 60,
  maxSubSteps = 8,
  seed = 1729,
  time = 0,
  particles: initialParticles = [],
  randomState: initialRandomState = null,
  audio = null
} = {}) {
  const scene = {
    version: 2,
    projectionMode: ["perspective", "orthographic", "isometric"].includes(projectionMode) ? projectionMode : "perspective",
    width: Math.round(clamp(width, 1, 16384)),
    height: Math.round(clamp(height, 1, 16384)),
    camera: {
      x: number(camera.x),
      y: number(camera.y),
      z: number(camera.z),
      focalLength: clamp(camera.focalLength ?? 760, 80, 100000),
      zoom: clamp(camera.zoom ?? 1, 0.05, 20),
      rotation: number(camera.rotation),
      smoothing: clamp(camera.smoothing ?? 0.12, 0, 1),
      followId: camera.followId ? String(camera.followId) : null,
      lookAhead: clamp(camera.lookAhead ?? 0.12, 0, 2),
      shake: { x: number(camera.shake?.x), y: number(camera.shake?.y), strength: clamp(camera.shake?.strength ?? 0, 0, 100), decay: clamp(camera.shake?.decay ?? 0.9, 0, 0.999) },
      deadZone: camera.deadZone ? copy(camera.deadZone) : null
    },
    layers: (Array.isArray(layers) && layers.length ? layers : DEFAULT_LAYERS).slice(0, 64).map(normalizeLayer),
    objects: [],
    gravity: clamp(gravity, -10000, 10000),
    worldBounds: worldBounds ? {
      left: number(worldBounds.left, -1000000),
      right: number(worldBounds.right, 1000000),
      top: number(worldBounds.top, -1000000),
      bottom: number(worldBounds.bottom, 1000000),
      near: number(worldBounds.near, -100000),
      far: number(worldBounds.far, 100000)
    } : null,
    ambientLight: clamp(ambientLight, 0, 1),
    fog: fog ? { color: String(fog.color || "#8b98a8"), opacity: clamp(fog.opacity ?? 0.12, 0, 1), depth: clamp(fog.depth ?? 0.3, 0, 1) } : null
  };
  const ids = new Set();
  for (const [index, input] of (Array.isArray(objects) ? objects.slice(0, 5000) : []).entries()) {
    const object = normalizeObject(input, index);
    if (ids.has(object.id)) throw new Error("Duplicate 2.5D scene object id: " + object.id);
    ids.add(object.id);
    scene.objects.push(object);
  }

  const stepSeconds = clamp(fixedTimeStep, 1 / 240, 1 / 15);
  const subStepLimit = Math.round(clamp(maxSubSteps, 1, 32));
  let accumulator = 0;
  let disposed = false;
  let randomState = (Number(initialRandomState ?? seed) >>> 0) || 1;
  let particles = Array.isArray(initialParticles) ? initialParticles.slice(0, 5000).map(normalizeParticle) : [];
  let inputState = Object.create(null);
  let activeContacts = new Set();
  let activeContactDetails = new Map();
  let lastCollisionPairCount = 0;
  let audioEvents = [];
  const listeners = new Map();
  const inputDetachers = new Set();
  const audioAdapter = audio;
  const layerFor = id => scene.layers.find(layer => layer.id === id) || scene.layers.find(layer => layer.id === "world") || scene.layers[0];
  const random = () => {
    randomState = (1664525 * randomState + 1013904223) >>> 0;
    return randomState / 4294967296;
  };
  const emit = (type, detail = {}) => {
    const event = { type, time: sceneTime, ...copy(detail) };
    eventQueue.push(event);
    if (eventQueue.length > 2000) eventQueue.shift();
    for (const listener of listeners.get(type) || []) {
      try { listener(copy(event)); } catch { /* A game listener must not break the simulation loop. */ }
    }
    return event;
  };
  let sceneTime = Math.max(0, number(time));
  const eventQueue = [];
  const findObject = id => scene.objects.find(object => object.id === String(id)) || null;

  const project = object => {
    const layer = layerFor(object.layer);
    const depth = clamp(object.z - scene.camera.z + layer.depth, -scene.camera.focalLength + 1, 100000);
    const perspective = scene.projectionMode === "perspective" ? scene.camera.focalLength / (scene.camera.focalLength + depth) : 1;
    const scale = perspective * scene.camera.zoom;
    const dx = (object.x - scene.camera.x) * layer.parallax;
    const dy = object.y - scene.camera.y;
    const dz = (object.z - scene.camera.z) * layer.parallax;
    const cos = Math.cos(scene.camera.rotation);
    const sin = Math.sin(scene.camera.rotation);
    const shakeX = scene.camera.shake.x;
    const shakeY = scene.camera.shake.y;
    const baseX = scene.projectionMode === "isometric" ? (dx - dz) * Math.SQRT1_2 : dx;
    const baseY = scene.projectionMode === "isometric" ? (dx + dz) * 0.5 - dy : dy;
    const rotatedX = baseX * cos - baseY * sin;
    const rotatedY = baseX * sin + baseY * cos;
    return {
      id: object.id,
      name: object.name,
      layer: layer.id,
      world: { x: object.x, y: object.y, z: object.z },
      screen: {
        x: scene.width / 2 + rotatedX * scale + shakeX,
        y: scene.height / 2 + rotatedY * scale - depth * 0.12 + shakeY,
        scale
      },
      width: object.width * object.scaleX * scale,
      height: object.height * object.scaleY * scale,
      rotation: object.rotation + scene.camera.rotation,
      depth,
      opacity: object.opacity * layer.opacity,
      visible: object.visible && layer.visible,
      blendMode: object.payload?.visual?.blendMode || layer.blendMode,
      tint: object.payload?.visual?.tint || layer.tint,
      payload: object.payload,
      light: object.light,
      shadow: object.shadow,
      zIndex: object.zIndex,
      anchorX: object.anchorX,
      anchorY: object.anchorY
    };
  };

  const api = {
    get version() { return 2; },
    get time() { return sceneTime; },
    get objectCount() { return scene.objects.length; },
    get collisionPairCount() { return lastCollisionPairCount; },
    snapshot() {
      return {
        ...copy(scene),
        time: sceneTime,
        objects: scene.objects.map(copy),
        particles: particles.map(copy),
        randomState
      };
    },
    getObject(id) { return copy(findObject(id)); },
    getObjectsByTag(tag) { return scene.objects.filter(object => object.tags.includes(String(tag))).map(copy); },
    addObject(input) {
      if (disposed) return { ok: false, reason: "scene-disposed" };
      if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, reason: "invalid-object" };
      const object = normalizeObject(input, scene.objects.length);
      if (findObject(object.id)) return { ok: false, reason: "duplicate-object-id" };
      if (scene.objects.length >= 5000) return { ok: false, reason: "scene-object-limit-reached", limit: 5000 };
      scene.objects.push(object);
      emit("object_added", { objectId: object.id });
      return { ok: true, object: copy(object) };
    },
    removeObject(id) {
      if (disposed) return { ok: false, reason: "scene-disposed" };
      const index = scene.objects.findIndex(object => object.id === String(id));
      if (index < 0) return { ok: false, reason: "unknown-object" };
      scene.objects.splice(index, 1);
      emit("object_removed", { objectId: String(id) });
      if (scene.camera.followId === String(id)) scene.camera.followId = null;
      return { ok: true };
    },
    projectPoint(point = {}) {
      return project(normalizeObject({ ...point, id: point.id || "point", width: point.width ?? 0, height: point.height ?? 0 }));
    },
    renderFrame() {
      return scene.objects.filter(object => object.visible && layerFor(object.layer)?.visible)
        .map(project)
        .sort((a, b) => b.depth - a.depth || a.zIndex - b.zIndex || a.screen.y - b.screen.y || a.id.localeCompare(b.id));
    },
    renderToCanvas(context, {
      resolveAsset = () => null,
      clear = true,
      background = "#080a12",
      drawShadows = true,
      drawLighting = true,
      drawFog = true
    } = {}) {
      if (!context || typeof context.save !== "function" || typeof context.restore !== "function" || typeof context.fillRect !== "function") {
        return { ok: false, reason: "2-5d-renderer-requires-canvas-2d-context" };
      }
      const canvas = context.canvas;
      if (!canvas) return { ok: false, reason: "2-5d-renderer-requires-canvas" };
      const scaleX = canvas.width / scene.width;
      const scaleY = canvas.height / scene.height;
      const frame = api.renderFrame();
      const lightSources = [];
      let drawn = 0;
      context.save();
      if (typeof context.setTransform === "function") context.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      if (clear) {
        context.fillStyle = background;
        context.fillRect(0, 0, scene.width, scene.height);
      }
      for (const item of frame) {
        const visual = item.payload?.visual || item.payload || {};
        const x = item.screen.x - item.width * item.anchorX;
        const y = item.screen.y - item.height * item.anchorY;
        let image = null;
        if (visual.assetId) {
          try { image = resolveAsset(visual.assetId, item); }
          catch { image = null; }
        }
        context.save();
        context.globalAlpha = item.opacity * clamp(visual.opacity ?? 1, 0, 1);
        context.globalCompositeOperation = String(visual.blendMode || item.blendMode || "source-over");
        if (typeof context.translate === "function") context.translate(item.screen.x, item.screen.y);
        if (typeof context.rotate === "function" && item.rotation) context.rotate(item.rotation);
        if (drawShadows && item.shadow) {
          const shadow = item.shadow;
          context.save();
          context.globalAlpha = clamp(shadow.opacity ?? 0.24, 0, 1) * item.opacity;
          context.fillStyle = String(shadow.color || "#000000");
          if (typeof context.beginPath === "function" && typeof context.ellipse === "function") {
            context.beginPath();
            context.ellipse(0, item.height * 0.38, Math.max(1, item.width * (shadow.scaleX ?? 0.8) / 2), Math.max(1, item.height * (shadow.scaleY ?? 0.22) / 2), 0, 0, Math.PI * 2);
            context.fill();
          }
          context.restore();
        }
        let imageDrawn = false;
        if (image && typeof context.drawImage === "function" && image.complete !== false && (image.naturalWidth == null || image.naturalWidth > 0)) {
          try {
            const frameRect = visual.frame || item.payload?.animationFrame?.rect;
            if (frameRect && frameRect.width > 0 && frameRect.height > 0) {
              context.drawImage(image, frameRect.x, frameRect.y, frameRect.width, frameRect.height, -item.width * item.anchorX, -item.height * item.anchorY, item.width, item.height);
            } else {
              context.drawImage(image, -item.width * item.anchorX, -item.height * item.anchorY, item.width, item.height);
            }
            imageDrawn = true;
          } catch { imageDrawn = false; }
        }
        if (!imageDrawn) {
          const kind = String(visual.kind || visual.type || "rect").toLowerCase();
          context.fillStyle = String(visual.color || "#9aa4b2");
          context.strokeStyle = String(visual.stroke || "transparent");
          context.lineWidth = clamp(visual.lineWidth ?? 1, 0, 100);
          const left = -item.width * item.anchorX;
          const top = -item.height * item.anchorY;
          if (kind === "ellipse" || kind === "circle" || kind === "character") {
            context.beginPath();
            context.ellipse(0, 0, Math.max(1, item.width / 2), Math.max(1, item.height / 2), 0, 0, Math.PI * 2);
            context.fill();
            if (visual.stroke) context.stroke();
          } else if (kind === "polygon" && Array.isArray(visual.points) && visual.points.length >= 3) {
            context.beginPath();
            visual.points.forEach((point, index) => {
              const px = number(point.x) * item.screen.scale;
              const py = number(point.y) * item.screen.scale;
              if (index === 0) context.moveTo(px, py); else context.lineTo(px, py);
            });
            context.closePath();
            context.fill();
            if (visual.stroke) context.stroke();
          } else if (kind === "line") {
            context.beginPath();
            context.moveTo(left, top);
            context.lineTo(left + item.width, top + item.height);
            context.strokeStyle = String(visual.stroke || visual.color || "#ffffff");
            context.stroke();
          } else {
            context.fillRect(left, top, Math.max(1, item.width), Math.max(1, item.height));
            if (visual.stroke && typeof context.strokeRect === "function") context.strokeRect(left, top, item.width, item.height);
          }
          if (visual.label && typeof context.fillText === "function") {
            context.fillStyle = String(visual.labelColor || "#ffffff");
            context.font = String(visual.font || "14px sans-serif");
            context.textAlign = "center";
            context.fillText(String(visual.label).slice(0, 100), 0, top - 6);
          }
        }
        if (item.tint && typeof context.fillRect === "function") {
          context.globalCompositeOperation = "source-atop";
          context.fillStyle = item.tint;
          context.fillRect(-item.width * item.anchorX, -item.height * item.anchorY, item.width, item.height);
        }
        context.restore();
        if (drawLighting && item.light && Number(item.light.radius) > 0) {
          lightSources.push({
            x: item.screen.x,
            y: item.screen.y,
            radius: clamp(item.light.radius * item.screen.scale, 1, 3000),
            color: String(item.light.color || "rgba(255,220,150,.3)"),
            blendMode: String(item.light.blendMode || "screen")
          });
        }
        drawn++;
      }
      for (const particle of particles) {
        const projected = project({ ...normalizeObject({ ...particle, id: particle.id, width: particle.size, height: particle.size }), shadow: null, light: null });
        context.save();
        context.globalAlpha = clamp(particle.opacity, 0, 1);
        context.fillStyle = String(particle.color || "#ffffff");
        context.beginPath();
        context.arc(projected.screen.x, projected.screen.y, Math.max(0.5, projected.width / 2), 0, Math.PI * 2);
        context.fill();
        context.restore();
        drawn++;
      }
      if (drawLighting && scene.ambientLight < 1) {
        context.save();
        context.globalAlpha = 1 - scene.ambientLight;
        context.fillStyle = "#07101d";
        context.fillRect(0, 0, scene.width, scene.height);
        context.restore();
      }
      if (drawLighting && typeof context.createRadialGradient === "function") {
        for (const light of lightSources) {
          const glow = context.createRadialGradient(light.x, light.y, 0, light.x, light.y, light.radius);
          glow.addColorStop(0, light.color);
          glow.addColorStop(1, "rgba(0,0,0,0)");
          context.save();
          context.globalCompositeOperation = light.blendMode;
          context.fillStyle = glow;
          context.beginPath();
          context.arc(light.x, light.y, light.radius, 0, Math.PI * 2);
          context.fill();
          context.restore();
        }
      }
      if (drawFog && scene.fog?.opacity > 0) {
        context.save();
        const fogStart = scene.height * (1 - scene.fog.depth);
        const fogGradient = typeof context.createLinearGradient === "function"
          ? context.createLinearGradient(0, fogStart, 0, scene.height)
          : null;
        if (fogGradient?.addColorStop) {
          fogGradient.addColorStop(0, "rgba(0,0,0,0)");
          fogGradient.addColorStop(1, scene.fog.color);
          context.globalAlpha = scene.fog.opacity;
          context.fillStyle = fogGradient;
        } else {
          context.globalAlpha = scene.fog.opacity;
          context.fillStyle = scene.fog.color;
        }
        context.fillRect(0, fogStart, scene.width, scene.height - fogStart);
        context.restore();
      }
      context.restore();
      return { ok: true, drawn, objectCount: frame.length, particleCount: particles.length, width: canvas.width, height: canvas.height, dimension: "2.5d", projectionMode: scene.projectionMode, sceneVersion: 2 };
    },
    moveCamera(x, y, zoom = scene.camera.zoom) {
      if (disposed) return { ok: false, reason: "scene-disposed" };
      scene.camera.x = clamp(x, -1000000, 1000000);
      scene.camera.y = clamp(y, -1000000, 1000000);
      scene.camera.zoom = clamp(zoom, 0.05, 20);
      return copy(scene.camera);
    },
    setCamera(patch = {}) {
      if (disposed) return { ok: false, reason: "scene-disposed" };
      for (const key of ["x", "y", "z", "rotation"]) if (key in patch) scene.camera[key] = number(patch[key], scene.camera[key]);
      if ("zoom" in patch) scene.camera.zoom = clamp(patch.zoom, 0.05, 20);
      if ("focalLength" in patch) scene.camera.focalLength = clamp(patch.focalLength, 80, 100000);
      if ("smoothing" in patch) scene.camera.smoothing = clamp(patch.smoothing, 0, 1);
      if ("followId" in patch) scene.camera.followId = patch.followId == null ? null : String(patch.followId);
      return copy(scene.camera);
    },
    followCamera(objectId, options = {}) {
      if (disposed) return { ok: false, reason: "scene-disposed" };
      const object = findObject(objectId);
      if (!object) return { ok: false, reason: "unknown-follow-target" };
      scene.camera.followId = object.id;
      if ("smoothing" in options) scene.camera.smoothing = clamp(options.smoothing, 0, 1);
      if ("lookAhead" in options) scene.camera.lookAhead = clamp(options.lookAhead, 0, 2);
      return { ok: true, camera: copy(scene.camera) };
    },
    shakeCamera(strength = 8, decay = 0.88) {
      if (disposed) return { ok: false, reason: "scene-disposed" };
      scene.camera.shake.strength = clamp(strength, 0, 100);
      scene.camera.shake.decay = clamp(decay, 0, 0.999);
      return { ok: true };
    },
    setLayerVisibility(layerId, visible) {
      if (disposed) return { ok: false, reason: "scene-disposed" };
      const layer = scene.layers.find(layer => layer.id === String(layerId));
      if (!layer) return { ok: false, reason: "unknown-layer" };
      layer.visible = Boolean(visible);
      return { ok: true, layer: copy(layer) };
    },
    updateObject(id, patch = {}) {
      if (disposed) return { ok: false, reason: "scene-disposed" };
      const object = findObject(id);
      if (!object || !patch || typeof patch !== "object" || Array.isArray(patch)) return { ok: false, reason: "unknown-object-or-invalid-patch" };
      const merged = normalizeObject({ ...object, ...patch, id: object.id }, scene.objects.indexOf(object));
      Object.assign(object, merged);
      emit("object_updated", { objectId: object.id, fields: Object.keys(patch) });
      return { ok: true, object: copy(object) };
    },
    setInputState(patch = {}) {
      if (disposed) return { ok: false, reason: "scene-disposed" };
      for (const [key, value] of Object.entries(patch || {})) inputState[String(key)] = Boolean(value);
      return copy(inputState);
    },
    getInputState() { return copy(inputState); },
    clearInput() { inputState = Object.create(null); },
    attachInput(target = typeof window !== "undefined" ? window : null, bindings = {}) {
      if (disposed) return { ok: false, reason: "scene-disposed" };
      if (!target?.addEventListener || !target?.removeEventListener) return { ok: false, reason: "keyboard-event-target-unavailable" };
      const map = {
        ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
        ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down",
        Space: "jump", KeyE: "interact", KeyF: "attack",
        ...bindings
      };
      const down = event => {
        const action = map[event.code] || map[event.key];
        if (!action) return;
        inputState[action] = true;
        if (["left", "right", "up", "down", "jump", "interact", "attack"].includes(action)) event.preventDefault?.();
      };
      const up = event => {
        const action = map[event.code] || map[event.key];
        if (action) inputState[action] = false;
      };
      const blur = () => api.clearInput();
      target.addEventListener("keydown", down);
      target.addEventListener("keyup", up);
      target.addEventListener("blur", blur);
      const detach = () => {
        target.removeEventListener("keydown", down);
        target.removeEventListener("keyup", up);
        target.removeEventListener("blur", blur);
        inputDetachers.delete(detach);
        api.clearInput();
      };
      inputDetachers.add(detach);
      return { ok: true, detach };
    },
    on(type, listener) {
      if (disposed || typeof listener !== "function") return () => {};
      const key = String(type);
      if (!listeners.has(key)) listeners.set(key, new Set());
      listeners.get(key).add(listener);
      return () => listeners.get(key)?.delete(listener);
    },
    drainEvents() { return eventQueue.splice(0).map(copy); },
    drainAudioEvents() { return audioEvents.splice(0).map(copy); },
    playSound(name, options = {}) {
      if (disposed) return { ok: false, reason: "scene-disposed" };
      const sourceObject = options.objectId ? findObject(options.objectId) : null;
      const position = options.position || (sourceObject ? { x: sourceObject.x, y: sourceObject.y, z: sourceObject.z } : null);
      const event = { name: String(name), options: copy(options), ...(position ? { position: copy(position) } : {}), time: sceneTime };
      audioEvents.push(event);
      if (audioEvents.length > 512) audioEvents.shift();
      let playback = null;
      try { playback = audioAdapter?.play?.(event) ?? null; }
      catch (error) { playback = { ok: false, reason: "audio-adapter-error", message: String(error?.message || error) }; }
      emit("audio", event);
      return { ok: true, event: copy(event), playback: copy(playback) };
    },
    playAnimation(objectId, name, { restart = true, loop } = {}) {
      if (disposed) return { ok: false, reason: "scene-disposed" };
      const object = findObject(objectId);
      if (!object) return { ok: false, reason: "unknown-object" };
      const clip = object.animations?.[name];
      if (!clip) return { ok: false, reason: "unknown-animation" };
      if (!object.animation || object.animation.name !== name || restart) {
        object.animation = { name: String(name), time: 0, frameIndex: 0, playing: true, loop: loop ?? clip.loop !== false };
        emit("animation_started", { objectId: object.id, animation: name });
      }
      return { ok: true, animation: copy(object.animation) };
    },
    spawnParticles({ x = 0, y = 0, z = 0, count = 8, color = "#ffffff", size = 5, life = 0.6, speed = 100, spread = Math.PI * 2, gravityScale = 0, layer = "world" } = {}) {
      if (disposed) return { ok: false, reason: "scene-disposed", count: 0 };
      const safeCount = Math.min(Math.round(clamp(count, 0, 500)), Math.max(0, 5000 - particles.length));
      for (let index = 0; index < safeCount; index++) {
        const angle = random() * spread;
        const magnitude = random() * speed;
        particles.push({
          id: "particle-" + randomState.toString(36) + "-" + index,
          x: number(x), y: number(y), z: number(z),
          vx: Math.cos(angle) * magnitude,
          vy: Math.sin(angle) * magnitude,
          vz: (random() - 0.5) * magnitude * 0.25,
          color: String(color),
          size: clamp(size * (0.55 + random() * 0.9), 0.5, 100),
          life: clamp(life, 0.01, 30),
          remaining: clamp(life, 0.01, 30),
          gravityScale: clamp(gravityScale, -10, 10),
          opacity: 1,
          layer: String(layer)
        });
      }
      return { ok: true, count: safeCount };
    },
    interact(objectId, radius = 90) {
      if (disposed) return { ok: false, reason: "scene-disposed" };
      const actor = findObject(objectId);
      if (!actor) return { ok: false, reason: "unknown-actor" };
      const candidates = scene.objects.filter(object => object.id !== actor.id && object.visible && object.interactable)
        .map(object => ({ object, distance: Math.hypot(object.x - actor.x, object.y - actor.y, (object.z - actor.z) * 0.5) }))
        .filter(item => item.distance <= clamp(radius, 0, 10000))
        .sort((a, b) => a.distance - b.distance);
      const target = candidates[0]?.object;
      if (!target) return { ok: false, reason: "no-interactable-in-range" };
      emit("interaction", { actorId: actor.id, targetId: target.id });
      return { ok: true, target: copy(target), distance: candidates[0].distance };
    },
    update(deltaSeconds, input = null) {
      if (disposed) return { ok: false, reason: "scene-disposed" };
      const rawDelta = Math.max(0, number(deltaSeconds));
      const dt = clamp(rawDelta, 0, 0.25);
      if (input) api.setInputState(input);
      const requestedAccumulator = accumulator + dt;
      const droppedTimeSeconds = Math.max(0, rawDelta - dt) + Math.max(0, requestedAccumulator - stepSeconds * subStepLimit);
      accumulator = Math.min(requestedAccumulator, stepSeconds * subStepLimit);
      let steps = 0;
      while (accumulator >= stepSeconds && steps < subStepLimit) {
        simulate(stepSeconds);
        accumulator -= stepSeconds;
        steps++;
      }
      return { ok: true, steps, alpha: accumulator / stepSeconds, time: sceneTime, droppedTimeSeconds };
    },
    save() {
      return { schemaVersion: 2, scene: api.snapshot() };
    },
    load(payload) {
      if (disposed) return { ok: false, reason: "scene-disposed" };
      if (!payload || ![1, 2].includes(payload.schemaVersion) || !payload.scene ||
        !Array.isArray(payload.scene.layers) || !Array.isArray(payload.scene.objects) ||
        !Number.isFinite(Number(payload.scene.width)) || !Number.isFinite(Number(payload.scene.height))) {
        return { ok: false, reason: "invalid-or-unsupported-2-5d-scene-save" };
      }
      try {
        const restored = createGame2_5DScene(payload.scene);
        const restoredState = restored.snapshot();
        Object.assign(scene, copy(restoredState));
        delete scene.time;
        delete scene.particles;
        delete scene.randomState;
        particles = copy(restoredState.particles || []);
        randomState = restoredState.randomState || randomState;
        sceneTime = number(restoredState.time, 0);
        accumulator = 0;
        activeContacts = new Set();
        activeContactDetails = new Map();
        audioEvents = [];
        return { ok: true, snapshot: api.snapshot() };
      } catch (error) {
        return { ok: false, reason: "invalid-2-5d-scene-save", message: String(error?.message || error) };
      }
    },
    dispose() {
      disposed = true;
      for (const detach of [...inputDetachers]) detach();
      inputDetachers.clear();
      api.clearInput();
      listeners.clear();
      particles = [];
      activeContacts.clear();
      return { ok: true };
    }
  };

  function applyController(object, dt, wasGrounded) {
    if (!object.controller?.enabled || !object.body?.enabled) return;
    const horizontal = (inputState.right ? 1 : 0) - (inputState.left ? 1 : 0);
    const control = wasGrounded ? 1 : object.controller.airControl;
    const desired = horizontal * object.controller.speed;
    const depthAxis = (inputState.down ? 1 : 0) - (inputState.up ? 1 : 0);
    const desiredDepth = depthAxis * object.controller.depthSpeed;
    object.body.velocity.x += (desired - object.body.velocity.x) * clamp(control * 14 * dt, 0, 1);
    object.body.velocity.z += (desiredDepth - object.body.velocity.z) * clamp(control * 14 * dt, 0, 1);
    if (inputState.jump && wasGrounded) {
      object.body.velocity.y = -object.controller.jumpVelocity;
      object.body.grounded = false;
      emit("jump", { objectId: object.id });
      api.playSound("jump", { objectId: object.id });
    }
  }

  function integrateBodies(dt) {
    for (const object of scene.objects) {
      const body = object.body;
      if (!body?.enabled || body.type === "static") continue;
      const wasGrounded = body.grounded;
      applyController(object, dt, wasGrounded);
      body.grounded = false;
      if (body.type === "dynamic") body.velocity.y += scene.gravity * body.gravityScale * dt;
      body.velocity.x += body.acceleration.x * dt;
      body.velocity.y += body.acceleration.y * dt;
      body.velocity.z += body.acceleration.z * dt;
      const speed = Math.hypot(body.velocity.x, body.velocity.y, body.velocity.z);
      if (speed > body.maxSpeed) {
        const ratio = body.maxSpeed / speed;
        body.velocity.x *= ratio; body.velocity.y *= ratio; body.velocity.z *= ratio;
      }
      object.x += body.velocity.x * dt;
      object.y += body.velocity.y * dt;
      object.z += body.velocity.z * dt;
      body.velocity.x *= Math.pow(body.friction, dt * 60);
      body.velocity.z *= Math.pow(body.friction, dt * 60);
      if (body.type === "dynamic") body.velocity.y *= Math.pow(Math.max(body.friction, 0.98), dt * 60);
      if (scene.worldBounds) clampToWorld(object);
    }
  }

  function clampToWorld(object) {
    const bounds = objectBounds(object);
    const world = scene.worldBounds;
    if (bounds.left < world.left) { object.x += world.left - bounds.left; if (object.body) object.body.velocity.x = Math.max(0, object.body.velocity.x); }
    if (bounds.right > world.right) { object.x -= bounds.right - world.right; if (object.body) object.body.velocity.x = Math.min(0, object.body.velocity.x); }
    if (bounds.top < world.top) { object.y += world.top - bounds.top; if (object.body) object.body.velocity.y = Math.max(0, object.body.velocity.y); }
    if (bounds.bottom > world.bottom) {
      object.y -= bounds.bottom - world.bottom;
      if (object.body) { object.body.velocity.y = Math.min(0, object.body.velocity.y); object.body.grounded = true; }
    }
    if (bounds.near < world.near) { object.z += world.near - bounds.near; if (object.body) object.body.velocity.z = Math.max(0, object.body.velocity.z); }
    if (bounds.far > world.far) { object.z -= bounds.far - world.far; if (object.body) object.body.velocity.z = Math.min(0, object.body.velocity.z); }
  }

  function resolveCollisions() {
    const currentContacts = new Set();
    const currentDetails = new Map();
    const collidable = scene.objects.filter(object => object.visible && object.collider?.enabled);
    const buckets = new Map();
    const candidatePairs = new Map();
    const overflow = [];
    const cellSize = 128;
    const maxCellsPerObject = 256;

    // Spatial hashing keeps broad-phase work proportional to occupied world cells
    // instead of comparing every object against every other object.
    for (const object of collidable) {
      const bounds = objectBounds(object);
      const minCellX = Math.floor(bounds.left / cellSize);
      const maxCellX = Math.floor((bounds.right - 0.001) / cellSize);
      const minCellY = Math.floor(bounds.top / cellSize);
      const maxCellY = Math.floor((bounds.bottom - 0.001) / cellSize);
      const cellCount = (maxCellX - minCellX + 1) * (maxCellY - minCellY + 1);
      if (cellCount > maxCellsPerObject) {
        overflow.push(object);
        continue;
      }
      for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
        for (let cellY = minCellY; cellY <= maxCellY; cellY++) {
          const cellKey = cellX + "," + cellY;
          const bucket = buckets.get(cellKey) || [];
          for (const other of bucket) {
            const key = pairKey(object.id, other.id);
            if (!candidatePairs.has(key)) candidatePairs.set(key, [other, object]);
          }
          bucket.push(object);
          buckets.set(cellKey, bucket);
        }
      }
    }
    for (const large of overflow) {
      for (const other of collidable) {
        if (large === other) continue;
        const key = pairKey(large.id, other.id);
        if (!candidatePairs.has(key)) candidatePairs.set(key, [large, other]);
      }
    }

    const pairs = [...candidatePairs.values()].sort((left, right) =>
      left[0].id.localeCompare(right[0].id) || left[1].id.localeCompare(right[1].id)
    );
    lastCollisionPairCount = pairs.length;

    for (const [a, b] of pairs) {
      const depthA = a.z + (layerFor(a.layer)?.depth || 0);
      const depthB = b.z + (layerFor(b.layer)?.depth || 0);
      if (Math.abs(depthA - depthB) > Math.min(a.collider.depthTolerance, b.collider.depthTolerance)) continue;
      if (!(a.collider.mask & b.collider.category) || !(b.collider.mask & a.collider.category)) continue;
      const ba = objectBounds(a);
      const bb = objectBounds(b);
      if (!overlaps(ba, bb)) continue;

      const key = pairKey(a.id, b.id);
      const sensor = a.collider.sensor || b.collider.sensor;
      currentContacts.add(key);
      currentDetails.set(key, { a: a.id, b: b.id, sensor });
      if (!sensor) resolvePair(a, b, ba, bb);
      if (!activeContacts.has(key)) emit("collision_enter", { a: a.id, b: b.id, sensor });
      if (sensor) emit("trigger_stay", { a: a.id, b: b.id });
      else emit("collision_stay", { a: a.id, b: b.id });
      if (sensor && !activeContacts.has(key)) emit("trigger_enter", { a: a.id, b: b.id });
    }

    for (const [key, detail] of activeContactDetails) {
      if (!currentContacts.has(key)) {
        emit("collision_exit", { a: detail.a, b: detail.b });
        if (detail.sensor) emit("trigger_exit", { a: detail.a, b: detail.b });
      }
    }
    activeContacts = currentContacts;
    activeContactDetails = currentDetails;
  }

  function resolvePair(a, b, ba, bb) {
    const overlapX = Math.min(ba.right - bb.left, bb.right - ba.left);
    const overlapY = Math.min(ba.bottom - bb.top, bb.bottom - ba.top);
    const overlapZ = Math.min(ba.far - bb.near, bb.far - ba.near);
    const bodyA = a.body;
    const bodyB = b.body;
    const dynamicA = bodyA?.enabled && bodyA.type === "dynamic";
    const dynamicB = bodyB?.enabled && bodyB.type === "dynamic";
    if (!dynamicA && !dynamicB) return;
    const inverseMassA = dynamicA ? 1 / Math.max(0.001, bodyA.mass) : 0;
    const inverseMassB = dynamicB ? 1 / Math.max(0.001, bodyB.mass) : 0;
    const inverseMassTotal = inverseMassA + inverseMassB || 1;
    const shareA = inverseMassA / inverseMassTotal;
    const shareB = inverseMassB / inverseMassTotal;
    const axis = overlapX <= overlapY && overlapX <= overlapZ ? "x" : overlapY <= overlapZ ? "y" : "z";
    const direction = a[axis] < b[axis] ? -1 : 1;
    const penetration = axis === "x" ? overlapX : axis === "y" ? overlapY : overlapZ;
    const restitution = Math.max(bodyA?.restitution || 0, bodyB?.restitution || 0);
    a[axis] += direction * penetration * shareA;
    b[axis] -= direction * penetration * shareB;
    if (bodyA && dynamicA) {
      if (axis === "y" && direction < 0 && bodyA.velocity.y > 0) bodyA.grounded = true;
      if (bodyA.velocity[axis] * direction < 0) bodyA.velocity[axis] = Math.abs(bodyA.velocity[axis]) * direction * restitution;
    }
    if (bodyB && dynamicB) {
      if (axis === "y" && direction > 0 && bodyB.velocity.y > 0) bodyB.grounded = true;
      if (bodyB.velocity[axis] * direction > 0) bodyB.velocity[axis] = -Math.abs(bodyB.velocity[axis]) * direction * restitution;
    }
  }

  function updateAnimations(dt) {
    for (const object of scene.objects) {
      const state = object.animation;
      const clip = state && object.animations?.[state.name];
      if (!state?.playing || !clip) continue;
      state.time += dt;
      const frames = Array.isArray(clip.frames) ? clip.frames : [];
      const totalDuration = frames.reduce((sum, frame) => sum + Math.max(0.001, number(frame.duration, 1 / Math.max(1, number(clip.frameRate, 8)))), 0);
      if (frames.length) {
        let time = state.time;
        const finished = !state.loop && time >= totalDuration;
        if (state.loop && totalDuration > 0) time %= totalDuration;
        let elapsed = 0;
        let frameIndex = finished ? frames.length - 1 : 0;
        if (!finished) {
          for (; frameIndex < frames.length - 1; frameIndex++) {
            elapsed += Math.max(0.001, number(frames[frameIndex].duration, 1 / Math.max(1, number(clip.frameRate, 8))));
            if (time < elapsed) break;
          }
        } else {
          state.time = totalDuration;
          state.playing = false;
          emit("animation_finished", { objectId: object.id, animation: state.name });
        }
        state.frameIndex = frameIndex;
        const frame = frames[frameIndex];
        object.payload.animationFrame = copy(frame);
        const assetId = frame.assetId || clip.assetId || object.payload?.visual?.assetId;
        if (assetId) object.payload.visual = { ...(object.payload.visual || {}), assetId, frame: frame.rect || frame.sourceRect || null };
        else if (frame.visual && typeof frame.visual === "object") object.payload.visual = { ...(object.payload.visual || {}), ...copy(frame.visual) };
      } else if (clip.frameCount) {
        const fps = clamp(clip.frameRate ?? 8, 0.1, 120);
        const frameCount = Math.max(1, Math.floor(clip.frameCount));
        const totalDuration = frameCount / fps;
        if (!state.loop && state.time >= totalDuration) {
          state.time = totalDuration;
          state.frameIndex = frameCount - 1;
          state.playing = false;
          emit("animation_finished", { objectId: object.id, animation: state.name });
        } else {
          state.frameIndex = state.loop ? Math.floor(state.time * fps) % frameCount : Math.min(frameCount - 1, Math.floor(state.time * fps));
        }
        const frameWidth = number(clip.frameWidth ?? clip.width);
        const frameHeight = number(clip.frameHeight ?? clip.height);
        const columns = Math.max(1, Math.floor(number(clip.columns, frameCount)));
        if (clip.assetId && frameWidth > 0 && frameHeight > 0) {
          const column = state.frameIndex % columns;
          const row = Math.floor(state.frameIndex / columns);
          const spacing = Math.max(0, number(clip.spacing));
          const margin = Math.max(0, number(clip.margin));
          const rect = {
            x: margin + column * (frameWidth + spacing),
            y: margin + row * (frameHeight + spacing),
            width: frameWidth,
            height: frameHeight
          };
          object.payload.animationFrame = { assetId: clip.assetId, rect };
          object.payload.visual = { ...(object.payload.visual || {}), assetId: clip.assetId, frame: rect };
        }
      }
    }
  }

  function updateParticles(dt) {
    for (const particle of particles) {
      particle.remaining -= dt;
      particle.vy += scene.gravity * particle.gravityScale * dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.z += particle.vz * dt;
      particle.opacity = clamp(particle.remaining / particle.life, 0, 1);
    }
    particles = particles.filter(particle => particle.remaining > 0);
  }

  function updateCamera(dt) {
    const target = scene.camera.followId && findObject(scene.camera.followId);
    if (target) {
      const lookAhead = target.body?.velocity?.x * scene.camera.lookAhead || 0;
      const desiredX = target.x + lookAhead;
      const desiredY = target.y - target.height * 0.15;
      const desiredZ = target.z;
      const deadZone = scene.camera.deadZone;
      let followX = desiredX;
      let followY = desiredY;
      if (deadZone) {
        const halfWidth = Math.max(0, number(deadZone.width)) / 2;
        const halfHeight = Math.max(0, number(deadZone.height)) / 2;
        if (desiredX < scene.camera.x - halfWidth) followX = desiredX + halfWidth;
        else if (desiredX > scene.camera.x + halfWidth) followX = desiredX - halfWidth;
        else followX = scene.camera.x;
        if (desiredY < scene.camera.y - halfHeight) followY = desiredY + halfHeight;
        else if (desiredY > scene.camera.y + halfHeight) followY = desiredY - halfHeight;
        else followY = scene.camera.y;
      }
      const smoothing = 1 - Math.pow(1 - scene.camera.smoothing, dt * 60);
      scene.camera.x += (followX - scene.camera.x) * smoothing;
      scene.camera.y += (followY - scene.camera.y) * smoothing;
      scene.camera.z += (desiredZ - scene.camera.z) * smoothing;
    }
    if (scene.camera.shake.strength > 0.05) {
      const amount = scene.camera.shake.strength;
      scene.camera.shake.x = (random() * 2 - 1) * amount;
      scene.camera.shake.y = (random() * 2 - 1) * amount;
      scene.camera.shake.strength *= scene.camera.shake.decay;
    } else {
      scene.camera.shake.x = 0;
      scene.camera.shake.y = 0;
      scene.camera.shake.strength = 0;
    }
    try { audioAdapter?.setListenerPosition?.({ x: scene.camera.x, z: scene.camera.z }); }
    catch { /* Spatial audio tracking must never interrupt simulation. */ }
  }

  function simulate(dt) {
    sceneTime += dt;
    integrateBodies(dt);
    resolveCollisions();
    updateAnimations(dt);
    updateParticles(dt);
    updateCamera(dt);
  }

  return api;
}

/**
 * Selects the best available authored player clip from live movement state.
 * Clip aliases keep creator-authored naming flexible without inventing clips.
 */
export function updateGame2_5DPlayerAnimation(scene, playerId, input = {}) {
  if (!scene?.getObject || !scene?.playAnimation) return { ok: false, reason: "scene-animation-api-unavailable" };
  const player = scene.getObject(playerId);
  if (!player) return { ok: false, reason: "unknown-player" };
  const clips = player.animations || {};
  const moving = Math.hypot(
    Number(player.body?.velocity?.x) || 0,
    Number(player.body?.velocity?.z) || 0
  ) > 18 || Boolean(input.left || input.right || input.up || input.down);
  const verticalSpeed = Math.abs(Number(player.body?.velocity?.y) || 0);
  const airborne = Boolean(player.body?.enabled && player.body.type === "dynamic" && !player.body.grounded && verticalSpeed > 30);
  const candidates = input.attack ? ["attack", "strike", "combat"]
    : input.jump || airborne ? ["jump", "fall", "air", "idle"]
    : moving ? ["run", "walk", "move", "idle"]
    : ["idle", "stand", "breathing"];
  const name = candidates.find(candidate => clips[candidate]);
  if (!name) return { ok: false, reason: "no-matching-player-animation-clip", candidates };
  if (player.animation?.name === name && player.animation.playing) {
    return { ok: true, changed: false, animation: player.animation };
  }
  const result = scene.playAnimation(playerId, name, { restart: false, loop: name !== "attack" && name !== "strike" && name !== "combat" });
  return { ...result, changed: Boolean(result.ok), selected: name };
}

