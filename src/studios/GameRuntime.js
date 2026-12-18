/**
 * NYX Game Runtime — dependency-free 2D playable runtime foundation.
 * This is a real simulation/runtime core, not a 3D renderer or multiplayer server.
 * Rendering, storage and input are injected so the simulation remains testable.
 */
const number = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const cleanId = value => String(value ?? "").trim().slice(0, 100);

export function createGameEntity(input = {}) {
  const id = cleanId(input.id);
  if (!id) throw new TypeError("Every game entity needs a non-empty id.");
  const size = input.size || {};
  const velocity = input.velocity || {};
  return {
    id, type: cleanId(input.type || "entity"),
    x: number(input.x), y: number(input.y),
    width: clamp(number(input.width ?? size.width, 24), 1, 10000),
    height: clamp(number(input.height ?? size.height, 24), 1, 10000),
    vx: number(input.vx ?? velocity.x), vy: number(input.vy ?? velocity.y),
    ax: number(input.ax), ay: number(input.ay),
    mass: clamp(number(input.mass, 1), 0.001, 100000),
    solid: Boolean(input.solid), static: Boolean(input.static),
    gravity: input.gravity !== false,
    friction: clamp(number(input.friction, 0.82), 0, 1),
    restitution: clamp(number(input.restitution, 0), 0, 1),
    color: String(input.color || "#8b5cf6"),
    tags: Array.isArray(input.tags) ? input.tags.map(String) : [],
    health: input.health == null ? null : number(input.health),
    metadata: input.metadata && typeof input.metadata === "object" ? structuredClone(input.metadata) : {}
  };
}

export function intersectsAabb(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x &&
    a.y < b.y + b.height && a.y + a.height > b.y;
}

export class NYXGameRuntime {
  constructor({ gravity = 980, fixedStep = 1 / 60, maxFrame = 0.1, onEvent = () => {} } = {}) {
    this.gravity = number(gravity, 980);
    this.fixedStep = clamp(number(fixedStep, 1 / 60), 1 / 240, 1 / 15);
    this.maxFrame = clamp(number(maxFrame, 0.1), this.fixedStep, 0.25);
    this.onEvent = typeof onEvent === "function" ? onEvent : () => {};
    this.entities = new Map();
    this.scenes = new Map();
    this.activeScene = "main";
    this.camera = { x: 0, y: 0, zoom: 1 };
    this.input = new Set();
    this.elapsed = 0;
    this.accumulator = 0;
    this.running = false;
    this.paused = false;
    this.tick = 0;
    this.canvas = null;
    this.context = null;
    this.frameHandle = null;
    this.lastFrameTime = null;
    this._boundFrame = time => this._frame(time);
  }

  addEntity(entity) {
    const normalized = createGameEntity(entity);
    if (this.entities.has(normalized.id)) throw new Error("Duplicate entity id: " + normalized.id);
    this.entities.set(normalized.id, normalized);
    this.onEvent({ type: "entity:created", entityId: normalized.id });
    return normalized;
  }
  removeEntity(id) {
    const removed = this.entities.delete(String(id));
    if (removed) this.onEvent({ type: "entity:removed", entityId: String(id) });
    return removed;
  }
  getEntity(id) { return this.entities.get(String(id)) || null; }
  addScene(id, entityIds = []) {
    const key = cleanId(id);
    if (!key) throw new TypeError("Scene id is required.");
    this.scenes.set(key, [...new Set(entityIds.map(String))]);
    return key;
  }
  switchScene(id) {
    if (!this.scenes.has(id)) throw new Error("Unknown scene: " + id);
    this.activeScene = id;
    this.onEvent({ type: "scene:changed", sceneId: id });
  }
  setInput(action, pressed) {
    const key = cleanId(action);
    if (!key) return;
    if (pressed) this.input.add(key); else this.input.delete(key);
  }
  isPressed(action) { return this.input.has(action); }
  setCamera(patch = {}) {
    this.camera = {
      x: number(patch.x, this.camera.x), y: number(patch.y, this.camera.y),
      zoom: clamp(number(patch.zoom, this.camera.zoom), 0.1, 8)
    };
  }
  activeEntities() {
    const ids = this.scenes.get(this.activeScene);
    return [...this.entities.values()].filter(entity => !ids || ids.length === 0 || ids.includes(entity.id));
  }

  step(delta = this.fixedStep) {
    if (this.paused) return;
    const dt = clamp(number(delta, this.fixedStep), 0, this.maxFrame);
    const entities = this.activeEntities();
    for (const entity of entities) {
      if (entity.static) continue;
      const wasGrounded = entity.grounded === true;
      entity.vx += entity.ax * dt;
      entity.vy += (entity.ay + (entity.gravity ? this.gravity : 0)) * dt;
      entity.vx *= Math.pow(entity.friction, dt * 60);
      entity.x += entity.vx * dt;
      entity.y += entity.vy * dt;
      entity.grounded = false;
      if (entity.solid) {
        for (const other of entities) {
          if (other === entity || !other.solid || !intersectsAabb(entity, other)) continue;
          const overlapX = Math.min(entity.x + entity.width - other.x, other.x + other.width - entity.x);
          const overlapY = Math.min(entity.y + entity.height - other.y, other.y + other.height - entity.y);
          if (overlapX < overlapY) {
            const direction = entity.x + entity.width / 2 < other.x + other.width / 2 ? -1 : 1;
            entity.x += direction * overlapX;
            entity.vx = -entity.vx * entity.restitution;
          } else {
            const direction = entity.y + entity.height / 2 < other.y + other.height / 2 ? -1 : 1;
            entity.y += direction * overlapY;
            entity.vy = direction < 0 ? 0 : -entity.vy * entity.restitution;
            if (direction < 0) entity.grounded = true;
          }
        }
      }
      if (!wasGrounded && entity.grounded) this.onEvent({ type: "physics:landed", entityId: entity.id });
    }
    this.elapsed += dt;
    this.tick += 1;
    this.onEvent({ type: "runtime:tick", tick: this.tick, elapsed: this.elapsed });
  }

  advance(frameDelta) {
    if (this.paused) return 0;
    this.accumulator += clamp(number(frameDelta), 0, this.maxFrame);
    let steps = 0;
    while (this.accumulator >= this.fixedStep) {
      this.step(this.fixedStep);
      this.accumulator -= this.fixedStep;
      steps += 1;
    }
    return steps;
  }

  attachCanvas(canvas) {
    if (!canvas || typeof canvas.getContext !== "function") throw new TypeError("A canvas element is required.");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("2D canvas rendering is unavailable.");
    this.canvas = canvas;
    this.context = context;
    return this;
  }
  render() {
    if (!this.context || !this.canvas) return false;
    const ctx = this.context, canvas = this.canvas, camera = this.camera;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2 - camera.x * camera.zoom, canvas.height / 2 - camera.y * camera.zoom);
    ctx.scale(camera.zoom, camera.zoom);
    for (const entity of this.activeEntities()) {
      ctx.fillStyle = entity.color;
      ctx.fillRect(entity.x, entity.y, entity.width, entity.height);
    }
    ctx.restore();
    return true;
  }
  _frame(time) {
    if (!this.running) return;
    const delta = this.lastFrameTime == null ? 0 : (time - this.lastFrameTime) / 1000;
    this.lastFrameTime = time;
    this.advance(delta);
    this.render();
    this.frameHandle = requestAnimationFrame(this._boundFrame);
  }
  start() {
    if (this.running) return false;
    if (!this.canvas) throw new Error("Attach a canvas before starting the runtime.");
    if (typeof requestAnimationFrame !== "function") throw new Error("Animation frames are unavailable in this environment.");
    this.running = true;
    this.lastFrameTime = null;
    this.frameHandle = requestAnimationFrame(this._boundFrame);
    this.onEvent({ type: "runtime:started" });
    return true;
  }
  stop() {
    if (!this.running) return false;
    this.running = false;
    if (typeof cancelAnimationFrame === "function" && this.frameHandle != null) cancelAnimationFrame(this.frameHandle);
    this.frameHandle = null;
    this.lastFrameTime = null;
    this.onEvent({ type: "runtime:stopped" });
    return true;
  }
  pause() { this.paused = true; this.onEvent({ type: "runtime:paused" }); }
  resume() { this.paused = false; this.onEvent({ type: "runtime:resumed" }); }

  serialize() {
    return {
      schemaVersion: 1, activeScene: this.activeScene, elapsed: this.elapsed, tick: this.tick,
      camera: { ...this.camera },
      entities: [...this.entities.values()].map(entity => ({ ...entity, tags: [...entity.tags], metadata: structuredClone(entity.metadata) })),
      scenes: [...this.scenes.entries()].map(([id, ids]) => [id, [...ids]])
    };
  }
  load(snapshot) {
    if (!snapshot || snapshot.schemaVersion !== 1 || !Array.isArray(snapshot.entities)) throw new TypeError("Unsupported or invalid NYX game save.");
    const nextEntities = new Map();
    for (const item of snapshot.entities) {
      const entity = createGameEntity(item);
      if (nextEntities.has(entity.id)) throw new Error("Save contains duplicate entity id: " + entity.id);
      nextEntities.set(entity.id, entity);
      if (item.grounded) entity.grounded = true;
    }
    const nextScenes = new Map(Array.isArray(snapshot.scenes) ? snapshot.scenes : []);
    const activeScene = cleanId(snapshot.activeScene || "main");
    if (nextScenes.size && !nextScenes.has(activeScene)) throw new Error("Save references an unknown active scene.");
    this.entities = nextEntities;
    this.scenes = nextScenes;
    this.activeScene = activeScene;
    this.elapsed = Math.max(0, number(snapshot.elapsed));
    this.tick = Math.max(0, Math.floor(number(snapshot.tick)));
    this.setCamera(snapshot.camera);
    this.accumulator = 0;
    this.onEvent({ type: "save:loaded" });
    return this;
  }
  save(storage, key = "nyx-game-save") {
    if (!storage || typeof storage.setItem !== "function") throw new TypeError("A storage adapter with setItem is required.");
    storage.setItem(key, JSON.stringify(this.serialize()));
    this.onEvent({ type: "save:written", key });
    return true;
  }
  restore(storage, key = "nyx-game-save") {
    if (!storage || typeof storage.getItem !== "function") throw new TypeError("A storage adapter with getItem is required.");
    const raw = storage.getItem(key);
    if (!raw) return false;
    this.load(JSON.parse(raw));
    return true;
  }
}

export const NYX_GAME_RUNTIME_CAPABILITIES = Object.freeze([
  "fixed-timestep-simulation", "entity-component-data-foundation", "aabb-collision",
  "gravity-and-friction", "scene-management", "keyboard-action-state",
  "canvas-2d-rendering", "camera-transform", "pause-resume-lifecycle",
  "versioned-save-and-restore", "runtime-event-hooks"
]);
