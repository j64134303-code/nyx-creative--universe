import test from "node:test";
import assert from "node:assert/strict";
import { createNPCPerceptionSystem, GAME_ADVANCED_SYSTEM_CAPABILITIES, buildGameAdvancedSystemsScript } from "../src/studios/GameAdvancedSystems.js";
import { createGameRuntime, GAME_RUNTIME_SYSTEMS } from "../src/studios/GameRuntimeSystems.js";

test("NPC perception detects hostile actors inside vision cones", () => {
  const ai = createNPCPerceptionSystem();
  assert.equal(ai.addAgent({ id: "guard", faction: "town", visionRange: 12, visionAngle: 90 }).ok, true);
  const result = ai.observe("guard", [
    { id: "intruder", position: { x: 0, y: 0, z: 6 }, faction: "raiders" },
    { id: "behind", position: { x: 0, y: 0, z: -4 }, faction: "raiders" }
  ]);
  assert.equal(result.observed.length, 1);
  assert.equal(result.observed[0].targetId, "intruder");
  assert.equal(result.state, "alert");
  assert.equal(ai.getMemory("guard")[0].confidence, 1);
});

test("NPC hearing records last-known positions when sight is blocked", () => {
  const ai = createNPCPerceptionSystem();
  ai.addAgent({ id: "scout", position: { x: 0, y: 0, z: 0 }, hearingRange: 20, visionRange: 20 });
  const result = ai.observe("scout", [
    { id: "footsteps", position: { x: 3, y: 0, z: 4 }, noiseLevel: .8, hostile: true }
  ], { lineOfSight: () => false });
  assert.equal(result.observed[0].visible, false);
  assert.equal(result.observed[0].audible, true);
  assert.equal(result.state, "searching");
  assert.deepEqual(ai.getMemory("scout")[0].lastKnownPosition, { x: 3, y: 0, z: 4 });
});

test("NPC memories decay and expire within configured bounds", () => {
  const ai = createNPCPerceptionSystem();
  ai.addAgent({ id: "guard", memoryDuration: 3, hearingRange: 20 });
  ai.observe("guard", [{ id: "noise", position: { x: 0, y: 0, z: 5 }, noiseLevel: 1, hostile: true }]);
  ai.advance(2);
  assert.equal(ai.getMemory("guard").length, 1);
  assert.ok(ai.getMemory("guard")[0].confidence > 0);
  ai.advance(2);
  assert.equal(ai.getMemory("guard").length, 0);
  assert.equal(ai.getState("guard"), "idle");
});

test("NPC perception enforces agent and memory limits and supports forgetting", () => {
  const ai = createNPCPerceptionSystem({ maxAgents: 1, maxMemory: 1 });
  ai.addAgent({ id: "one", hearingRange: 100 });
  assert.equal(ai.addAgent({ id: "two" }).reason, "agent-capacity-reached");
  ai.observe("one", [
    { id: "first", z: 1, noiseLevel: 1 },
    { id: "second", z: 2, noiseLevel: 1 }
  ]);
  assert.equal(ai.getMemory("one").length, 1);
  assert.equal(ai.forget("one", "second").ok, true);
  assert.equal(ai.getMemory("one").length, 0);
  assert.ok(GAME_ADVANCED_SYSTEM_CAPABILITIES.includes("npc-vision-cones"));
});

test("NPC perception is exposed through every relevant game runtime and standalone bundles", () => {
  const game = createGameRuntime({ spec: { brief: "A stealth adventure with guards, enemies and hidden movement." } });
  assert.ok(game.systems.includes("npc-perception-memory"));
  const ai = game.createNPCPerceptionSystem();
  assert.equal(ai.addAgent({ id: "watcher" }).ok, true);
  assert.ok(GAME_RUNTIME_SYSTEMS.some(item => item.id === "npc-perception-memory" && item.runtime));
  const script = buildGameAdvancedSystemsScript({ includeSharedHelpers: false });
  assert.ok(script.includes("const createNPCPerceptionSystem="));
  assert.doesNotThrow(() => new Function(script));
});
