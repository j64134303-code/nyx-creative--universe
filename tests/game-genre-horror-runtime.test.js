import test from "node:test";
import assert from "node:assert/strict";
import {
  createGameGenreSession,
  buildGameGenreRuntimeScript
} from "../src/studios/GameGenreEngineRuntime.js";

test("horror threat director patrols, detects sprinting player, and transitions into ambush", () => {
  const game = createGameGenreSession({ genre: "horror", brief: "Survive an aggressive subway guard." });
  const initial = game.snapshot().mode.enemy;
  assert.equal(initial.state, "patrol");
  game.tick(0.2);
  assert.ok(game.snapshot().mode.enemy.x < initial.x, "guard should patrol toward the player side of the station");
  for (let step = 0; step < 5; step += 1) game.dispatch("sprint", { dx: 2 });
  game.tick(0.05);
  assert.equal(game.snapshot().mode.enemy.state, "ambushing");
  game.tick(0.2);
  assert.ok(game.snapshot().mode.enemy.distance < 8.1, "guard should close distance during an ambush");
});

test("ambush window expires into pursuit and cannot immediately retrigger", () => {
  const game = createGameGenreSession({ genre: "horror", brief: "Survive an aggressive subway guard." });
  for (let step = 0; step < 6; step += 1) game.dispatch("sprint", { dx: 2 });
  game.tick(0.05);
  const ambush = game.snapshot().mode.enemy;
  assert.equal(ambush.state, "ambushing");
  assert.ok(ambush.ambushTimer > 0);
  // Runtime ticks cap each delta at 0.25s; advance four realistic frames to cover the 0.8s window.
  for (let frame = 0; frame < 4; frame += 1) game.tick(0.25);
  const recovered = game.snapshot().mode.enemy;
  assert.equal(recovered.state, "pursuing");
  assert.equal(recovered.ambushTimer, 0);
  assert.ok(recovered.ambushCooldown > 0);
  game.tick(0.2);
  assert.equal(game.snapshot().mode.enemy.state, "pursuing");
});

test("hiding makes the threat director search the last known player position", () => {
  const game = createGameGenreSession({ genre: "horror" });
  for (let step = 0; step < 5; step += 1) game.dispatch("sprint", { dx: 2 });
  game.dispatch("hide");
  game.tick(0.1);
  const state = game.snapshot();
  assert.equal(state.mode.hidden, true);
  assert.equal(state.mode.enemy.state, "searching");
  assert.ok(state.mode.enemy.searchTimer > 0);
  assert.deepEqual(state.mode.enemy.lastKnownPosition, { x: 10, z: 0 });
});

test("player baton attacks use their own cooldown and require melee range", () => {
  const game = createGameGenreSession({ genre: "horror" });
  game.dispatch("collect-baton");
  assert.equal(game.dispatch("attack").reason, "guard-out-of-reach");
  for (let step = 0; step < 8; step += 1) game.dispatch("move", { dx: 2 });
  assert.equal(game.dispatch("attack").ok, true);
  assert.equal(game.snapshot().mode.enemy.health, 75);
  assert.equal(game.dispatch("attack").reason, "attack-cooldown");
  game.tick(0.25);
  game.tick(0.25);
  assert.equal(game.snapshot().mode.playerAttackCooldown, 0);
});

test("brass key unlocks the emergency exit only when the guard is not blocking it", () => {
  const game = createGameGenreSession({ genre: "horror" });
  game.dispatch("collect-key");
  assert.equal(game.dispatch("unlock-exit").ok, true);
  assert.equal(game.snapshot().status, "won");
  assert.equal(game.snapshot().mode.exitLocked, false);
});

test("generated browser runtime includes the same threat director state machine", () => {
  const script = buildGameGenreRuntimeScript({ genre: "horror", brief: "Subway survival" });
  assert.match(script, /ambushing/);
  assert.match(script, /lastKnownPosition/);
  assert.match(script, /patrolRoute/);
  assert.match(script, /guard-out-of-reach/);
});

test("horror movement clamps oversized creator or runtime input vectors", () => {
  const game = createGameGenreSession({ genre: "horror" });
  game.dispatch("move", { dx: 500, dz: 500 });
  const moved = game.snapshot().player;
  assert.ok(Math.hypot(moved.x, moved.z) <= 2.000001);
  assert.ok(Math.abs(moved.x - moved.z) < 0.000001);
});

test("horror combat ignores oversized caller-supplied damage values", () => {
  const game = createGameGenreSession({ genre: "horror" });
  game.dispatch("collect-baton");
  for (let step = 0; step < 8; step += 1) game.dispatch("move", { dx: 2 });
  assert.equal(game.dispatch("attack", { damage: 100000 }).ok, true);
  assert.equal(game.snapshot().mode.enemy.health, 75);
});
