import test from "node:test";
import assert from "node:assert/strict";
import { createProceduralSubwayEnvironment, createProceduralHumanCharacter } from "../src/studios/Game3DProceduralAssetGenerator.js";

function collectNames(root) {
  const names = [];
  root.traverse(object => { if (object.name) names.push(object.name); });
  return names;
}

test("procedural subway production world contains connected station, ticket hall, lift, tunnels, train and service route", () => {
  const world = createProceduralSubwayEnvironment();
  const names = collectNames(world);
  for (const required of [
    "Platform surface",
    "Entrance stair tread 0",
    "Ticket hall floor",
    "Ticket turnstile body 0",
    "Elevator shaft left",
    "Elevator car floor",
    "East tunnel floor",
    "East tunnel rail",
    "Abandoned train carriage body",
    "Train passenger window 0",
    "Maintenance walkway",
    "West service corridor floor",
    "Staff maintenance door"
  ]) assert.ok(names.includes(required), "missing subway production feature: " + required);
  assert.ok(world.userData.nyxMeshCount >= 100, "the station should be a substantial authored environment, not a handful of placeholder blocks");
});

test("procedural horror doll is a rigged animated character asset with distinct visual details", () => {
  const doll = createProceduralHumanCharacter({ role: "doll" });
  const names = collectNames(doll);
  assert.equal(doll.userData.nyxRigStatus, "rigged");
  assert.equal(doll.userData.nyxRole, "doll");
  assert.ok(doll.userData.animations.some(clip => clip.name === "idle"));
  assert.ok(doll.userData.animations.some(clip => clip.name === "walk"));
  assert.ok(names.includes("Porcelain doll dress"));
  assert.ok(names.includes("Doll hair bow"));
  assert.ok(names.includes("Doll stitched mouth"));
  assert.ok(names.includes("Doll red glass eye"));
  assert.ok(names.includes("Human head"));
});
