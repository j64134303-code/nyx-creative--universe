import test from "node:test";
import assert from "node:assert/strict";
import { createGame2_5DScene, updateGame2_5DPlayerAnimation } from "../src/studios/Game2_5DSystems.js";

const makeScene = () => createGame2_5DScene({
  gravity: 0,
  objects: [{
    id: "hero", x: 0, y: 0, z: 0, width: 36, height: 58,
    body: { type: "dynamic", grounded: true },
    controller: { enabled: true },
    animations: {
      idle: { frameCount: 2, frameRate: 2 },
      walk: { frameCount: 6, frameRate: 12 },
      jump: { frameCount: 4, frameRate: 8 },
      attack: { frameCount: 3, frameRate: 10, loop: false }
    }
  }]
});

test("player animation state follows idle, movement, jump and attack input", () => {
  const scene = makeScene();
  assert.equal(updateGame2_5DPlayerAnimation(scene, "hero", {}).selected, "idle");
  assert.equal(updateGame2_5DPlayerAnimation(scene, "hero", { right: true }).selected, "walk");
  assert.equal(updateGame2_5DPlayerAnimation(scene, "hero", { jump: true }).selected, "jump");
  assert.equal(updateGame2_5DPlayerAnimation(scene, "hero", { attack: true }).selected, "attack");
  assert.equal(scene.getObject("hero").animation.name, "attack");
  scene.dispose();
});

test("animation selector does not restart the same looping clip every frame", () => {
  const scene = makeScene();
  updateGame2_5DPlayerAnimation(scene, "hero", { right: true });
  const before = scene.getObject("hero").animation.time;
  scene.update(1 / 30, { right: true });
  const after = scene.getObject("hero").animation.time;
  const result = updateGame2_5DPlayerAnimation(scene, "hero", { right: true });
  assert.equal(result.changed, false);
  assert.ok(after > before);
  scene.dispose();
});

test("missing clips fail explicitly instead of drawing a false animation state", () => {
  const scene = createGame2_5DScene({ objects: [{ id: "hero" }] });
  const result = updateGame2_5DPlayerAnimation(scene, "hero", { right: true });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "no-matching-player-animation-clip");
  scene.dispose();
});
