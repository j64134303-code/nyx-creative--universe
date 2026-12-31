import test from "node:test";
import assert from "node:assert/strict";
import { validateGame2_5DProductionQuality } from "../src/studios/Game2_5DProductionQuality.js";

const productionScene = () => ({
  dimension: "2.5d",
  playerId: "explorer",
  layers: ["background", "far", "world", "foreground"].map((id, index) => ({ id, depth: 900 - index * 300, parallax: 0.2 + index * 0.25 })),
  fog: { color: "#8b98a8", opacity: 0.22, depth: 0.8 },
  ambientLight: 0.45,
  objects: [
    { id: "explorer", type: "character", tags: ["human", "player"], payload: { visual: { kind: "character", assetId: "explorer-sprite" } }, animations: { idle: { frames: [{ assetId: "explorer-sprite", duration: 500 }] }, walk: { frames: [{ assetId: "explorer-sprite", duration: 120 }] } } },
    { id: "lighthouse", name: "Old Lighthouse", layer: "far" },
    { id: "shoreline", name: "Rocky shoreline", layer: "world" },
    { id: "rocks", name: "Coastal rocks", layer: "world" },
    { id: "trees", name: "Pine trees", layer: "far" },
    { id: "radio-beacon", name: "Radio beacon", layer: "world", interactable: true, light: { radius: 80 } }
  ],
  objectives: [{ id: "activate-radio", title: "Activate the radio beacon", type: "interact", targetId: "radio-beacon" }]
});

test("production acceptance rejects thin 2.5D scenes", () => {
  const result = validateGame2_5DProductionQuality({ dimension: "2.5d", objects: [{ id: "hero" }] }, {});
  assert.equal(result.ok, false);
  assert.ok(result.errors.length >= 10);
});

test("production acceptance passes a complete authored depth-world contract", () => {
  const result = validateGame2_5DProductionQuality(productionScene(), { audioAssets: [{ id: "island-ambience", source: "data:audio/wav;base64,AA==" }] });
  assert.equal(result.ok, true, result.errors.join("; "));
  assert.equal(result.evidence.depthLayers, 4);
  assert.equal(result.evidence.linkedObjective, true);
});

test("production acceptance catches missing objective targets and animation", () => {
  const scene = productionScene();
  scene.objects[0].animations = { idle: {} };
  scene.objectives[0].targetId = "missing-radio";
  const result = validateGame2_5DProductionQuality(scene, { audioAssets: [{ id: "ambience", source: "data:audio/wav;base64,AA==" }] });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes("walk/run")));
  assert.ok(result.errors.some(error => error.includes("real target")));
});
