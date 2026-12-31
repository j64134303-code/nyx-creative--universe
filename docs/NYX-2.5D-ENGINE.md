# NYX Standalone 2.5D Engine

## Status and boundary

This module is a standalone 2.5D runtime. It is deliberately separate from NYX Game Production until the engine's own acceptance checks pass. The runtime does not claim that the NYX production workspace is connected to it.

Source: `src/studios/Game2_5DSystems.js`

Exports:

- `createGame2_5DScene(options)` — scene, simulation, camera, rendering, animation, input, collisions, events and persistence.
- `createGame2_5DAssetManager(options)` — deduplicated image loading and asset lookup.
- `createGame2_5DAudioEngine(options)` — Web Audio buffer playback, spatial panning, attenuation, master volume and voice lifecycle.

## Coordinate system and projection

World coordinates use:

- `x`: horizontal movement.
- `y`: vertical position (positive is downward).
- `z`: depth movement toward/away from the camera.

The camera has independent `x`, `y`, `z`, zoom, focal length, rotation, follow smoothing, look-ahead, dead zone and shake.

Supported projection modes:

- `perspective`: depth changes projected scale.
- `orthographic`: depth does not change projected scale.
- `isometric`: ground-plane x/z axes project diagonally, with y as vertical height.

Layers support depth, parallax, draw visibility, opacity, blend mode and tint. Objects are depth-sorted before drawing.

## Minimal runtime

```js
import { createGame2_5DAssetManager, createGame2_5DScene } from "./Game2_5DSystems.js";

const assets = createGame2_5DAssetManager();

const scene = createGame2_5DScene({
  width: 960,
  height: 540,
  projectionMode: "perspective",
  gravity: 1450,
  camera: { focalLength: 760, smoothing: 0.12 },
  layers: [
    { id: "background", depth: 900, parallax: 0.12 },
    { id: "world", depth: 0, parallax: 1 },
    { id: "foreground", depth: -140, parallax: 1.08 }
  ],
  objects: [
    {
      id: "player",
      x: 0,
      y: 0,
      z: 0,
      width: 36,
      height: 64,
      layer: "world",
      collider: { width: 30, height: 60 },
      body: { type: "dynamic", friction: 0.88 },
      controller: { speed: 280, depthSpeed: 220, jumpVelocity: 620 },
      payload: { visual: { kind: "character", color: "#d9b28a" } }
    }
  ]
});

scene.followCamera("player");
const keyboard = scene.attachInput(window);
const context = document.querySelector("canvas").getContext("2d");

let lastFrame = 0;
function nextFrame(timestamp) {
  const deltaSeconds = lastFrame ? Math.min((timestamp - lastFrame) / 1000, 0.05) : 1 / 60;
  lastFrame = timestamp;
  scene.update(deltaSeconds);
  scene.renderToCanvas(context, {
    resolveAsset: assets.resolve,
    background: "#080a12"
  });
  requestAnimationFrame(nextFrame);
}
requestAnimationFrame(nextFrame);
```

Use a bounded delta from the animation-frame timestamp. The simulation uses a fixed timestep and bounded substeps; `update()` reports `droppedTimeSeconds` for both oversized frame deltas and capped catch-up work to avoid a spiral of death. Disposing a scene detaches its keyboard adapters and rejects subsequent state mutations.

## Physics and collision

Bodies support `static`, `dynamic` and `kinematic` types; velocity and acceleration on all three axes; gravity scale; mass; friction; restitution; maximum speed; and grounded state.

Colliders support width, height and depth extents, x/y/z offsets, depth tolerance, category/mask filtering and sensor mode. Solid contacts resolve along the least-penetration axis in x, y or z; dynamic bodies separate according to inverse mass. A spatial-hash broadphase reduces unnecessary all-pairs checks. Sensor contacts emit trigger enter/stay/exit events; solid contacts emit collision enter/stay/exit events. Scenes cap the runtime at 5,000 objects, 64 layers and 5,000 live particles; restored particle data is normalized before use. Optional world bounds can constrain the depth interval with `near` and `far`.

World bounds constrain moving bodies. The built-in character controller supports left/right movement, up/down depth movement and jump. Custom controls can call `setInputState()`.

## Animation and rendering

Objects can define named animation clips. Clips may contain frames with per-frame durations, asset IDs and source rectangles, or a frame count and frame rate. Use `playAnimation(objectId, clipName)` to start a clip.

The Canvas 2D renderer supports:

- Asset-backed sprites and sprite-sheet source rectangles.
- Rectangles, ellipses, characters, lines and polygons.
- Depth sorting, parallax, camera rotation, perspective scale, layer blend modes and tint.
- Object shadows, ambient darkness, radial lights, layer tint/blending and depth fog.
- Deterministic particles with bounded particle storage.

Pass `resolveAsset(id, object)` to `renderToCanvas` to resolve sprite asset IDs.

## Asset loading

```js
const assets = createGame2_5DAssetManager();
await assets.loadImage("hero-idle", "/assets/hero-idle.png");
scene.renderToCanvas(context, { resolveAsset: assets.resolve });
```

Concurrent requests for the same asset ID share one load. Failed or cancelled loads resolve with structured errors, and removed/replaced requests cannot later overwrite a newer asset. The manager exposes `register`, `loadImage`, `resolve`, `getMetadata`, `remove`, `snapshot` and `clear`.

## Audio

```js
const audio = createGame2_5DAudioEngine({ masterVolume: 0.8 });
await audio.loadSound("footstep", "/assets/footstep.ogg");
const scene = createGame2_5DScene({ audio });
scene.playSound("footstep", { objectId: "player", volume: 0.7 });
```

The audio engine uses Web Audio when available. It supports fetched/decoded sound assets, registered buffers, optional stereo panning, distance attenuation, looping, playback rate, master volume, mute, resume and voice stopping. Ended voices release their audio graph nodes. The scene tracks the audio listener with the camera. Sound files must be supplied by the project; no commercial sound library is bundled.

## Input, interaction and events

- Keyboard: `attachInput(target, bindings)` maps arrows/WASD, Space, E and F by default.
- Touch/gamepad/custom UI: `setInputState({ left, right, up, down, jump, interact, attack })`.
- Interactions: `interact(actorId, radius)` finds the nearest visible interactable.
- Events: `on(eventName, listener)` returns an unsubscribe function; `drainEvents()` and `drainAudioEvents()` retrieve queued events.
- Particles: `spawnParticles(options)`.

## Persistence

`save()` returns schema version 2 with scene, objects, animation state, camera state, simulation time, particles and deterministic random state. `load()` validates the payload and also accepts the earlier version-1 scene format. Invalid saves fail with a structured result instead of partially applying a scene.

## Verification

- Unit suite: `tests/game-2-5d-engine.test.js`
- Real Chromium desktop/touch test: `tests/game-2-5d-engine-browser.test.js`
- Browser scene fixture: `tests/fixtures/game-2-5d-engine.html`
- Dedicated workflow: `.github/workflows/nyx-game-studio-quality.yml`

The Chromium test checks actual canvas pixels, scene draw calls, desktop movement, grounded jumping, audio-adapter events, world interaction, phone-width layout, touch movement and depth movement.

## Explicit limitations

This is a Canvas 2D 2.5D renderer and simulation, not a full 3D mesh renderer or GPU scene graph. The feature branch now includes a strict Game Production runtime adapter: it embeds the engine into a standalone HTML game, consumes a versioned 2.5D scene blueprint and asset manifest, provides touch/keyboard controls, objective tracking, and project-scoped save/resume. A request without a valid scene blueprint is blocked rather than downgraded to generic 2D. The planner must still generate and supply that blueprint; a saved vertical slice remains a prototype, not a finished game. This runtime currently targets original single-player browser games; multiplayer and adaptation workflows require separate verified adapters. It does not yet provide a skeletal/bone animation editor, a built-in commercial art/audio library, or automatic asset generation. It renders project-provided image assets and timed sprite frames.
