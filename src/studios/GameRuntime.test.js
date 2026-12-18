import test from "node:test";
import assert from "node:assert/strict";
import { NYXGameRuntime, createGameEntity, intersectsAabb } from "./GameRuntime.js";
import { NYXGameRuntime as IntegratedNYXGameRuntime, NYX_GAME_RUNTIME_CAPABILITIES } from "./GameStudioEngine.js";

test("entities normalize safe dimensions and reject missing ids", () => {
  assert.throws(() => createGameEntity({}), /id/);
  const entity = createGameEntity({ id: "hero", width: -10, height: 20 });
  assert.equal(entity.width, 1);
  assert.equal(entity.height, 20);
});

test("AABB collision detection identifies overlap only", () => {
  assert.equal(intersectsAabb({x:0,y:0,width:10,height:10},{x:9,y:9,width:5,height:5}), true);
  assert.equal(intersectsAabb({x:0,y:0,width:10,height:10},{x:10,y:0,width:5,height:5}), false);
});

test("fixed-step simulation applies gravity and advances deterministic ticks", () => {
  const runtime = new NYXGameRuntime({ gravity: 100, fixedStep: 0.02 });
  const hero = runtime.addEntity({ id: "hero", x: 0, y: 0, gravity: true, friction: 1 });
  runtime.advance(0.04);
  assert.equal(runtime.tick, 2);
  assert.ok(hero.y > 0);
  assert.equal(runtime.advance(0), 0);
});

test("solid entities resolve a falling body against a floor", () => {
  const runtime = new NYXGameRuntime({ gravity: 100, fixedStep: 0.01 });
  const floor = runtime.addEntity({ id: "floor", x: -100, y: 50, width: 200, height: 10, solid: true, static: true, gravity: false });
  const hero = runtime.addEntity({ id: "hero", x: 0, y: 0, width: 10, height: 10, solid: true, friction: 1 });
  for (let i = 0; i < 100; i++) runtime.step(0.01);
  assert.ok(hero.y + hero.height <= floor.y + 0.001);
  assert.equal(hero.grounded, true);
});

test("scene membership controls the active simulation and scene changes validate", () => {
  const runtime = new NYXGameRuntime({ gravity: 0 });
  const a = runtime.addEntity({ id: "a", gravity: false, vx: 10, friction: 1 });
  const b = runtime.addEntity({ id: "b", gravity: false, vx: 10, friction: 1 });
  runtime.addScene("only-a", ["a"]);
  runtime.switchScene("only-a");
  runtime.step(1 / 60);
  assert.ok(a.x > 0);
  assert.equal(b.x, 0);
  assert.throws(() => runtime.switchScene("missing"), /Unknown scene/);
});

test("save and restore round-trip entities, scenes, camera and tick", () => {
  const runtime = new NYXGameRuntime({ gravity: 0 });
  runtime.addEntity({ id: "hero", x: 14, y: 28, gravity: false, tags: ["player"] });
  runtime.addScene("main", ["hero"]);
  runtime.setCamera({ x: 40, y: 20, zoom: 1.5 });
  runtime.step();
  const memory = new Map();
  const storage = { setItem: (key, value) => memory.set(key, value), getItem: key => memory.get(key) };
  runtime.save(storage);
  const restored = new NYXGameRuntime();
  assert.equal(restored.restore(storage), true);
  assert.equal(restored.getEntity("hero").x, 14);
  assert.equal(restored.camera.zoom, 1.5);
  assert.equal(restored.tick, 1);
  assert.deepEqual(restored.getEntity("hero").tags, ["player"]);
});

test("save loading rejects unsupported schemas without replacing live state", () => {
  const runtime = new NYXGameRuntime();
  runtime.addEntity({ id: "keep" });
  assert.throws(() => runtime.load({ schemaVersion: 9, entities: [] }), /Unsupported/);
  assert.ok(runtime.getEntity("keep"));
});

test("pause prevents simulation and input actions are stateful", () => {
  const runtime = new NYXGameRuntime({ gravity: 0 });
  runtime.addEntity({ id: "hero", vx: 10, gravity: false, friction: 1 });
  runtime.setInput("jump", true);
  assert.equal(runtime.isPressed("jump"), true);
  runtime.pause();
  runtime.step();
  assert.equal(runtime.tick, 0);
  runtime.resume();
  runtime.setInput("jump", false);
  assert.equal(runtime.isPressed("jump"), false);
  runtime.step();
  assert.equal(runtime.tick, 1);
});

test("central Game Studio engine exposes the tested runtime adapter", () => {
  assert.equal(IntegratedNYXGameRuntime, NYXGameRuntime);
  assert.ok(NYX_GAME_RUNTIME_CAPABILITIES.includes("fixed-timestep-simulation"));
  assert.ok(NYX_GAME_RUNTIME_CAPABILITIES.includes("versioned-save-and-restore"));
});
