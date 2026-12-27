import test from "node:test";
import assert from "node:assert/strict";
import { sampleGame3DRuntimeAnimationLayers, blendGame3DRuntimeFloatArrays } from "./Game3DRuntimeAnimation.js";

test("runtime animation layer sampling resolves clip timing and normalizes crossfade weights", () => {
  const mesh = { animations: [
    { name: "idle", fps: 2, frames: [new Float32Array([0]), new Float32Array([1])] },
    { name: "run", fps: 4, frames: [new Float32Array([0]), new Float32Array([1]), new Float32Array([2]), new Float32Array([3])] }
  ] };
  const layers = sampleGame3DRuntimeAnimationLayers(mesh, {
    animationLayers: [
      { clipName: "idle", weight: 1, timeOffset: 0.5 },
      { clipName: "run", weight: 3, timeScale: 0.5 }
    ]
  }, 60, 60);
  assert.equal(layers.length, 2);
  assert.equal(layers[0].frameIndex, 1);
  assert.equal(layers[1].frameIndex, 2);
  assert.equal(layers[0].weight, 0.25);
  assert.equal(layers[1].weight, 0.75);
});

test("runtime animation array blending preserves normalized weighted values", () => {
  const blended = blendGame3DRuntimeFloatArrays([
    { data: new Float32Array([0, 2, 4]), weight: 0.25 },
    { data: new Float32Array([4, 6, 8]), weight: 0.75 }
  ]);
  assert.deepEqual([...blended], [3, 5, 7]);
});

test("runtime animation blending rejects incompatible frame buffers instead of truncating them", () => {
  assert.equal(blendGame3DRuntimeFloatArrays([
    { data: new Float32Array([1, 2]), weight: 0.5 },
    { data: new Float32Array([1]), weight: 0.5 }
  ]), null);
});
