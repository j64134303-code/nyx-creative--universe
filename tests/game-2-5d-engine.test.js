import test from "node:test";
import assert from "node:assert/strict";
import { createGame2_5DAssetManager, createGame2_5DAudioEngine, createGame2_5DScene } from "../src/studios/Game2_5DSystems.js";

function createCanvasContext(width = 960, height = 540) {
  const calls = [];
  const gradient = { addColorStop: (...args) => calls.push(["addColorStop", ...args]) };
  const context = {
    canvas: { width, height },
    save: () => calls.push(["save"]),
    restore: () => calls.push(["restore"]),
    setTransform: (...args) => calls.push(["setTransform", ...args]),
    translate: (...args) => calls.push(["translate", ...args]),
    rotate: (...args) => calls.push(["rotate", ...args]),
    fillRect: (...args) => calls.push(["fillRect", ...args]),
    strokeRect: (...args) => calls.push(["strokeRect", ...args]),
    drawImage: (...args) => calls.push(["drawImage", ...args]),
    beginPath: () => calls.push(["beginPath"]),
    ellipse: (...args) => calls.push(["ellipse", ...args]),
    arc: (...args) => calls.push(["arc", ...args]),
    moveTo: (...args) => calls.push(["moveTo", ...args]),
    lineTo: (...args) => calls.push(["lineTo", ...args]),
    closePath: () => calls.push(["closePath"]),
    fill: () => calls.push(["fill"]),
    stroke: () => calls.push(["stroke"]),
    fillText: (...args) => calls.push(["fillText", ...args]),
    createRadialGradient: (...args) => { calls.push(["createRadialGradient", ...args]); return gradient; },
    createLinearGradient: (...args) => { calls.push(["createLinearGradient", ...args]); return gradient; }
  };
  return { context, calls };
}

test("2.5D scene creates layered perspective and exposes stable scene metadata", () => {
  const scene = createGame2_5DScene({ objects: [{ id: "hero", x: 10, y: 20, width: 30, height: 50 }] });
  assert.equal(scene.version, 2);
  assert.equal(scene.objectCount, 1);
  assert.deepEqual(scene.snapshot().layers.map(layer => layer.id), ["background", "far", "world", "foreground"]);
  assert.equal(scene.getObject("hero").width, 30);
  assert.equal(scene.projectPoint({ x: 0, y: 0 }).screen.x, 480);
});

test("2.5D depth and parallax change projected scale and camera displacement", () => {
  const scene = createGame2_5DScene({
    camera: { x: 0, y: 0 },
    objects: [
      { id: "distant", x: 100, y: 0, layer: "background" },
      { id: "near", x: 100, y: 0, layer: "foreground" }
    ]
  });
  const frame = Object.fromEntries(scene.renderFrame().map(item => [item.id, item]));
  assert.ok((frame.near.screen.x - 480) > (frame.distant.screen.x - 480) * 2);
  assert.ok(frame.near.screen.scale > frame.distant.screen.scale);
  scene.moveCamera(50, 0, 1);
  const moved = Object.fromEntries(scene.renderFrame().map(item => [item.id, item]));
  assert.notEqual(moved.near.screen.x, frame.near.screen.x);
});

test("2.5D renderer sorts depth, respects hidden layers and projects all visible objects", () => {
  const scene = createGame2_5DScene({
    objects: [
      { id: "front", z: -100, layer: "world" },
      { id: "back", z: 200, layer: "world" },
      { id: "hidden", layer: "foreground" }
    ]
  });
  assert.deepEqual(scene.renderFrame().map(item => item.id), ["back", "front", "hidden"]);
  assert.equal(scene.setLayerVisibility("foreground", false).ok, true);
  assert.deepEqual(scene.renderFrame().map(item => item.id), ["back", "front"]);
  assert.equal(scene.setLayerVisibility("missing", false).reason, "unknown-layer");
});

test("2.5D camera follows targets smoothly and supports cinematic shake", () => {
  const scene = createGame2_5DScene({
    camera: { smoothing: 1 },
    objects: [{ id: "hero", x: 140, y: 220, width: 30, height: 40 }]
  });
  assert.equal(scene.followCamera("hero").ok, true);
  scene.update(1 / 60);
  const camera = scene.snapshot().camera;
  assert.equal(camera.x, 140);
  assert.equal(camera.y, 214);
  scene.shakeCamera(12, 0.8);
  scene.update(1 / 60);
  assert.ok(Math.abs(scene.snapshot().camera.shake.x) <= 12);
  assert.ok(Math.abs(scene.snapshot().camera.shake.y) <= 12);
  const restored = createGame2_5DScene();
  restored.load(scene.save());
  assert.deepEqual(restored.snapshot().camera.shake, scene.snapshot().camera.shake);
  assert.equal(scene.followCamera("missing").ok, false);
});

test("2.5D physics resolves a falling character onto a platform and permits jumping", () => {
  const scene = createGame2_5DScene({
    gravity: 1200,
    objects: [
      {
        id: "hero", x: 0, y: 0, width: 30, height: 40,
        collider: { width: 24, height: 40 },
        body: { type: "dynamic", friction: 0.9 },
        controller: { speed: 260, jumpVelocity: 560 }
      },
      {
        id: "platform", x: 0, y: 100, width: 500, height: 40,
        collider: { width: 500, height: 40 },
        body: { type: "static" }
      }
    ]
  });
  for (let index = 0; index < 90; index++) scene.update(1 / 60);
  let hero = scene.getObject("hero");
  assert.equal(hero.body.grounded, true);
  assert.ok(hero.y <= 61);
  const beforeJump = hero.y;
  scene.update(1 / 60, { jump: true });
  hero = scene.getObject("hero");
  assert.ok(hero.body.velocity.y < 0);
  assert.ok(hero.y < beforeJump);
});

test("2.5D input controller accelerates horizontally and respects air control", () => {
  const scene = createGame2_5DScene({
    gravity: 0,
    objects: [{
      id: "hero", x: 0, y: 0, width: 20, height: 30,
      body: { type: "dynamic" },
      controller: { speed: 300, airControl: 0.5 }
    }]
  });
  for (let index = 0; index < 10; index++) scene.update(1 / 60, { right: true });
  assert.ok(scene.getObject("hero").x > 0);
  assert.ok(scene.getObject("hero").body.velocity.x > 0);
});

test("2.5D collision sensors emit enter, stay and exit events without blocking movement", () => {
  const scene = createGame2_5DScene({
    gravity: 0,
    objects: [
      { id: "hero", x: 0, y: 0, collider: { width: 20, height: 20 }, body: { type: "dynamic" } },
      { id: "door-zone", x: 0, y: 0, collider: { width: 80, height: 80, sensor: true }, body: { type: "static" } }
    ]
  });
  scene.update(1 / 60);
  assert.ok(scene.drainEvents().some(event => event.type === "trigger_enter"));
  scene.update(1 / 60);
  assert.ok(scene.drainEvents().some(event => event.type === "trigger_stay"));
  scene.updateObject("hero", { x: 100 });
  scene.update(1 / 60);
  assert.ok(scene.drainEvents().some(event => event.type === "trigger_exit"));
});

test("2.5D animation clips advance frames and finish non-looping sequences", () => {
  const scene = createGame2_5DScene({
    gravity: 0,
    objects: [{
      id: "hero",
      animations: {
        walk: { loop: true, frames: [{ assetId: "walk-1", duration: 0.1 }, { assetId: "walk-2", duration: 0.1 }] },
        hit: { loop: false, frames: [{ assetId: "hit-1", duration: 0.05 }, { assetId: "hit-2", duration: 0.05 }] }
      }
    }]
  });
  assert.equal(scene.playAnimation("hero", "walk").ok, true);
  scene.update(0.12);
  assert.equal(scene.getObject("hero").animation.frameIndex, 1);
  assert.equal(scene.getObject("hero").payload.visual.assetId, "walk-2");
  assert.equal(scene.playAnimation("hero", "hit").ok, true);
  scene.update(0.12);
  assert.equal(scene.getObject("hero").animation.playing, false);
  assert.equal(scene.getObject("hero").animation.frameIndex, 1);
  assert.equal(scene.getObject("hero").payload.visual.assetId, "hit-2");
  assert.ok(scene.drainEvents().some(event => event.type === "animation_finished"));
});

test("2.5D canvas renderer draws sprites, geometry, shadows, light and atmosphere", () => {
  const scene = createGame2_5DScene({
    ambientLight: 0.7,
    fog: { color: "#778899", opacity: 0.1 },
    objects: [
      { id: "sprite", x: -80, width: 48, height: 64, payload: { visual: { assetId: "hero-sheet", frame: { x: 0, y: 0, width: 32, height: 48 } } }, light: { radius: 100, color: "rgba(255,220,150,.4)" } },
      { id: "wall", x: 80, width: 90, height: 120, payload: { visual: { kind: "polygon", color: "#345", points: [{ x: -40, y: -50 }, { x: 40, y: -50 }, { x: 0, y: 50 }] } } }
    ]
  });
  const { context, calls } = createCanvasContext();
  const result = scene.renderToCanvas(context, { resolveAsset: id => id === "hero-sheet" ? { image: true } : null });
  assert.equal(result.ok, true);
  assert.equal(result.dimension, "2.5d");
  assert.equal(result.objectCount, 2);
  assert.ok(calls.some(call => call[0] === "drawImage"));
  assert.ok(calls.some(call => call[0] === "closePath"));
  assert.ok(calls.some(call => call[0] === "createRadialGradient"));
  assert.ok(calls.some(call => call[0] === "createLinearGradient"), "Atmospheric fog must fade smoothly instead of appearing as a flat overlay.");
  assert.ok(calls.filter(call => call[0] === "fillRect").length >= 3);
});

test("2.5D particle system is deterministic, renders effects and expires particles", () => {
  const first = createGame2_5DScene({ seed: 77, gravity: 0 });
  const second = createGame2_5DScene({ seed: 77, gravity: 0 });
  first.spawnParticles({ x: 4, y: 8, count: 5, life: 0.1, speed: 50 });
  second.spawnParticles({ x: 4, y: 8, count: 5, life: 0.1, speed: 50 });
  assert.deepEqual(first.snapshot().particles, second.snapshot().particles);
  const { context, calls } = createCanvasContext();
  assert.equal(first.renderToCanvas(context).particleCount, 5);
  assert.ok(calls.some(call => call[0] === "arc"));
  first.update(0.2);
  assert.equal(first.renderFrame().length, 0);
  assert.equal(first.snapshot().particles.length, 0);
});

test("2.5D keyboard adapter maps keys and detaches cleanly", () => {
  const handlers = new Map();
  const target = {
    addEventListener: (name, handler) => handlers.set(name, handler),
    removeEventListener: name => handlers.delete(name)
  };
  const scene = createGame2_5DScene();
  const adapter = scene.attachInput(target);
  assert.equal(adapter.ok, true);
  let prevented = false;
  handlers.get("keydown")({ code: "ArrowRight", preventDefault: () => { prevented = true; } });
  assert.equal(scene.snapshot().objects.length, 0);
  assert.equal(scene.setInputState({}).right, true);
  assert.equal(prevented, true);
  handlers.get("keyup")({ code: "ArrowRight" });
  assert.equal(scene.setInputState({}).right, false);
  adapter.detach();
  assert.equal(handlers.size, 0);
});

test("2.5D save/load restores world, animation, particles, time and deterministic random state", () => {
  const scene = createGame2_5DScene({
    gravity: 0,
    objects: [{ id: "hero", x: 15, y: 25, animations: { idle: { frames: [{ assetId: "idle", duration: 1 }] } } }]
  });
  scene.playAnimation("hero", "idle");
  scene.spawnParticles({ count: 3, life: 2 });
  scene.update(0.1);
  const saved = scene.save();
  const restored = createGame2_5DScene();
  const result = restored.load(saved);
  assert.equal(result.ok, true);
  assert.equal(restored.time, scene.time);
  assert.equal(restored.getObject("hero").x, 15);
  assert.equal(restored.snapshot().particles.length, 3);
  const nextA = scene.spawnParticles({ count: 1 }).count;
  const nextB = restored.spawnParticles({ count: 1 }).count;
  assert.equal(nextA, nextB);
  assert.equal(restored.load({ schemaVersion: 99, scene: {} }).ok, false);
});

test("2.5D legacy version-one saves remain loadable", () => {
  const scene = createGame2_5DScene();
  const result = scene.load({
    schemaVersion: 1,
    scene: {
      version: 1,
      width: 800,
      height: 450,
      camera: { x: 10, y: 20, zoom: 1.2 },
      layers: [{ id: "world", depth: 0, parallax: 1, visible: true }],
      objects: [{ id: "old-hero", x: 30, y: 40, width: 32, height: 48, layer: "world" }]
    }
  });
  assert.equal(result.ok, true);
  assert.equal(scene.getObject("old-hero").x, 30);
  assert.equal(scene.snapshot().width, 800);
});

test("2.5D interaction, event listeners and audio adapters are connected", () => {
  const played = [];
  const scene = createGame2_5DScene({
    audio: { play: event => played.push(event.name) },
    gravity: 0,
    objects: [
      { id: "hero", x: 0, y: 0 },
      { id: "switch", x: 20, y: 0, interactable: true }
    ]
  });
  const interactions = [];
  scene.on("interaction", event => interactions.push(event.targetId));
  const result = scene.interact("hero", 40);
  assert.equal(result.ok, true);
  assert.equal(result.target.id, "switch");
  assert.deepEqual(interactions, ["switch"]);
  const sound = scene.playSound("door-open", { volume: 0.7, objectId: "switch" });
  assert.deepEqual(played, ["door-open"]);
  assert.deepEqual(sound.event.position, { x: 20, y: 0, z: 0 });
  assert.equal(scene.drainAudioEvents()[0].name, "door-open");
});

test("2.5D object lifecycle, collision filters and disposal fail safely", () => {
  const scene = createGame2_5DScene();
  assert.equal(scene.addObject({ id: "new" }).ok, true);
  assert.equal(scene.addObject({ id: "new" }).reason, "duplicate-object-id");
  assert.equal(scene.updateObject("new", { x: 42, visible: false }).object.x, 42);
  assert.equal(scene.removeObject("new").ok, true);
  assert.equal(scene.removeObject("new").ok, false);
  assert.equal(scene.updateObject("missing", { x: 1 }).ok, false);
  assert.equal(scene.dispose().ok, true);
  assert.equal(scene.update(1 / 60).reason, "scene-disposed");
});


test("2.5D spatial-hash broadphase avoids all-pairs checks for distant world objects", () => {
  const objects = Array.from({ length: 240 }, (_, index) => ({
    id: "prop-" + index,
    x: index * 420,
    y: (index % 3) * 420,
    collider: true,
    body: { type: "static" }
  }));
  const scene = createGame2_5DScene({ gravity: 0, objects });
  scene.update(1 / 60);
  assert.equal(scene.collisionPairCount, 0);
  scene.addObject({ id: "overlap-prop", x: 0, y: 0, collider: true, body: { type: "static" } });
  scene.update(1 / 60);
  assert.equal(scene.collisionPairCount, 1);
});

test("2.5D collision depth separates objects on visually distant planes", () => {
  const scene = createGame2_5DScene({
    gravity: 0,
    objects: [
      { id: "foreground-actor", x: 0, y: 0, layer: "foreground", collider: true, body: { type: "dynamic" } },
      { id: "distant-wall", x: 0, y: 0, layer: "background", collider: true, body: { type: "static" } }
    ]
  });
  scene.update(1 / 60);
  assert.equal(scene.collisionPairCount, 1);
  assert.equal(scene.drainEvents().some(event => event.type === "collision_enter"), false);
});


test("2.5D character controllers move through depth and the camera tracks the third axis", () => {
  const scene = createGame2_5DScene({
    gravity: 0,
    camera: { smoothing: 1 },
    objects: [{
      id: "hero",
      x: 0, y: 0, z: 0,
      body: { type: "dynamic" },
      controller: { speed: 180, depthSpeed: 220 }
    }]
  });
  scene.followCamera("hero");
  for (let index = 0; index < 12; index++) scene.update(1 / 60, { down: true });
  const hero = scene.getObject("hero");
  assert.ok(hero.z > 0);
  assert.ok(hero.body.velocity.z > 0);
  assert.ok(scene.snapshot().camera.z > 0);
  const before = scene.projectPoint({ x: 0, y: 0, z: 0 }).screen.scale;
  const after = scene.projectPoint({ x: 0, y: 0, z: 300 }).screen.scale;
  assert.ok(after < before);
});


test("2.5D engine supports isometric and orthographic projection modes", () => {
  const iso = createGame2_5DScene({
    projectionMode: "isometric",
    objects: [
      { id: "east", x: 100, y: 0, z: 0 },
      { id: "south", x: 0, y: 0, z: 100 }
    ]
  });
  const points = Object.fromEntries(iso.renderFrame().map(item => [item.id, item.screen]));
  assert.ok(points.east.x > 480);
  assert.ok(points.south.x < 480);
  assert.ok(points.east.y > 270);
  assert.equal(points.east.scale, points.south.scale);
  const ortho = createGame2_5DScene({
    projectionMode: "orthographic",
    objects: [
      { id: "near", z: -100 },
      { id: "far", z: 900 }
    ]
  });
  const scale = Object.fromEntries(ortho.renderFrame().map(item => [item.id, item.screen.scale]));
  assert.equal(scale.near, scale.far);
});

test("2.5D camera dead zone holds framing until the target exits its bounds", () => {
  const scene = createGame2_5DScene({
    camera: { smoothing: 1, deadZone: { width: 100, height: 80 } },
    objects: [{ id: "hero", x: 20, y: 0, width: 20, height: 40 }]
  });
  scene.followCamera("hero");
  scene.update(1 / 60);
  assert.equal(scene.snapshot().camera.x, 0);
  scene.updateObject("hero", { x: 120 });
  scene.update(1 / 60);
  assert.equal(scene.snapshot().camera.x, 70);
});


test("2.5D Web Audio engine loads registered buffers, pans, attenuates, mutes and stops voices", async () => {
  const gains = [];
  const sources = [];
  const panners = [];
  const context = {
    destination: {},
    createGain() {
      const node = { gain: { value: 1 }, connect() {}, disconnect() {} };
      gains.push(node);
      return node;
    },
    createBufferSource() {
      const source = {
        playbackRate: { value: 1 },
        connect() {},
        start() { this.started = true; },
        stop() { this.stopped = true; this.onended?.(); }
      };
      sources.push(source);
      return source;
    },
    createStereoPanner() {
      const node = { pan: { value: 0 }, connect() {} };
      panners.push(node);
      return node;
    },
    async resume() { this.resumed = true; },
    async close() { this.closed = true; }
  };
  const audio = createGame2_5DAudioEngine({ context, masterVolume: 0.8, stereoRange: 500 });
  assert.equal(audio.available, true);
  assert.equal(audio.registerSound("footstep", { sample: true }, { volume: 0.5 }).ok, true);
  const played = audio.play({
    name: "footstep",
    options: { volume: 0.5, playbackRate: 1.25 },
    position: { x: 250, z: 0 }
  });
  assert.equal(played.ok, true);
  assert.equal(played.pan, 0.5);
  assert.ok(Math.abs(played.attenuation - 2 / 3) < 0.001);
  assert.equal(sources[0].started, true);
  assert.equal(sources[0].playbackRate.value, 1.25);
  assert.equal(panners[0].pan.value, 0.5);
  assert.equal(audio.activeVoiceCount, 1);
  audio.setMuted(true);
  assert.equal(gains[0].gain.value, 0);
  audio.setMuted(false);
  assert.equal(gains[0].gain.value, 0.8);
  assert.equal((await audio.resume()).ok, true);
  assert.equal(context.resumed, true);
  assert.equal(audio.stop("footstep").stopped, 1);
  assert.equal(audio.activeVoiceCount, 0);
  const scene = createGame2_5DScene({
    camera: { x: 100, z: 20 },
    audio,
    gravity: 0,
    objects: [{ id: "hero", x: 300, y: 0, z: 120 }]
  });
  scene.update(1 / 60);
  const positional = scene.playSound("footstep", { objectId: "hero" });
  assert.equal(positional.playback.ok, true);
  assert.equal(positional.playback.pan, 0.4);
  assert.deepEqual(positional.event.position, { x: 300, y: 0, z: 120 });
  audio.dispose();
  assert.equal(audio.soundCount, 0);
});


test("2.5D asset manager deduplicates image loads and exposes renderer-ready sources", async () => {
  let factoryCalls = 0;
  const progress = [];
  const manager = createGame2_5DAssetManager({
    onProgress: event => progress.push(event),
    createImage: () => {
      factoryCalls++;
      const image = { naturalWidth: 128, naturalHeight: 64 };
      Object.defineProperty(image, "src", {
        set(value) {
          this.source = value;
          queueMicrotask(() => this.onload?.());
        }
      });
      return image;
    }
  });
  const [first, second] = await Promise.all([
    manager.loadImage("hero", "/assets/hero.png"),
    manager.loadImage("hero", "/assets/hero.png")
  ]);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(factoryCalls, 1);
  assert.equal(manager.size, 1);
  assert.equal(manager.resolve("hero").source, "/assets/hero.png");
  assert.deepEqual(manager.getMetadata("hero"), {
    kind: "image",
    source: "/assets/hero.png",
    width: 128,
    height: 64
  });
  assert.equal(progress.at(-1).status, "loaded");
  assert.equal(manager.remove("hero").ok, true);
  assert.equal(manager.size, 0);
  assert.equal(manager.register("inline", { image: true }, { kind: "image" }).ok, true);
  assert.equal(manager.clear().removed, 1);
});


test("2.5D engine bounds particle memory and reports simulation time dropped by the fixed-step safety cap", () => {
  const scene = createGame2_5DScene({ gravity: 0 });
  for (let index = 0; index < 10; index++) {
    assert.equal(scene.spawnParticles({ count: 500, life: 20 }).count, 500);
  }
  assert.equal(scene.spawnParticles({ count: 500, life: 20 }).count, 0);
  assert.equal(scene.snapshot().particles.length, 5000);
  const update = scene.update(0.25);
  assert.equal(update.steps, 8);
  assert.ok(update.droppedTimeSeconds > 0.1);
});


test("2.5D collision solver separates bodies along the depth axis with mass weighting", () => {
  const scene = createGame2_5DScene({
    gravity: 0,
    objects: [
      { id: "heavy", x: 0, y: 0, z: 0, collider: { width: 40, height: 40, depth: 30 }, body: { type: "dynamic", mass: 4, velocity: { z: 100 } } },
      { id: "light", x: 0, y: 0, z: 20, collider: { width: 40, height: 40, depth: 30 }, body: { type: "dynamic", mass: 1 } }
    ]
  });
  scene.update(1 / 60);
  const heavy = scene.getObject("heavy");
  const light = scene.getObject("light");
  assert.ok(heavy.z < 0, "The heavier body should move less but still separate.");
  assert.ok(light.z > 20, "The lighter body should absorb more of the correction.");
  assert.ok(heavy.body.velocity.z <= 0);
  assert.ok(light.body.velocity.z >= 0);
  const heavyBounds = { near: heavy.z - 15, far: heavy.z + 15 };
  const lightBounds = { near: light.z - 15, far: light.z + 15 };
  assert.ok(heavyBounds.far <= lightBounds.near + 0.001, "Depth colliders must no longer overlap.");
});

test("2.5D world bounds constrain depth and emit layer tint and blend metadata", () => {
  const scene = createGame2_5DScene({
    gravity: 0,
    worldBounds: { left: -100, right: 100, top: -100, bottom: 100, near: -50, far: 50 },
    layers: [{ id: "world", depth: 0, parallax: 1, tint: "rgba(20,30,40,.2)", blendMode: "multiply" }],
    objects: [{ id: "hero", z: 90, body: { type: "dynamic", velocity: { z: 120 } } }]
  });
  scene.update(1 / 60);
  const hero = scene.getObject("hero");
  assert.ok(hero.z <= 50 - 32 + 0.001);
  const rendered = scene.renderFrame()[0];
  assert.equal(rendered.tint, "rgba(20,30,40,.2)");
  assert.equal(rendered.blendMode, "multiply");
});

test("2.5D sprite-sheet clips calculate frame rectangles and finish once", () => {
  const scene = createGame2_5DScene({
    gravity: 0,
    objects: [{
      id: "hero",
      animations: {
        attack: { assetId: "hero-sheet", frameCount: 4, frameRate: 10, columns: 2, frameWidth: 32, frameHeight: 48, margin: 2, spacing: 1, loop: false }
      }
    }]
  });
  scene.playAnimation("hero", "attack");
  scene.update(0.21);
  let hero = scene.getObject("hero");
  assert.deepEqual(hero.payload.animationFrame.rect, { x: 35, y: 2, width: 32, height: 48 });
  assert.equal(hero.payload.visual.assetId, "hero-sheet");
  scene.update(0.23);
  scene.update(0.23);
  scene.update(0.23);
  hero = scene.getObject("hero");
  assert.equal(hero.animation.playing, false);
  assert.equal(hero.animation.frameIndex, 3);
  assert.equal(scene.drainEvents().filter(event => event.type === "animation_finished").length, 1);
});


test("2.5D collision solver treats kinematic bodies as immovable and preserves separating velocity", () => {
  const scene = createGame2_5DScene({
    gravity: 0,
    objects: [
      { id: "kinematic", x: 0, y: 0, body: { type: "kinematic", velocity: { x: 0, y: 0, z: 0 } }, collider: { width: 40, height: 40, depth: 40 } },
      { id: "dynamic", x: 0, y: 0, body: { type: "dynamic", velocity: { x: 0, y: 0, z: 0 } }, collider: { width: 40, height: 40, depth: 40 } }
    ]
  });
  scene.update(1 / 60);
  assert.equal(scene.getObject("kinematic").x, 0);
  assert.equal(scene.getObject("kinematic").z, 0);
  assert.ok(Math.abs(scene.getObject("dynamic").z) > 0 || Math.abs(scene.getObject("dynamic").x) > 0 || Math.abs(scene.getObject("dynamic").y) > 0);
  const outward = createGame2_5DScene({
    gravity: 0,
    objects: [
      { id: "left", x: -10, y: 0, body: { type: "dynamic", velocity: { x: -80 } }, collider: { width: 40, height: 40 } },
      { id: "right", x: 10, y: 0, body: { type: "static" }, collider: { width: 40, height: 40 } }
    ]
  });
  outward.update(1 / 60);
  assert.ok(outward.getObject("left").body.velocity.x < 0, "Velocity moving away from a contact must be preserved.");
});

test("2.5D update reports time lost to both substep and frame-delta safety caps", () => {
  const scene = createGame2_5DScene({ gravity: 0 });
  const update = scene.update(1);
  assert.ok(update.droppedTimeSeconds > 0.8);
  assert.equal(update.steps, 8);
});


test("2.5D audio engine decodes fetched audio assets and reports failed asset loads", async () => {
  const decoded = { duration: 0.4 };
  const context = {
    destination: {},
    createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; },
    async decodeAudioData(bytes) {
      assert.equal(bytes.byteLength, 4);
      return decoded;
    },
    createBufferSource() { return { connect() {}, start() {}, stop() {}, disconnect() {} }; }
  };
  const audio = createGame2_5DAudioEngine({ context });
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async source => source === "/sound.ogg"
      ? { ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer }
      : { ok: false, status: 404 };
    assert.equal((await audio.loadSound("step", "/sound.ogg", { volume: 0.6 })).ok, true);
    assert.equal(audio.soundCount, 1);
    assert.equal((await audio.loadSound("missing", "/missing.ogg")).reason, "audio-asset-fetch-failed");
  } finally {
    globalThis.fetch = originalFetch;
    audio.dispose();
  }
});


test("2.5D asset manager cancels stale loads, resolves pending promises and permits clean retries", async () => {
  const images = [];
  const manager = createGame2_5DAssetManager({
    createImage: () => {
      const image = { naturalWidth: 16, naturalHeight: 16, source: "" };
      Object.defineProperty(image, "src", { set(value) { this.source = value; } });
      images.push(image);
      return image;
    }
  });
  const stale = manager.loadImage("door", "/old-door.png");
  assert.equal(manager.pendingCount, 1);
  assert.equal(manager.remove("door").cancelled, true);
  assert.equal((await stale).reason, "asset-load-cancelled");
  assert.equal(manager.pendingCount, 0);
  const retry = manager.loadImage("door", "/new-door.png");
  images[1].onload();
  assert.equal((await retry).ok, true);
  assert.equal(manager.resolve("door"), images[1]);
  const pending = manager.loadImage("window", "/window.png");
  assert.equal(manager.clear().cancelled, 1);
  assert.equal((await pending).reason, "asset-load-cancelled");
  assert.equal(manager.size, 0);
  assert.equal(manager.pendingCount, 0);
});


test("2.5D scene disposal detaches all keyboard adapters and prevents new input bindings", () => {
  const handlers = new Map();
  const target = {
    addEventListener: (name, handler) => handlers.set(name, handler),
    removeEventListener: name => handlers.delete(name)
  };
  const scene = createGame2_5DScene();
  assert.equal(scene.attachInput(target).ok, true);
  assert.equal(handlers.size, 3);
  assert.equal(scene.dispose().ok, true);
  assert.equal(handlers.size, 0);
  assert.equal(scene.attachInput(target).reason, "scene-disposed");
  assert.equal(scene.addObject({ id: "after-dispose" }).reason, "scene-disposed");
  assert.equal(scene.updateObject("hero", { x: 1 }).reason, "scene-disposed");
  assert.equal(scene.removeObject("hero").reason, "scene-disposed");
  assert.equal(scene.setCamera({ x: 1 }).reason, "scene-disposed");
  assert.equal(scene.spawnParticles({ count: 1 }).reason, "scene-disposed");
  assert.equal(scene.playSound("late").reason, "scene-disposed");
  assert.equal(scene.interact("hero").reason, "scene-disposed");
  assert.equal(scene.load({ schemaVersion: 1, scene: { width: 10, height: 10, layers: [], objects: [] } }).reason, "scene-disposed");
});

test("2.5D scene enforces object and particle memory ceilings", () => {
  const scene = createGame2_5DScene();
  for (let index = 0; index < 5000; index++) {
    assert.equal(scene.addObject({ id: "bounded-" + index }).ok, true);
  }
  assert.equal(scene.addObject({ id: "overflow" }).reason, "scene-object-limit-reached");
  assert.equal(scene.objectCount, 5000);
  for (let index = 0; index < 10; index++) assert.equal(scene.spawnParticles({ count: 500, life: 20 }).count, 500);
  assert.equal(scene.spawnParticles({ count: 1, life: 20 }).count, 0);
  assert.equal(scene.snapshot().particles.length, 5000);
});


test("2.5D renderer falls back safely when an image is incomplete or its resolver throws", () => {
  for (const resolveAsset of [
    () => ({ complete: false, naturalWidth: 0 }),
    () => { throw new Error("asset registry unavailable"); }
  ]) {
    const scene = createGame2_5DScene({
      gravity: 0,
      objects: [{ id: "fallback", width: 50, height: 60, payload: { visual: { assetId: "not-ready", kind: "rect", color: "#ff00aa" } } }]
    });
    const { context, calls } = createCanvasContext();
    const result = scene.renderToCanvas(context, { resolveAsset });
    assert.equal(result.ok, true);
    assert.ok(calls.filter(call => call[0] === "fillRect").length >= 2, "A safe procedural fallback must render when sprite assets are unavailable.");
  }
});


test("2.5D engine sanitizes restored particle state before rendering and simulation", () => {
  const scene = createGame2_5DScene({
    gravity: 0,
    particles: [{ id: "bad", x: "invalid", y: 4, z: 2, size: 900, life: 1, remaining: 2, opacity: 4, color: "x".repeat(500) }]
  });
  const particle = scene.snapshot().particles[0];
  assert.equal(particle.x, 0);
  assert.equal(particle.size, 100);
  assert.equal(particle.remaining, 1);
  assert.equal(particle.opacity, 1);
  assert.equal(particle.color.length, 80);
  assert.equal(scene.update(1 / 60).ok, true);
  assert.equal(scene.renderToCanvas(createCanvasContext().context).ok, true);
});


test("2.5D engine exposes a defensive input snapshot without leaking mutable state", () => {
  const scene = createGame2_5DScene();
  scene.setInputState({ right: true, jump: false });
  const input = scene.getInputState();
  assert.equal(input.right, true);
  input.right = false;
  assert.equal(scene.getInputState().right, true);
});
