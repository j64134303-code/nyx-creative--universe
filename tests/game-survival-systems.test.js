import test from "node:test";
import assert from "node:assert/strict";
import { createGameSurvivalNeedsSystem } from "../src/studios/GameSurvivalSystems.js";

test("survival needs drain deterministically and environmental exposure affects body temperature", () => {
  const needs = createGameSurvivalNeedsSystem();
  const before = needs.snapshot();
  const after = needs.advance(60, { ambientTemperatureC: 4, wet: true, exertion: 1 });
  assert.equal(after.elapsedMinutes, 60);
  assert.ok(after.hunger < before.hunger);
  assert.ok(after.thirst < before.thirst);
  assert.ok(after.fatigue > before.fatigue);
  assert.ok(after.bodyTemperatureC < 37);
  assert.equal(after.alive, true);
});

test("food, water, rest and medicine restore their respective survival meters", () => {
  const needs = createGameSurvivalNeedsSystem({ config: { hungerDrainPerMinute: 2, thirstDrainPerMinute: 2 } });
  needs.advance(10, { exertion: 1 });
  needs.applyCondition("infection", 30);
  needs.applyCondition("bleeding", 20);
  const before = needs.snapshot();
  const result = needs.consume({ hunger: 35, thirst: 45, fatigue: 20, infection: 15, bleeding: 20, temperatureC: 1 });
  assert.equal(result.ok, true);
  assert.ok(result.snapshot.hunger > before.hunger);
  assert.ok(result.snapshot.thirst > before.thirst);
  assert.ok(result.snapshot.fatigue < before.fatigue);
  assert.ok(result.snapshot.infection < before.infection);
  assert.ok(result.snapshot.bleeding < before.bleeding);
  assert.ok(result.snapshot.bodyTemperatureC > before.bodyTemperatureC);
});

test("severe dehydration, starvation and exposure can cause a deterministic survival defeat", () => {
  const needs = createGameSurvivalNeedsSystem({
    initialHealth: 20,
    config: {
      hungerDrainPerMinute: 100,
      thirstDrainPerMinute: 100,
      starvationDamagePerMinute: 3,
      dehydrationDamagePerMinute: 4
    }
  });
  const state = needs.advance(1);
  assert.equal(state.hunger, 0);
  assert.equal(state.thirst, 0);
  assert.equal(state.health, 13);
  const defeated = needs.advance(2);
  assert.equal(defeated.health, 0);
  assert.equal(defeated.alive, false);
  assert.equal(needs.advance(10).health, 0);
});

test("survival saves restore safely and reject invalid meters", () => {
  const needs = createGameSurvivalNeedsSystem();
  needs.advance(23, { ambientTemperatureC: 8, wet: true });
  const saved = needs.save();
  const restored = createGameSurvivalNeedsSystem({ saveData: saved });
  assert.deepEqual(restored.snapshot(), needs.snapshot());
  const invalid = structuredClone(saved);
  invalid.state.thirst = 500;
  assert.equal(restored.load(invalid).ok, false);
  assert.deepEqual(restored.snapshot(), needs.snapshot());
});
