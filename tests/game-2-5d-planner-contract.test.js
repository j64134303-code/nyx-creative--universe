import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ensure2_5DGameAssetDependencies } from "../src/studios/StudioExecutionPipeline.js";

test("NYX planner requires a complete versioned 2.5D scene and real asset dependencies", async () => {
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.match(core, /2\.5D \/ ISOMETRIC GAME CONTRACT/);
  for (const requirement of ["parameters.sceneBlueprint", "parameters.assetManifest", "background, far, world and foreground", "at least 10 purposeful scene objects", "generate_character", "create_sound_effect", "do not downgrade to 2D"]) {
    assert.ok(core.includes(requirement), "Planner is missing 2.5D requirement: " + requirement);
  }
});


test("2.5D planner omissions are repaired with concrete visual and audio dependencies", () => {
  const brief = "Create a playable 2.5D isometric adventure with a human explorer on a misty island, lighthouse, shoreline, rocks, trees and radio beacon.";
  const original = {
    mode: "create",
    leadStudio: "games",
    supportingStudios: [],
    operations: [{
      studioId: "games",
      operation: "create_game",
      dependsOn: [],
      parameters: { title: "Signal in the Fog", brief }
    }]
  };
  const plan = ensure2_5DGameAssetDependencies(original, brief);
  const images = plan.operations.filter(item => item.studioId === "characters" && item.operation === "generate_character");
  const audio = plan.operations.filter(item => item.studioId === "audio" && item.operation === "create_sound_effect");
  const game = plan.operations.find(item => item.studioId === "games" && item.operation === "create_game");
  assert.equal(images.length, 6);
  assert.deepEqual(images.map(item => item.parameters.assetRole), [
    "player", "feature-lighthouse", "feature-shoreline", "feature-rocks", "feature-trees", "feature-beacon"
  ]);
  assert.deepEqual(audio.map(item => item.parameters.assetRole), ["ambience", "footstep"]);
  assert.ok(game.dependsOn.includes("characters:generate_character"));
  assert.ok(game.dependsOn.includes("audio:create_sound_effect"));
  assert.equal(game.parameters.requires2_5DProductionAssets, true);
  assert.ok(plan.supportingStudios.includes("characters"));
  assert.ok(plan.supportingStudios.includes("audio"));
  assert.equal(game.parameters.sceneBlueprint, undefined);
  assert.equal(game.parameters.assetManifest, undefined);
});

test("2D requests are not given 2.5D asset dependencies", () => {
  const plan = {
    mode: "create",
    leadStudio: "games",
    operations: [{ studioId: "games", operation: "create_game", parameters: { title: "A 2D platformer" } }]
  };
  assert.equal(ensure2_5DGameAssetDependencies(plan, "Create a 2D browser platformer."), plan);
});
