import test from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { combineGamesStudioOperations, normalizeRegisteredStudioOperation } from "../supabase/functions/nyx-core/studio-operation-registry.js";

test("Games Studio folds game, level and mechanics stages into one workspace operation", () => {
  const input = [
    { studioId: "games", operation: "create_document", parameters: { concept: "Subway escape concept and level brief" }, dependsOn: [] },
    { studioId: "games", operation: "create_level", parameters: { title: "Wrong planner title", levelTitle: "Night Shift", environment: "abandoned subway" }, dependsOn: [] },
    { studioId: "games", operation: "create_game", parameters: { title: "Subway Escape: Night Shift", brief: "Build a playable 2D horror game." }, dependsOn: [] },
    { studioId: "games", operation: "implement_mechanics", parameters: { mechanics: ["combat", "health", "key and exit"] }, dependsOn: ["games:create_level"] },
    { studioId: "games", operation: "test_game", parameters: { manualPlaytest: true }, dependsOn: ["games:create_game"] },
    { studioId: "audio", operation: "create_sound_effect", parameters: { layers: ["tunnel ambience"] }, dependsOn: [] }
  ];

  const result = combineGamesStudioOperations(input);
  assert.equal(result.filter(item => item.studioId === "games").length, 2);
  const concept = result.find(item => item.operation === "create_document");
  const game = result.find(item => item.operation === "create_game");
  assert.ok(concept, "the written concept must retain its own document executor");
  assert.equal(game.operation, "create_game");
  assert.equal(game.parameters.title, "Subway Escape: Night Shift");
  assert.equal(game.parameters.levelTitle, "Night Shift");
  assert.deepEqual(game.parameters.mechanics, ["combat", "health", "key and exit"]);
  assert.equal(game.parameters.combinedGameWorkflow, true);
  assert.deepEqual(game.parameters.requestedOperations.map(item => item.operation), [
    "create_level", "create_game", "implement_mechanics", "test_game"
  ]);
  assert.equal(game.parameters.requestedOperations[3].parameters.manualPlaytest, true);
  assert.deepEqual(game.dependsOn, []);
  assert.equal(result.find(item => item.studioId === "audio").operation, "create_sound_effect");
});

test("Games Studio combines build and manual test stages without losing their order", () => {
  const input = [
    { studioId: "games", operation: "create_game", parameters: { title: "Subway Escape" } },
    { studioId: "games", operation: "test_game", parameters: { productionRunId: "existing-run" } }
  ];
  const result = combineGamesStudioOperations(input);
  assert.deepEqual(result.map(item => item.operation), ["create_game"]);
  assert.deepEqual(result[0].parameters.requestedOperations.map(item => item.operation), ["create_game", "test_game"]);
  assert.equal(result[0].parameters.requestedOperations[1].parameters.productionRunId, "existing-run");
});

test("a standalone saved-game test remains a test operation", () => {
  const input = [
    { studioId: "games", operation: "test_game", parameters: { productionRunId: "existing-run" } }
  ];
  const result = combineGamesStudioOperations(input);
  assert.deepEqual(result.map(item => item.operation), ["test_game"]);
});


test("primary create_game settings win conflicts while supporting stage settings are retained", () => {
  const result = combineGamesStudioOperations([
    { studioId: "games", operation: "create_level", parameters: { title: "Wrong title", environment: "abandoned subway" } },
    { studioId: "games", operation: "create_game", parameters: { title: "Subway Escape: Night Shift", brief: "Original creator brief" }, replaces: "games:create_level" }
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].parameters.title, "Subway Escape: Night Shift");
  assert.equal(result[0].parameters.environment, "abandoned subway");
  assert.equal(result[0].replaces, "games:create_level");
});


test("combined Game Studio creation waits for its requested manual playtest before completing", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /const requiresManualPlaytest=op\.operation==="create_game" \|\|/);
  assert.match(workspace, /completionOperation:op\.operation/);
  assert.match(workspace, /operation:manualTestSession\.completionOperation\|\|"test_game"/);
  assert.match(workspace, /onOperationFailed\?\.\(\{studioId:"games",operation:manualTestSession\.completionOperation\|\|"test_game"/);
  assert.match(workspace, /required manual playtest/);
  assert.match(workspace, /setPendingGameBuild\(/);
  assert.match(workspace, /browserQaEvidence\?\.passed!==true/);
  assert.match(workspace, /await saveGameSupportFiles/);
  assert.match(workspace, /finishedGame:true/);
  assert.doesNotMatch(workspace, /loadSavedGameHtml\(prototypeAsset\)/);
});


test("Games planner verification and resume wording resolves to the real test_game executor", async () => {
  const { normalizeRegisteredStudioOperation } = await import("../supabase/functions/nyx-core/studio-operation-registry.js");
  for (const phrase of ["verify_and_re_ume", "verify_and_resume", "verify and resume", "verify_gameplay"]) {
    assert.equal(normalizeRegisteredStudioOperation("games", phrase), "test_game", phrase);
  }
});


test("Games recovery planner wording, including malformed held-stage labels, resolves to create_game", async () => {
  const { normalizeRegisteredStudioOperation } = await import("../supabase/functions/nyx-core/studio-operation-registry.js");
  for (const phrase of ["recover_held__tage_", "recover held stages", "resume interrupted stages", "recover_incomplete_game", "continue_production", "continue production", "continue existing game"]) {
    assert.equal(normalizeRegisteredStudioOperation("games", phrase), "create_game", phrase);
  }
  for (const phrase of ["verify_and_re_ume", "verify_and_resume", "verify gameplay", "playtest_game"]) {
    assert.equal(normalizeRegisteredStudioOperation("games", phrase), "test_game", phrase);
  }
});


test("planner dependencies normalize omitted, string and structured references consistently", async () => {
  const { normalizePlannerDependencies } = await import("../supabase/functions/nyx-core/studio-operation-registry.js");
  assert.deepEqual(normalizePlannerDependencies(undefined), []);
  assert.deepEqual(normalizePlannerDependencies(null), []);
  assert.deepEqual(normalizePlannerDependencies(" music:create_beat "), ["music:create_beat"]);
  assert.deepEqual(normalizePlannerDependencies(["music:create_beat", "music:create_beat"]), ["music:create_beat"]);
  assert.deepEqual(normalizePlannerDependencies([
    { studioId: "games", operation: "continue_production" },
    { operationId: "operation-123" }
  ]), ["games:create_game", "operation-123"]);
});

test("planner dependencies reject malformed references with a precise diagnostic", async () => {
  const { normalizePlannerDependencies } = await import("../supabase/functions/nyx-core/studio-operation-registry.js");
  assert.throws(
    () => normalizePlannerDependencies([null]),
    /dependency 1 must be a non-empty string or a structured studio\/operation reference/
  );
  assert.throws(
    () => normalizePlannerDependencies([42]),
    /dependency 1 must be a non-empty string or a structured studio\/operation reference/
  );
});


test("novel combined 2D genres preserve their brief but block generic starter substitution", async () => {
  const { createGameProjectSpec, assessGameBuildRequirements } = await import("../src/studios/GameCreationArchitecture.js");
  const spec = createGameProjectSpec({
    title: "Signal in the Fog",
    brief: "A small adventure puzzle game for phone and computer. Explore a misty island, collect three radio signal fragments and unlock the lighthouse gate.",
    genre: "adventure-puzzle",
    gameMode: "custom",
    targetPlatforms: ["browser"]
  });
  const assessment = assessGameBuildRequirements(spec);
  assert.equal(spec.gameMode, "custom");
  assert.equal(assessment.professionalReady, false);
  assert.equal(assessment.templateFallbackAllowed, false);
  assert.ok(assessment.genreProductionBlockers.length > 0);
});

test("every new create_game operation requires a manual playtest even when the planner omits test_game", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /const requiresManualPlaytest=op\.operation==="create_game" \|\|/);
  assert.match(workspace, /requestedOperations\.some\(item=>String\(item\?\.operation\|\|""\)\.toLowerCase\(\)==="test_game"\)/);
  assert.match(workspace, /coreMechanics:p\.coreMechanics\|\|p\.mechanics/);
  assert.match(workspace, /mechanics:p\.coreMechanics\|\|p\.mechanics\|\|p\.features/);
  assert.match(workspace, /objectives:p\.objectives\|\|p\.missions\|\|p\.coreObjectives/);
});


test("Game Creation preserves explicit titles and the original chat brief through project initialization", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /resolveCreatorGameBrief\(execution,p,next\.instructions\)/);
  assert.match(workspace, /p\.projectTitle/);
  assert.match(workspace, /called\|titled/);
  assert.match(workspace, /briefTitle&&\(!p\.title[\s\S]{0,250}my nyx game/i);
});


test("Games concept and outline planner stages resolve to the real create_game executor", () => {
  for (const phrase of [
    "outline_concept", "outline concept", "game_concept", "concept_game",
    "design_concept", "develop_concept", "plan_game", "game_outline",
    "create_game_concept"
  ]) {
    assert.equal(normalizeRegisteredStudioOperation("games", phrase), "create_game", phrase);
  }
});

test("a planner outline_concept stage is folded into the actual Games production work order", () => {
  const outlineOperation = normalizeRegisteredStudioOperation("games", "outline_concept");
  const input = [
    {
      studioId: "games",
      operation: outlineOperation,
      parameters: {
        concept: "Subway Escape: Night Shift",
        originalBrief: "Create a fully playable 2D horror survival game with a guard, baton, key and locked exit."
      },
      dependsOn: []
    },
    {
      studioId: "games",
      operation: "create_game",
      parameters: {
        title: "Subway Escape: Night Shift",
        brief: "Create a fully playable 2D horror survival game."
      },
      dependsOn: ["games:outline_concept"]
    },
    {
      studioId: "games",
      operation: "create_level",
      parameters: { levelTitle: "Abandoned Subway Station" },
      dependsOn: []
    },
    {
      studioId: "games",
      operation: "implement_mechanics",
      parameters: { mechanics: ["guard AI", "combat", "health", "key and exit"] },
      dependsOn: []
    }
  ];
  const result = combineGamesStudioOperations(input);
  assert.equal(result.length, 1);
  assert.equal(result[0].operation, "create_game");
  assert.equal(result[0].parameters.combinedGameWorkflow, true);
  assert.equal(result[0].parameters.concept, "Subway Escape: Night Shift");
  assert.equal(result[0].parameters.originalBrief.includes("baton"), true);
  assert.deepEqual(result[0].parameters.requestedOperations.map(item => item.operation), [
    "create_game", "create_game", "create_level", "implement_mechanics"
  ]);
  assert.deepEqual(result[0].dependsOn, []);
});
