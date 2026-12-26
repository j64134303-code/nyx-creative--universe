import test from "node:test";
import assert from "node:assert/strict";
import { buildRegisteredGameCreationFallback } from "../supabase/functions/nyx-core/game-creation-fallback.js";

const subwayBrief = [
  "Create Subway Escape: Night Shift as a third-person 3D horror survival game for Android and desktop browsers. The camera must follow a visible human survivor through a fully modeled subway station.",
  "Level 1 must be an abandoned underground subway station with dark tunnels, flickering fluorescent lights, platforms and railway tracks.",
  "I am a stranded night-shift worker trying to escape before the station guard catches me. I must find a hidden brass key, collect and use a service baton, survive an aggressive guard ordered to protect the emergency exit, and unlock that exit.",
  "Include a real game world, lively character animation, atmospheric subway sound effects, health and damage, collision, enemy pursuit and attacks, clear objectives, responsive touch and keyboard controls, restart, and save/resume progress.",
  "Build the playable game now. Do not substitute another title, genre, setting, generic adventure, puzzle-only demo, plan, or design document."
].join(" ");

test("explicit Game Creation requests route locally with the original brief and current contracts", () => {
  const result = buildRegisteredGameCreationFallback({
    context: { studio: { id: "games" }, message: subwayBrief, universalMode: false },
    orchestration: { leadStudio: "games", selectedStudios: ["games"] },
    productionContractVersion: 4,
    gameEngineContractVersion: 4
  });

  assert.ok(result);
  assert.equal(result.executionPlan.mode, "create");
  assert.equal(result.executionPlan.leadStudio, "games");
  assert.equal(result.executionPlan.operations.length, 1);
  const operation = result.executionPlan.operations[0];
  assert.equal(operation.studioId, "games");
  assert.equal(operation.operation, "create_game");
  assert.equal(operation.parameters.title, "Subway Escape: Night Shift");
  assert.equal(operation.parameters.brief, subwayBrief);
  assert.equal(operation.parameters.prompt, subwayBrief);
  assert.equal(operation.parameters.instructions, subwayBrief);
  assert.equal(operation.parameters.requires3D, true);
  assert.deepEqual(operation.parameters.targetPlatforms, ["browser"]);
  assert.equal(operation.parameters.gameEngineContractVersion, 4);
  assert.equal(result.productionStatus, "preparing");
  assert.deepEqual(result.deliverables, []);
  assert.doesNotMatch(result.response, /finished|completed|saved/i);
});

test("polite natural-language requests still route as explicit creation commands", () => {
  const message = "Could you create Subway Escape: Night Shift as a playable 3D horror game for desktop and Android browsers?";
  const result = buildRegisteredGameCreationFallback({
    context: { studio: { id: "games" }, message, universalMode: false },
    orchestration: { leadStudio: "games", selectedStudios: ["games"] }
  });
  assert.ok(result);
  assert.equal(result.executionPlan.operations[0].parameters.title, "Subway Escape: Night Shift");
  assert.equal(result.executionPlan.operations[0].parameters.brief, message);
});

test("universal chat only uses the local fallback when Games is the selected lead", () => {
  const context = { studio: { id: "film" }, message: subwayBrief, universalMode: true };
  assert.ok(buildRegisteredGameCreationFallback({
    context,
    orchestration: { leadStudio: "games", selectedStudios: ["games"] }
  }));
  assert.equal(buildRegisteredGameCreationFallback({
    context,
    orchestration: { leadStudio: "film", selectedStudios: ["film"] }
  }), null);
});

test("fallback does not hijack capability questions, concept-only prompts, or other studios", () => {
  const orchestration = { leadStudio: "games", selectedStudios: ["games"] };
  const base = { studio: { id: "games" }, universalMode: false };
  assert.equal(buildRegisteredGameCreationFallback({
    context: { ...base, message: "Can NYX create games?" }, orchestration
  }), null);
  assert.equal(buildRegisteredGameCreationFallback({
    context: { ...base, message: "Create a game plan for a horror adventure." }, orchestration
  }), null);
  assert.equal(buildRegisteredGameCreationFallback({
    context: { studio: { id: "film" }, message: subwayBrief, universalMode: false },
    orchestration
  }), null);
});

test("native-only targets are not silently downgraded to browser builds", () => {
  const message = "Create a playable 3D game as a native Android APK.";
  assert.equal(buildRegisteredGameCreationFallback({
    context: { studio: { id: "games" }, message, universalMode: false },
    orchestration: { leadStudio: "games", selectedStudios: ["games"] }
  }), null);
});
