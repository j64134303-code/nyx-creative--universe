import test from "node:test";
import assert from "node:assert/strict";
import { createGame3DHtml } from "./Game3DEngine.js";

test("3D browser prototype renders deterministic biome tiles from the world generator", () => {
  const html = createGame3DHtml({ title: "Procedural Frontier", instructions: "Explore a changing world." });
  assert.match(html, /runtime\.generateWorldCell\(\{x,z\}\)/);
  assert.match(html, /terrainPalette/);
  assert.match(html, /cell\.pointOfInterest/);
  assert.match(html, /cell\.resource/);
  assert.match(html, /for\(let z=cz-3;z<=cz\+3;z\+\+\)/);
});

test("3D standalone export keeps mobile controls and a clear WebGL fallback", () => {
  const html = createGame3DHtml();
  assert.match(html, /data-key="ArrowUp"/);
  assert.match(html, /pointerdown/);
  assert.match(html, /WebGL is not available/);
  assert.match(html, /aria-label="Playable 3D game prototype"/);
});

test("imported 3D scene objects preserve creator-authored rotation in standalone runtime transforms", () => {
  const html = createGame3DHtml({
    scene: { objects: [{
      id: "rotated-ship", type: "model", assetId: "ship",
      x: 1, y: 2, z: 3, scaleX: 1, scaleY: 1, scaleZ: 1,
      rotationX: 15, rotationY: 35, rotationZ: 5
    }] },
    runtimeAssets: { version: 1, assets: [{ id: "ship", meshes: [] }] }
  });
  assert.match(html, /function model\\(x,y,z,sx,sy,sz,rx=0,ry=0,rz=0\\)/);
  assert.match(html, /model\\(o\\.x,o\\.y,o\\.z,o\\.scaleX,o\\.scaleY,o\\.scaleZ,o\\.rotationX\\|\\|0,o\\.rotationY\\|\\|0,o\\.rotationZ\\|\\|0\\)/);
});

test("generated 3D inline runtime is syntactically valid JavaScript", () => {
  const html = createGame3DHtml({ title: "Syntax Check" });
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, "standalone game should contain an inline runtime script");
  assert.doesNotThrow(() => new Function(script));
});
