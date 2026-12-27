import test from "node:test";
import assert from "node:assert/strict";
import { createGameGenreSession, runGameGenreEngineAcceptance } from "../src/studios/GameGenreEngineRuntime.js";

test("survival gathering consumes finite world resources and rejects depleted nodes", () => {
  const game = createGameGenreSession({
    genre: "survival",
    initialMode: { resourceNodes: { wood: 1, stone: 0, food: 0, water: 0, medicine: 0 } }
  });
  const initialWorldResources = game.snapshot().world.resources;
  assert.equal(game.dispatch("gather", { item: "wood", amount: 999 }).ok, true);
  const depleted = game.snapshot();
  assert.equal(depleted.mode.resourceNodes.wood, 0);
  assert.equal(depleted.world.resources, initialWorldResources - 1);
  const inventoryCount = depleted.player.inventory.length;
  assert.equal(game.dispatch("gather", { item: "wood", amount: 1 }).reason, "resource-node-depleted");
  assert.equal(game.snapshot().mode.resourceNodes.wood, 0);
  assert.equal(game.snapshot().world.resources, initialWorldResources - 1);
  assert.equal(game.snapshot().player.inventory.length, inventoryCount);
});

test("survival food and water are inventory-backed and restore depleted needs", () => {
  const game = createGameGenreSession({ genre: "survival" });
  assert.equal(game.dispatch("eat").reason, "food-required");
  assert.equal(game.dispatch("drink").reason, "water-required");
  game.dispatch("gather", { item: "food" });
  game.dispatch("gather", { item: "water" });
  const state = game.snapshot();
  state.mode.hunger = 15;
  state.mode.thirst = 10;
  game.restore(state);
  assert.equal(game.dispatch("eat").ok, true);
  assert.equal(game.dispatch("drink").ok, true);
  assert.equal(game.snapshot().mode.hunger, 100);
  assert.equal(game.snapshot().mode.thirst, 100);
  assert.equal(game.snapshot().player.inventory.includes("food"), false);
  assert.equal(game.snapshot().player.inventory.includes("water"), false);
});

test("survival shelter protects against cold exposure and day cycle persists", () => {
  const game = createGameGenreSession({ genre: "survival" });
  game.dispatch("gather", { item: "wood" });
  game.dispatch("craft", { recipe: "shelter" });
  const state = game.snapshot();
  state.world.weather = "cold-snap";
  state.mode.timeOfDay = 23.99;
  state.mode.shelter = false;
  const exposedHealth = state.player.health;
  game.restore(state);
  game.tick(0.25);
  assert.ok(game.snapshot().player.health < exposedHealth);
  const exposed = game.snapshot();
  exposed.mode.shelter = true;
  exposed.mode.shelterIntegrity = 100;
  exposed.mode.timeOfDay = 23.99;
  const protectedHealth = exposed.player.health;
  game.restore(exposed);
  game.tick(0.25);
  assert.equal(game.snapshot().player.health, protectedHealth);
  for (let frame = 0; frame < 240; frame += 1) game.tick(0.25);
  assert.equal(game.snapshot().world.day, 2);
});

test("survival defensive action temporarily reduces escalating threat", () => {
  const game = createGameGenreSession({ genre: "survival" });
  const state = game.snapshot();
  state.mode.threat = 50;
  game.restore(state);
  game.dispatch("defend");
  const defending = game.snapshot().mode.threat;
  game.tick(0.25);
  assert.ok(game.snapshot().mode.threat < defending);
  assert.equal(game.snapshot().mode.defending, true);
});

test("survival genre acceptance proves gather, shelter and recovery actions", () => {
  const result = runGameGenreEngineAcceptance("survival");
  assert.equal(result.passed, true);
  const evidence = result.checks.filter(check => check.passed).map(check => check.id);
  for (const id of ["survivalResourceLoop", "survivalNeedsAndDayCycle", "survivalShelterAndThreat"]) assert.ok(evidence.includes(id), id + " evidence missing");
});
