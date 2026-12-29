import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { createGameRuntime, buildGameRuntimeScript } from "./GameRuntimeSystems.js";

test("runtime creates and stores renderer-neutral character blueprints", () => {
  const runtime = createGameRuntime({ seed: "character-runtime" });
  const result = runtime.createCharacter({ id: "wolf", archetype: "quadruped", name: "Wolf" });
  assert.equal(result.ok, true);
  assert.equal(result.character.archetype, "quadruped");
  assert.equal(runtime.getCharacter("wolf").name, "Wolf");
  assert.equal(runtime.createCharacter({ id: "wolf" }).reason, "duplicate-character-id");
});

test("runtime samples a stored character animation", () => {
  const runtime = createGameRuntime();
  runtime.createCharacter({ id: "hero", archetype: "humanoid" });
  const pose = runtime.sampleCharacterAnimation("hero", "walk", 0.2);
  assert.equal(pose.ok, true);
  assert.ok(pose.pose["left-upper-leg"]);
  assert.equal(runtime.sampleCharacterAnimation("missing", "idle").reason, "character-not-found");
});

test("character blueprints survive versioned runtime save and restore", () => {
  const runtime = createGameRuntime({ seed: "save-character" });
  runtime.createCharacter({ id: "dragon", archetype: "avian" });
  const saved = runtime.save();
  const restored = createGameRuntime({ seed: "other-seed", saveData: saved });
  assert.equal(restored.getCharacter("dragon").archetype, "avian");
});

test("older version-one saves without characters remain compatible", () => {
  const runtime = createGameRuntime();
  const save = runtime.save();
  delete save.state.characters;
  const restored = createGameRuntime({ saveData: save });
  assert.deepEqual(restored.snapshot().characters, {});
});

test("standalone game runtime export includes world and character dependencies", () => {
  const source = buildGameRuntimeScript();
  assert.ok(source.includes("const generateWorldCell ="));
  assert.ok(source.includes("const createCharacterBlueprint ="));
  assert.ok(source.includes("const createGameRuntime ="));
  const result = vm.runInNewContext(source + "\ncreateGameRuntime({ seed: 'standalone' }).createCharacter({ id: 'exported', archetype: 'aquatic' }).ok");
  assert.equal(result, true);
  const sampled = vm.runInNewContext(source + "\n(() => { const runtime = createGameRuntime({ seed: 'standalone' }); runtime.createCharacter({ id: 'exported', archetype: 'aquatic' }); return runtime.sampleCharacterAnimation('exported', 'idle', 0.2).ok; })()");
  assert.equal(sampled, true);
});

test("runtime exposes physics worlds and standalone exports include physics dependencies", () => {
  const runtime = createGameRuntime();
  const physics = runtime.createPhysicsWorld({ gravityY: 0 });
  assert.equal(physics.addBody({ id: "player" }).ok, true);
  const source = buildGameRuntimeScript();
  assert.ok(source.includes("const createPhysicsWorld ="));
  const runtimeScript = source + String.fromCharCode(10) + "createGameRuntime().createPhysicsWorld({ gravityY: 0 }).addBody({ id: 'export-body' }).ok";
  const result = new vm.Script(runtimeScript).runInNewContext();
  assert.equal(result, true);
});

test("game intent routing selects character and 2D physics systems when required", async () => {
  const { inferGameRuntimeSystems } = await import("./GameRuntimeSystems.js");
  const systems = inferGameRuntimeSystems({ brief: "Create a 2D platformer with a hero, creatures and collision puzzles." });
  assert.ok(systems.includes("character-blueprints"));
  assert.ok(systems.includes("physics-2d"));
});
