import test from "node:test";
import assert from "node:assert/strict";
import { createGame2_5DScene } from "../src/studios/Game2_5DSystems.js";

test("2.5D scene projects depth with parallax and renders far layers before near layers", () => {
  const scene = createGame2_5DScene({
    width: 1000,
    height: 600,
    camera: { x: 0, y: 0, focalLength: 520 },
    layers: [
      { id: "background", depth: 300, parallax: 0.2 },
      { id: "world", depth: 0, parallax: 1 }
    ],
    objects: [
      { id: "near-player", x: 100, y: 50, z: 0, layer: "world", width: 24, height: 48 },
      { id: "far-mountain", x: 100, y: 50, z: 0, layer: "background", width: 300, height: 160 }
    ]
  });
  const frame = scene.renderFrame();
  assert.deepEqual(frame.map(item => item.id), ["far-mountain", "near-player"]);
  assert.ok(frame[0].screen.scale < frame[1].screen.scale);
  assert.ok(frame[0].screen.x < frame[1].screen.x);
  assert.equal(frame[1].width, 24);
});

test("2.5D camera and layer controls update composition without mutating world coordinates", () => {
  const scene = createGame2_5DScene({
    layers: [{ id: "world", depth: 0, parallax: 1 }, { id: "foreground", depth: -100, parallax: 1.2 }],
    objects: [{ id: "hero", x: 10, y: 20, z: 4, layer: "world" }]
  });
  const before = scene.renderFrame()[0];
  scene.moveCamera(10, 20, 1.5);
  const after = scene.renderFrame()[0];
  assert.notEqual(after.screen.x, before.screen.x);
  assert.deepEqual(after.world, before.world);
  assert.equal(scene.setLayerVisibility("foreground", false).ok, true);
  assert.equal(scene.setLayerVisibility("missing", false).ok, false);
});

test("2.5D scene state saves, restores and rejects malformed layer data", () => {
  const scene = createGame2_5DScene({ objects: [{ id: "hero", x: 2, y: 3, z: 4 }] });
  scene.moveCamera(20, 30, 1.4);
  const saved = scene.save();
  const restored = createGame2_5DScene();
  assert.equal(restored.load(saved).ok, true);
  assert.deepEqual(restored.snapshot(), scene.snapshot());
  const invalid = structuredClone(saved);
  invalid.scene.layers = null;
  assert.equal(restored.load(invalid).ok, false);
  assert.deepEqual(restored.snapshot(), scene.snapshot());
});
