import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createProceduralHumanCharacter, createProceduralSubwayEnvironment } from "./Game3DProceduralAssetGenerator.js";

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

test("procedural human assets have human proportions and honest unrigged status", () => {
  for (const role of ["survivor", "guard"]) {
    const character = createProceduralHumanCharacter({ role });
    const meshes = character.children.filter(child => child.isMesh);
    assert.equal(character.userData.nyxAssetKind, "human-character");
    assert.equal(character.userData.nyxRole, role);
    assert.equal(character.userData.nyxRigStatus, "unrigged");
    assert.ok(meshes.length >= 25);
    assert.ok(meshes.some(mesh => mesh.name === "Human head"));
    assert.ok(meshes.some(mesh => mesh.name === "Upper arm"));
    assert.ok(meshes.some(mesh => mesh.name === "Boot"));
  }
});
