import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createProceduralHumanCharacter, createProceduralSubwayEnvironment, exportProceduralGame3DAsset } from "./Game3DProceduralAssetGenerator.js";
import { inspectGame3DAsset } from "./Game3DAssetPipeline.js";

test("procedural subway generator creates a named multi-part station environment", () => {
  const station = createProceduralSubwayEnvironment();
  const meshes = station.children.filter(child => child.isMesh);
  assert.equal(station.userData.nyxAssetKind, "subway-environment");
  assert.ok(meshes.length >= 100, "station must contain a substantial authored mesh set");
  assert.ok(meshes.some(mesh => /Rail 0/.test(mesh.name)));
  assert.ok(meshes.some(mesh => /Locked emergency exit/.test(mesh.name)));
  assert.ok(meshes.some(mesh => /Entrance stair tread/.test(mesh.name)));
  assert.ok(meshes.some(mesh => /Fluorescent tube/.test(mesh.name)));
  const bounds = new THREE.Box3().setFromObject(station);
  assert.ok(bounds.getSize(new THREE.Vector3()).x > 20);
});

test("procedural human assets have human proportions, a rig and animation clips", () => {
  for (const role of ["survivor", "guard"]) {
    const character = createProceduralHumanCharacter({ role });
    const meshes = [];
    character.traverse(child => { if (child.isMesh) meshes.push(child); });
    assert.equal(character.userData.nyxAssetKind, "human-character");
    assert.equal(character.userData.nyxRole, role);
    assert.equal(character.userData.nyxRigStatus, "rigged");
    assert.equal(character.userData.animations.length, 3);
    assert.ok(meshes.length >= 25);
    assert.ok(meshes.some(mesh => mesh.name === "Human head"));
    assert.ok(meshes.some(mesh => /Upper Arm Mesh/.test(mesh.name)));
    assert.ok(meshes.some(mesh => /Boot Mesh/.test(mesh.name)));
  }
});

// Node's test runner has Blob but not the browser FileReader used by Three.js GLB export.
class NodeFileReader {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then(buffer => {
      this.result = buffer;
      const event = { target: this };
      this.onload?.(event);
      this.onloadend?.(event);
    }).catch(error => this.onerror?.(error));
  }
}
globalThis.FileReader ??= NodeFileReader;

test("procedural subway environment exports its world-space scale for runtime placement", async () => {
  const generated = await exportProceduralGame3DAsset({ kind: "subway-environment" });
  assert.equal(generated.worldScale, 14, "the 28-unit station must not collapse to a 2-unit prop after normalization.");
});

test("procedural character is exported as an inspectable GLB asset", async () => {
  const generated = await exportProceduralGame3DAsset({ kind: "human-character", role: "guard" });
  assert.ok(generated.bytes instanceof ArrayBuffer);
  assert.ok(generated.bytes.byteLength > 1000);
  assert.ok(generated.meshCount <= 32, "standalone runtime mesh limit must be respected");
  assert.equal(generated.worldScale, 1, "human characters retain normalized human scale in the runtime world.");
  const inspection = inspectGame3DAsset({
    filename: generated.filename,
    mimeType: "model/gltf-binary",
    bytes: new Uint8Array(generated.bytes)
  });
  assert.equal(inspection.ok, true, inspection.reason || "GLB inspection failed");
  assert.ok(inspection.counts.meshes > 0);
  assert.equal(inspection.features.skeletal, true);
  assert.equal(inspection.features.animated, true);
  assert.ok(inspection.skeletons[0].boneCount >= 18);
  assert.ok(inspection.skeletons[0].animatedBoneCount >= 4);
});
