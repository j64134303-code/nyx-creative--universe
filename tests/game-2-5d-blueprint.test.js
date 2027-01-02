import test from "node:test";
import assert from "node:assert/strict";
import { validateGame2_5DBlueprint } from "../src/studios/Game2_5DBlueprint.js";

const validBlueprint = () => ({
  version: 1,
  dimension: "2.5d",
  width: 960,
  height: 540,
  projectionMode: "perspective",
  playerId: "hero",
  layers: [{ id: "world", depth: 0, parallax: 1 }],
  objects: [
    { id: "hero", x: 0, y: 0, z: 0, body: { type: "dynamic" }, controller: { enabled: true }, payload: { visual: { assetId: "hero-idle" } } },
    { id: "platform", x: 0, y: 180, z: 0, width: 600, height: 40, body: { type: "static" }, payload: { visual: { kind: "rect", color: "#555555" } } }
  ],
  objectives: [{ id: "exit", title: "Reach the exit", type: "interact", targetId: "exit" }]
});

test("2.5D blueprint accepts a versioned playable scene with resolved player and assets", () => {
  const result = validateGame2_5DBlueprint(validBlueprint(), {
    assets: [{ id: "hero-idle", source: "data:image/png;base64,AAAA" }]
  });
  assert.equal(result.ok, true);
  assert.equal(result.objectCount, 2);
  assert.equal(result.assetCount, 1);
  assert.equal(result.playerId, "hero");
  assert.equal(result.referencedAssetCount, 1);
});

test("2.5D blueprint rejects missing player controllers, invalid dimensions, duplicate ids and unresolved assets", () => {
  const blueprint = validBlueprint();
  blueprint.width = 12000;
  blueprint.objects[0].controller = null;
  blueprint.objects[1].id = "hero";
  const result = validateGame2_5DBlueprint(blueprint, { assets: [] });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes("width")));
  assert.ok(result.errors.some(error => error.includes("controller")));
  assert.ok(result.errors.some(error => error.includes("duplicated")));
  assert.ok(result.errors.some(error => error.includes("missing asset")));
});

test("2.5D blueprint rejects unsupported versions, malformed objects and oversized asset bundles", () => {
  const blueprint = validBlueprint();
  blueprint.version = 7;
  blueprint.objects.push(null);
  const result = validateGame2_5DBlueprint(blueprint, {
    assets: [{ id: "hero-idle", source: "data:image/png;base64," + "A".repeat(25_000_001) }]
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes("version")));
  assert.ok(result.errors.some(error => error.includes("must be an object")));
  assert.ok(result.errors.some(error => error.includes("25 MB")));
});

test("2.5D blueprint warns when assets are network hosted or objectives are absent", () => {
  const blueprint = validBlueprint();
  blueprint.objectives = [];
  const result = validateGame2_5DBlueprint(blueprint, {
    assets: [{ id: "hero-idle", source: "https://assets.example/hero.png" }]
  });
  assert.equal(result.ok, true);
  assert.ok(result.warnings.some(warning => warning.includes("network connection")));
  assert.ok(result.warnings.some(warning => warning.includes("No structured objectives")));
});


test("2.5D blueprint validates audio sources and includes audio bytes in package limits", () => {
  const blueprint = validBlueprint();
  const valid = validateGame2_5DBlueprint(blueprint, {
    assets: [{ id: "hero-idle", source: "data:image/png;base64,AAAA" }],
    audioAssets: [{ id: "ambience", source: "https://cdn.example/ambience.ogg" }]
  });
  assert.equal(valid.ok, true);
  assert.ok(valid.warnings.some(warning => warning.includes("ambience")));
  const invalid = validateGame2_5DBlueprint(blueprint, {
    assets: [{ id: "hero-idle", source: "data:image/png;base64,AAAA" }],
    audioAssets: [{ id: "ambience", source: "file:///private/audio.ogg" }]
  });
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.some(error => error.includes("HTTP(S)")));
});
