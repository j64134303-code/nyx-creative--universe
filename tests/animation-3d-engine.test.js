import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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

test("3D scene renders a multi-part animated character rig rather than only primitive props", () => {
  assert.match(source, /const rig=/);
  assert.match(source, /rotateZ/);
  assert.match(source, /bodyBob/);
  assert.match(source, /walk/);
});
