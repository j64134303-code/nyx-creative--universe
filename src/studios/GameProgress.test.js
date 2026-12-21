import test from "node:test";
import assert from "node:assert/strict";
import { createGameProgressRecord, normalizeGameProgress } from "./GameProgress.js";

test("normalizes and bounds a saved 2D progress snapshot", () => {
  const value = normalizeGameProgress({ version: 1, dimension: "2d", score: 12.8, health: 2, player: { x: 20, y: 30 }, goal: { x: 50, y: 60 }, obstacles: [{ x: 1, y: 2, r: 8 }] }, "2d");
  assert.equal(value.score, 12);
  assert.deepEqual(value.player, { x: 20, y: 30, z: 0 });
  assert.equal(value.obstacles.length, 1);
});

test("rejects unknown versions, wrong dimensions and oversized snapshots", () => {
  assert.equal(normalizeGameProgress({ version: 2, dimension: "2d" }), null);
  assert.equal(normalizeGameProgress({ version: 1, dimension: "3d" }, "2d"), null);
  assert.equal(normalizeGameProgress({ version: 1, dimension: "2d", collected: Array.from({ length: 1000 }, (_, index) => "x".repeat(95) + index) }), null);
});

test("creates a timestamped immutable-shape progress record", () => {
  const record = createGameProgressRecord({ version: 1, dimension: "3d", score: 5, health: 80 }, "2026-12-18T12:00:00.000Z");
  assert.equal(record.savedAt, "2026-12-18T12:00:00.000Z");
  assert.equal(record.pendingSync, false);
  const restored = normalizeGameProgress({ ...record, pendingSync: true });
  assert.equal(restored.savedAt, "2026-12-18T12:00:00.000Z");
  assert.equal(restored.pendingSync, true);
  assert.equal(record.dimension, "3d");
});


test("3D progress keeps a bounded, restorable runtime save for inventory, quests and discovered world", () => {
  const runtimeState = {
    schemaVersion: 1,
    state: {
      version: 1, seed: "island-world", tick: 42,
      player: { x: 4, z: -8, health: 75, maxHealth: 100, stamina: 80, level: 3, experience: 120, defeated: false },
      inventory: { crystal: 4 }, equipment: { tool: "pickaxe" },
      quests: { "find-signal": { status: "active", progress: 2 } },
      npcs: { guide: { mood: "friendly" } }, characters: {},
      vehicle: null,
      world: { radius: 64, discoveredRegions: ["0:0", "1:-1"], flags: { gateOpen: true } },
      events: [], dialogue: null, currency: 15, structures: [], statusEffects: {}
    }
  };
  const saved = normalizeGameProgress({ version: 1, dimension: "3d", runtimeState });
  assert.equal(saved.runtimeState.state.inventory.crystal, 4);
  assert.equal(saved.runtimeState.state.quests["find-signal"].progress, 2);
  assert.deepEqual(saved.runtimeState.state.world.discoveredRegions, ["0:0", "1:-1"]);
  assert.equal(normalizeGameProgress({ version: 1, dimension: "3d", runtimeState: { schemaVersion: 99 } }).runtimeState, null);
});


test("specialist game state is retained for board, racing, puzzle and management resumes", () => {
  const saved = normalizeGameProgress({
    version: 1, dimension: "2d", score: 9,
    specialistState: { mode: "board", player: { mark: "O" }, objects: ["X", "O", "", "", "X", "", "", "", ""], activeMark: "O", turn: 4 }
  });
  assert.equal(saved.specialistState.mode, "board");
  assert.equal(saved.specialistState.player.mark, "O");
  assert.equal(saved.specialistState.objects[1], "O");
  assert.equal(saved.specialistState.turn, 4);
});


test("2D platformer progress preserves individual coin collection and victory state for resume", () => {
  const saved = normalizeGameProgress({
    version: 1, dimension: "2d", score: 1, health: 3, ended: false, won: false,
    player: { x: 120, y: 300 },
    coins: [{ x: 80, y: 465, taken: true }, { x: 180, y: 385, taken: false }]
  }, "2d");
  assert.deepEqual(saved.coins, [
    { x: 80, y: 465, taken: true },
    { x: 180, y: 385, taken: false }
  ]);
  assert.equal(saved.won, false);
  const victory = normalizeGameProgress({
    version: 1, dimension: "2d", score: 7, health: 3, ended: true, won: true,
    coins: [{ x: 80, y: 465, taken: true }]
  }, "2d");
  assert.equal(victory.won, true);
  assert.equal(victory.ended, true);
});
