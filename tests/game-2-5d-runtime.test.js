import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { readFile } from "node:fs/promises";

const blueprint = {
  version: 1,
  dimension: "2.5d",
  width: 960,
  height: 540,
  projectionMode: "perspective",
  playerId: "hero",
  layers: [{ id: "world", depth: 0, parallax: 1 }],
  gravity: 0,
  objects: [
    { id: "hero", x: 0, y: 0, z: 0, width: 34, height: 54, layer: "world", collider: { width: 30, height: 50 }, body: { type: "dynamic" }, controller: { speed: 240 }, payload: { visual: { kind: "character", color: "#d8b18b" } } },
    { id: "platform", x: 0, y: 100, z: 0, width: 600, height: 30, layer: "world", collider: { width: 600, height: 30 }, body: { type: "static" }, payload: { visual: { kind: "rect", color: "#455568" } } },
    { id: "beacon", x: 120, y: 0, z: 0, width: 24, height: 36, layer: "world", interactable: true, payload: { visual: { kind: "ellipse", color: "#74d8ca" } } }
  ],
  objectives: [{ id: "activate-beacon", title: "Activate the beacon", type: "interact", targetId: "beacon" }]
};

test("2.5D HTML runtime embeds the real engine and requires a valid creator scene contract", async () => {
  const server = await createServer({ configFile: false, root: process.cwd(), logLevel: "error", server: { middlewareMode: true }, appType: "custom" });
  try {
    const module = await server.ssrLoadModule("/src/studios/Game2_5DGameRuntime.js");
    const html = module.createGame2_5DHtml({
      title: "Depth Test",
      gameInstanceId: "depth-test-01",
      instructions: "Move and activate the beacon.",
      sceneBlueprint: blueprint,
      assetManifest: { assets: [], audioAssets: [] }
    });
    assert.match(html, /createGame2_5DScene/);
    assert.match(html, /createGame2_5DAssetManager/);
    assert.match(html, /NYX_GAME_STORAGE_SAVE/);
    assert.match(html, /NYX_GAME_STORAGE_LOAD/);
    assert.match(html, /dimension:"2.5d"/);
    assert.match(html, /Activate the beacon/);
    assert.throws(() => module.createGame2_5DHtml({ title: "Invalid", sceneBlueprint: { dimension: "2d" } }), /scene validation/);
  } finally {
    await server.close();
  }
});


test("NYX production playtest discovery includes saved 2.5D builds", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /deliverableType===\"playable-html5-2\.5d-prototype\"/);
});


test("every Game Creation 2.5D preview and save path enforces production acceptance", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  const matches = [...workspace.matchAll(/createGame2_5DHtml/g)].filter(match => !workspace.slice(Math.max(0, match.index - 100), match.index).includes("import {"));
  assert.ok(matches.length >= 4, "Expected chat, retry and manual preview/save 2.5D build paths.");
  for (const match of matches) {
    const call = workspace.slice(match.index, match.index + 400);
    assert.match(call, /productionQuality:true/, "A 2.5D build path bypasses the production quality gate.");
  }
  assert.match(workspace, /buildGame2_5DFile\(\{\.\.\.options,sceneBlueprint:twoFiveDBlueprint,assetManifest:twoFiveDAssetManifest,productionQuality:true/);
});
