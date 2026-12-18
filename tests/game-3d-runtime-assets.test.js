import test from "node:test";
import assert from "node:assert/strict";
import { compileGame3DRuntimeAssets } from "../src/studios/Game3DRuntimeAssetCompiler.js";
import { createGameSceneBlueprint, validateGameSceneBlueprint } from "../src/studios/GameSceneBuilder.js";
import { createGame3DHtml } from "../src/studios/Game3DEngine.js";

function makeNamedBlob(name, source, type = "text/plain") {
  const blob = new Blob([source], { type });
  Object.defineProperty(blob, "name", { value: name });
  return blob;
}

function decodeFloat32(encoded) {
  const raw = atob(encoded);
  const bytes = Uint8Array.from(raw, character => character.charCodeAt(0));
  return new Float32Array(bytes.buffer);
}

test("OBJ uploads compile into embedded triangle meshes for standalone 3D games", async () => {
  const file = makeNamedBlob("triangle.obj", [
    "o Triangle",
    "v 0 0 0",
    "v 1 0 0",
    "v 0 1 0",
    "f 1 2 3"
  ].join("\n"));
  const bundle = await compileGame3DRuntimeAssets([{ id: "triangle.obj", filename: "triangle.obj", file }]);
  assert.equal(bundle.ready, true);
  assert.equal(bundle.assetCount, 1);
  assert.equal(bundle.assets[0].id, "triangle.obj");
  assert.equal(bundle.assets[0].meshCount, 1);
  assert.equal(bundle.assets[0].vertexCount, 3);
  assert.equal(decodeFloat32(bundle.assets[0].meshes[0].vertices).length, 9);
  assert.deepEqual(bundle.errors, []);
});

test("scene blueprints preserve imported model references and reject missing asset IDs", () => {
  const scene = createGameSceneBlueprint({ objects: [{ id: "hero-model", type: "model", assetId: "hero.glb", x: 2, z: -4 }] });
  assert.equal(scene.objects[0].type, "model");
  assert.equal(scene.objects[0].assetId, "hero.glb");
  assert.equal(validateGameSceneBlueprint(scene).valid, true);
  const invalid = createGameSceneBlueprint({ objects: [{ id: "missing-model", type: "model" }] });
  assert.equal(validateGameSceneBlueprint(invalid).valid, false);
});

test("standalone 3D HTML embeds runtime model data and dispatches model scene objects", () => {
  const runtimeAssets = {
    version: 1,
    assets: [{
      id: "hero.glb",
      filename: "hero.glb",
      meshes: [{ name: "HeroMesh", vertexCount: 3, color: "#ffffff", vertices: "AAAAAA==", animations: [] }]
    }]
  };
  const html = createGame3DHtml({
    title: "Imported Hero",
    scene: { objects: [{ id: "hero", type: "model", assetId: "hero.glb", x: 0, y: 0, z: -4, scaleX: 1, scaleY: 1, scaleZ: 1 }] },
    runtimeAssets
  });
  assert.match(html, /"id":"hero\.glb"/);
  assert.match(html, /function drawRuntimeModel/);
  assert.match(html, /o\.type==='model'/);
  assert.match(html, /prepareRuntimeAssets/);
});
