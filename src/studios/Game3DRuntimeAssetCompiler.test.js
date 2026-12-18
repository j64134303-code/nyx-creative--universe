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
