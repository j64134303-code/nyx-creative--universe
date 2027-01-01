import test from "node:test";
import assert from "node:assert/strict";
import { validateGame2_5DProductionQuality } from "../src/studios/Game2_5DProductionQuality.js";

const productionScene = () => {
  const asset = id => ({ id, source: "data:image/png;base64,AAAA" });
  const ids = ["explorer", "idle", "walk", "lighthouse", "shoreline", "rocks", "trees", "beacon"];
  const imageAssets = ids.map(asset);
  const objects = [
    { id: "explorer", type: "character", tags: ["human", "player"], x: 0, y: 0, z: 0, body: { type: "dynamic" }, controller: { enabled: true, speed: 260, depthSpeed: 220 }, collider: { width: 40, height: 110, depth: 50 }, payload: { visual: { kind: "character", assetId: "explorer" } }, animations: { idle: { assetId: "idle", frames: [{ assetId: "idle", duration: 500 }] }, walk: { assetId: "walk", frames: [{ assetId: "walk", duration: 120 }] } } },
    { id: "lighthouse", name: "Old Lighthouse", layer: "far", x: 120, y: -40, z: -320, payload: { visual: { assetId: "lighthouse" } } },
    { id: "shoreline", name: "Rocky shoreline", layer: "world", x: -120, y: 70, z: 120, payload: { visual: { assetId: "shoreline" } } },
    { id: "rocks", name: "Coastal rocks", layer: "world", x: 180, y: 80, z: 220, payload: { visual: { assetId: "rocks" } } },
    { id: "trees", name: "Pine trees", layer: "far", x: -220, y: -50, z: -260, payload: { visual: { assetId: "trees" } } },
    { id: "radio-beacon", name: "Radio beacon", layer: "world", x: 220, y: -20, z: -80, interactable: true, light: { radius: 80 }, collider: { sensor: true, width: 90, height: 140, depth: 80 }, payload: { visual: { assetId: "beacon" } } },
    ...["path", "wreck", "grass", "signal-crate"].map((id, index) => ({ id, name: id, layer: "world", x: index * 30, z: index * 40 + 40, payload: { visual: { kind: "polygon", points: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 10, y: 20 }] } } }))
  ];
  return {
    version: 1, dimension: "2.5d", projectionMode: "isometric", width: 1280, height: 720, playerId: "explorer",
    camera: { followId: "explorer", focalLength: 760, zoom: 0.9 },
    worldBounds: { left: -850, right: 850, top: -500, bottom: 500, near: -900, far: 900 },
    layers: ["background", "far", "world", "foreground"].map((id, index) => ({ id, depth: 900 - index * 300, parallax: 0.2 + index * 0.25 })),
    fog: { color: "#8b98a8", opacity: 0.22, depth: 0.8 }, ambientLight: 0.45,
    objects, objectives: [{ id: "activate-radio", title: "Activate the radio beacon", type: "interact", targetId: "radio-beacon" }],
    imageAssets
  };
};

const manifestFor = scene => ({
  assets: scene.imageAssets,
  audioAssets: [
    { id: "island-ambience", source: "data:audio/wav;base64,AA==" },
    { id: "footstep", source: "data:audio/wav;base64,AA==" }
  ]
});

test("production acceptance rejects thin 2.5D scenes", () => {
  const result = validateGame2_5DProductionQuality({ dimension: "2.5d", objects: [{ id: "hero" }] }, {});
  assert.equal(result.ok, false);
  assert.ok(result.errors.length >= 8);
  assert.ok(result.errors.some(error => /10|scene objects/i.test(error)));
  assert.ok(result.errors.some(error => /depth/i.test(error)));
  assert.ok(result.errors.some(error => /player/i.test(error)));
  assert.ok(result.errors.some(error => /objective/i.test(error)));
  assert.ok(result.errors.some(error => /ambience/i.test(error)));
});

test("production acceptance passes a fully authored depth-world contract", () => {
  const scene = productionScene();
  const result = validateGame2_5DProductionQuality(scene, manifestFor(scene));
  assert.equal(result.ok, true, result.errors.join("; "));
  assert.equal(result.evidence.depthLayers, 4);
  assert.equal(result.evidence.linkedObjective, true);
  assert.equal(result.evidence.authoredEnvironmentAssets, 5);
});

test("production acceptance catches missing objective targets, animations and real assets", () => {
  const scene = productionScene();
  scene.objects[0].animations = { idle: {} };
  scene.objects.find(object => object.id === "radio-beacon").light = null;
  scene.objectives[0].targetId = "missing-radio";
  const manifest = manifestFor(scene);
  manifest.assets = manifest.assets.filter(asset => asset.id !== "explorer");
  manifest.audioAssets = [{ id: "empty-audio-config" }];
  const result = validateGame2_5DProductionQuality(scene, manifest);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes("walk/run")));
  assert.ok(result.errors.some(error => error.includes("resolved authored image")));
  assert.ok(result.errors.some(error => error.includes("interactable target")));
  assert.ok(result.errors.some(error => error.includes("ambience")));
  assert.ok(result.errors.some(error => error.includes("authored radial light source")));
});


test("production acceptance supports creator-defined worlds without a fixed lighthouse template", () => {
  const scene = productionScene();
  scene.objects[1].id = "ancient-observatory";
  scene.objects[1].name = "Ancient observatory";
  scene.objects[2].id = "cliff-path";
  scene.objects[2].name = "Cliff path";
  scene.objects[3].id = "crystal-grove";
  scene.objects[3].name = "Crystal grove";
  scene.objects[4].id = "signal-tower";
  scene.objects[4].name = "Signal tower";
  scene.objects[5].id = "signal-tower-objective";
  scene.objects[5].name = "Signal tower objective";
  scene.objects[5].interactable = true;
  scene.objects[5].light = { radius: 90 };
  scene.objectives[0].targetId = "signal-tower-objective";
  const result = validateGame2_5DProductionQuality(scene, manifestFor(scene), {
    requiredWorldElements: ["Ancient observatory", "Cliff path", "Crystal grove", "Signal tower"]
  });
  assert.equal(result.ok, true, result.errors.join("; "));
  assert.deepEqual(result.evidence.missingWorldElements, []);
});
