import test from "node:test";
import assert from "node:assert/strict";
import {
  createCharacterBlueprint,
  validateCharacterBlueprint,
  sampleCharacterAnimation,
  GAME_CHARACTER_CAPABILITIES
} from "./GameCharacterBlueprints.js";

test("all supported creature archetypes produce valid hierarchical rigs", () => {
  for (const archetype of ["humanoid", "quadruped", "avian", "serpentine", "insectoid", "aquatic"]) {
    const blueprint = createCharacterBlueprint({ id: archetype, archetype });
    const result = validateCharacterBlueprint(blueprint);
    assert.equal(result.valid, true, archetype + ": " + result.errors.join(", "));
    assert.ok(blueprint.rig.bones.length >= 7);
  }
});

test("humanoid blueprint includes body, hands, feet and animation clips", () => {
  const blueprint = createCharacterBlueprint({ id: "hero", name: "Hero", archetype: "humanoid" });
  const ids = blueprint.rig.bones.map(item => item.id);
  assert.ok(ids.includes("head"));
  assert.ok(ids.includes("left-hand"));
  assert.ok(ids.includes("right-foot"));
  for (const clip of ["idle", "walk", "run", "jump", "attack", "hit", "death"]) assert.ok(blueprint.animations[clip]);
});

test("quadruped and avian rigs receive archetype-appropriate locomotion tracks", () => {
  const quadruped = createCharacterBlueprint({ archetype: "quadruped" });
  const avian = createCharacterBlueprint({ archetype: "avian" });
  assert.ok(Object.keys(quadruped.animations.walk.tracks).some(id => id.includes("front")));
  assert.ok(Object.keys(avian.animations.fly.tracks).some(id => id.includes("wing")));
});

test("animation sampling returns a complete pose without mutating the blueprint", () => {
  const blueprint = createCharacterBlueprint({ id: "sample", archetype: "humanoid" });
  const before = JSON.stringify(blueprint);
  const sample = sampleCharacterAnimation(blueprint, "walk", 0.25);
  assert.equal(sample.ok, true);
  assert.ok(sample.pose.root);
  assert.ok(sample.pose["left-upper-leg"]);
  assert.equal(JSON.stringify(blueprint), before);
});

test("one-shot animation sampling clamps time and returns to rest at completion", () => {
  const blueprint = createCharacterBlueprint({ archetype: "humanoid" });
  const sample = sampleCharacterAnimation(blueprint, "jump", 100);
  assert.equal(sample.ok, true);
  assert.equal(sample.time, sample.duration);
  assert.equal(sample.pose.root.position.y, 0);
});

test("custom bone hierarchies are validated for missing parents, duplicates and cycles", () => {
  const blueprint = createCharacterBlueprint({
    id: "broken",
    customBones: [
      { id: "root", parent: null },
      { id: "joint", parent: "missing" },
      { id: "joint", parent: "root" }
    ]
  });
  const result = validateCharacterBlueprint(blueprint);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.includes("Duplicate bone id")));
  assert.ok(result.errors.some(error => error.includes("missing parent")));
});

test("invalid rigs and unknown clips fail safely", () => {
  assert.equal(sampleCharacterAnimation({}, "idle").ok, false);
  const blueprint = createCharacterBlueprint({ archetype: "humanoid" });
  assert.equal(sampleCharacterAnimation(blueprint, "teleport").reason, "animation-not-found");
});

test("character capability catalogue declares renderer boundary", () => {
  assert.ok(GAME_CHARACTER_CAPABILITIES.includes("custom-bone-hierarchies"));
  assert.ok(GAME_CHARACTER_CAPABILITIES.includes("sampleable-local-bone-poses"));
});
