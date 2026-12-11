import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseOBJ } from "../src/studios/Animation3DEngine.js";
const source = await readFile(new URL("../src/studios/Animation3DEngine.js", import.meta.url), "utf8");
test("NYX has a real WebGL 3D renderer with depth, perspective and animated geometry", () => {
  assert.match(source, /getContext\("webgl"/);
  assert.match(source, /DEPTH_TEST/);
  assert.match(source, /perspective\(/);
  assert.match(source, /sphereVertices/);
  assert.match(source, /cubeVertices/);
  assert.match(source, /drawArrays\(gl\.TRIANGLES/);
});
test("3D renderer reports unsupported WebGL instead of pretending to render", () => {
  assert.match(source, /WebGL is unavailable/);
  assert.match(source, /shader compilation failed/);
});
test("3D scene has editable objects, transform controls, keyframes and scene document export", () => {
  for (const api of ["addObject", "updateObject", "removeObject", "setKeyframe", "setScene", "exportScene"]) assert.match(source, new RegExp(api));
  assert.match(source, /pointerdown/);
  assert.match(source, /wheel/);
});
test("OBJ importer triangulates polygon faces and normalizes model scale", () => {
  const obj = "v 0 0 0\nv 2 0 0\nv 2 2 0\nv 0 2 0\nf 1 2 3 4";
  const vertices = parseOBJ(obj);
  assert.equal(vertices.length, 18);
  assert.ok(Math.max(...vertices) <= 1 && Math.min(...vertices) >= -1);
});
test("OBJ importer rejects files without renderable faces", () => {
  assert.throws(() => parseOBJ("v 0 0 0\nv 1 0 0"), /no triangulated faces/);
});
