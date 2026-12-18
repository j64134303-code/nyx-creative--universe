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

test("generated 3D inline runtime is syntactically valid JavaScript", () => {
  const html = createGame3DHtml({ title: "Syntax Check" });
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, "standalone game should contain an inline runtime script");
  assert.doesNotThrow(() => new Function(script));
});
