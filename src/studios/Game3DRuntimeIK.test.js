import test from "node:test";
import assert from "node:assert/strict";
import { solveGame3DRuntimePaletteIK } from "./Game3DRuntimeIK.js";

const identity = () => new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
const rig = [
  { id: "root", name: "Root", parentIndex: -1, bindPosition: { x: 0, y: 0, z: 0 } },
  { id: "elbow", name: "Elbow", parentIndex: 0, bindPosition: { x: 1, y: 0, z: 0 } },
  { id: "hand", name: "Hand", parentIndex: 1, bindPosition: { x: 2, y: 0, z: 0 } }
];
const palette = () => new Float32Array([...identity(), ...identity(), ...identity()]);

test("runtime palette CCD moves a skinned hand toward a changing reachable target", () => {
  const result = solveGame3DRuntimePaletteIK(palette(), rig, ["Root", "Elbow", "Hand"], { x: 1, y: 1, z: 0 }, { iterations: 16, tolerance: 0.02 });
  assert.equal(result.ok, true);
  assert.equal(result.converged, true, JSON.stringify(result));
  assert.ok(result.error <= 0.02);
  assert.ok(result.palette.some((value, index) => value !== palette()[index]));
});

test("runtime palette CCD reports unreachable targets without corrupting matrix data", () => {
  const initial = palette();
  const result = solveGame3DRuntimePaletteIK(initial, rig, [0, 1, 2], { x: 8, y: 0, z: 0 }, { iterations: 8, tolerance: 0.001 });
  assert.equal(result.ok, true);
  assert.equal(result.converged, false);
  assert.ok([...result.palette].every(Number.isFinite));
  assert.ok(result.error > 0.001);
});

test("runtime palette CCD rejects non-hierarchical chains and mismatched palettes", () => {
  const invalidChain = solveGame3DRuntimePaletteIK(palette(), rig, [0, 2], { x: 1, y: 1, z: 0 });
  assert.equal(invalidChain.ok, false);
  assert.ok(invalidChain.errors.includes("IK_CHAIN_NOT_HIERARCHICAL"));
  const invalidPalette = solveGame3DRuntimePaletteIK(new Float32Array(16), rig, [0, 1], { x: 1, y: 1, z: 0 });
  assert.equal(invalidPalette.ok, false);
  assert.ok(invalidPalette.errors.includes("BONE_PALETTE_SIZE_MISMATCH"));
});
