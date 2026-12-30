import test from "node:test";
import assert from "node:assert/strict";
import { createGameEnvironmentSystem } from "../src/studios/GameEnvironmentSystems.js";

test("weather generation and forecasts are deterministic for the same world seed", () => {
  const first = createGameEnvironmentSystem({ seed: "same-weather", climate: "temperate" });
  const second = createGameEnvironmentSystem({ seed: "same-weather", climate: "temperate" });
  assert.deepEqual(first.forecast(240), second.forecast(240));
  assert.deepEqual(first.advance(180), second.advance(180));
  assert.deepEqual(first.forecast(120), second.forecast(120));
});

test("scripted storms produce hazards and accumulated rainfall can create flooding", () => {
  const environment = createGameEnvironmentSystem({ seed: "storm-test", climate: "tropical" });
  const scripted = environment.setWeather("storm", 1, 900);
  assert.equal(scripted.ok, true);
  assert.ok(scripted.hazards.some(item => item.id === "lightning-and-high-winds"));
  const after = environment.advance(600);
  assert.ok(after.waterLevel >= 1);
  assert.equal(after.flooded, true);
  assert.ok(environment.getHazards().some(item => item.id === "flooding"));
  assert.equal(environment.drainWater(2).flooded, false);
});

test("environment saves preserve scripted weather, time and water state", () => {
  const environment = createGameEnvironmentSystem({ seed: "save-weather", climate: "arctic" });
  environment.setWeather("blizzard", 0.8, 240);
  environment.advance(45, { altitudeMeters: 1800 });
  const saved = environment.save();
  const restored = createGameEnvironmentSystem({ seed: "different-seed", saveData: saved });
  assert.deepEqual(restored.snapshot(), environment.snapshot());
  const invalid = structuredClone(saved);
  invalid.state.waterLevel = 99;
  assert.equal(restored.load(invalid).ok, false);
  assert.deepEqual(restored.snapshot(), environment.snapshot());
});
