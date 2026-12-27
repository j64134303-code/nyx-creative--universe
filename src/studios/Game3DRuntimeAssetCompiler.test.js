import test from "node:test";
import assert from "node:assert/strict";
import { applyGame3DRigWeightsToMesh } from "./Game3DRuntimeAssetCompiler.js";

test("painting selected vertices preserves imported skin weights on untouched vertices", () => {
  const attributes = {
    position: { count: 2 },
    skinIndex: { getComponent: (vertex, influence) => vertex === 1 && influence === 0 ? 0 : 0 },
    skinWeight: { getComponent: (vertex, influence) => vertex === 1 && influence === 0 ? 1 : 0 }
  };
  const geometry = {
    getAttribute: name => attributes[name] || null,
    setAttribute: (name, value) => { attributes[name] = value; }
  };
  const mesh = {
    isSkinnedMesh: true,
    name: "CharacterMesh",
    geometry,
    skeleton: {
      bones: [{ name: "Hips", updateMatrix() {} }],
      calculateInverses() {},
      update() {}
    },
    updateWorldMatrix() {}
  };
  const rig = {
    id: "creator-rig",
    meshBinding: { assetId: "character", meshIndex: 0 },
    bones: [{ id: "hips", name: "Hips" }],
    // Only vertex zero was painted in the editor.
    skinWeights: [[{ boneId: "hips", weight: 1 }]]
  };
  const result = applyGame3DRigWeightsToMesh(mesh, "character", [rig], [], 0);
  assert.equal(result.applied, true);
  assert.equal(result.mappedVertices, 1);
  assert.equal(result.preservedVertices, 1);
  assert.equal(attributes.skinWeight.getComponent(0, 0), 1);
  assert.equal(attributes.skinWeight.getComponent(1, 0), 1);
});

test("precomputed flat normals are finite, normalized, and stable per triangle", async () => {
  const { buildGame3DFlatNormals } = await import("./Game3DRuntimeAssetCompiler.js");
  const vertices = new Float32Array([0,0,0, 1,0,0, 0,1,0, 0,0,0, 0,1,0, 0,0,1]);
  const normals = buildGame3DFlatNormals(vertices);
  assert.equal(normals.length, vertices.length);
  for (let offset = 0; offset < normals.length; offset += 9) {
    const first = normals.slice(offset, offset + 3);
    assert.ok(first.every(Number.isFinite));
    assert.ok(Math.abs(Math.hypot(...first) - 1) < 1e-6);
    for (let vertex = 1; vertex < 3; vertex++) {
      assert.deepEqual([...normals.slice(offset + vertex * 3, offset + vertex * 3 + 3)], [...first]);
    }
  }
});
