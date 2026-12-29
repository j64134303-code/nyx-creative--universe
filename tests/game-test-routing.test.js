import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const game = readFileSync(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
const workspace = readFileSync(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");

test("test_game chat operation reopens the latest saved playable HTML project but does not pass on reopen", () => {
  assert.match(workspace, /hasStudioExecutionOperation\(studioExecution, "games"\)/);
  assert.ok(game.includes(`"test_game"].includes(item.operation)`));
  assert.match(game, /listProjectAssets\(\{projectId,studioId:"games"\}\)/);
  assert.match(game, /deliverableType==="playable-html5-game"/);
  assert.match(game, /loadSavedGameHtml\(savedGame\)/);
  assert.match(game, /async function loadSavedGameHtml\(asset\)/);
  assert.match(game, /refreshProjectAssetUrl\(asset\)/);
  assert.match(game, /fetch\(refreshed\.signedUrl\)/);
  assert.match(game, /setPreviewHtml\(source\);setPreview\(true\)/);
  assert.match(game, /NYX has not marked the test complete/);
  assert.match(game, /setManualTestSession\(/);
  assert.match(game, /srcDoc=\{previewHtml\|\|html\}/);
  assert.match(game, /creator-attested-manual-playthrough/);
  assert.match(game, /I played it from start to finish and it passed/);
  assert.doesNotMatch(game, /onOperationCompleted\?\.\(\{studioId:"games",operation:"test_game",executionId:execution\.id,verifiedExistingArtifact:true,verifiedAssetId:savedGame\.id\}\)/);
  assert.match(game, /onOperationFailed\?\.\(\{studioId:"games",operation:"test_game"/);
  assert.match(workspace, /function handleStudioOperationCompleted\(result\)/);
  assert.match(workspace, /function handleStudioOperationFailed\(result\)/);
});

test("test_game completion requires creator-attested evidence against the existing saved build", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  const game = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(game, /verifiedExistingArtifact:true,verifiedAssetId:asset\.id/);
  assert.match(game, /browserQaEvidence\?\.passed!==true/);
  assert.match(game, /finishedGame:true/);
  assert.match(game, /prototypeOnly:false/);
  assert.match(game, /asset\.metadata\?\.finishedGame===true/);
  assert.match(game, /asset\.metadata\?\.prototypeOnly!==true/);
  assert.match(workspace, /result\?\.verifiedExistingArtifact === true && result\?\.verifiedAssetId/);
  assert.match(workspace, /queue\.knownAssets \|\| \[\]/);
  assert.match(workspace, /validateStudioArtifact\(verifiedExistingArtifact, result\.studioId\)/);
  assert.match(workspace, /completionArtifacts\.map\(asset => asset\.id\)/);
  assert.match(workspace, /manualPlaytestEvidence: result\.manualPlaytestEvidence/);
  assert.match(workspace, /const browserQaPassed = Boolean/);
  assert.match(workspace, /finishedGame: browserQaPassed/);
  assert.match(workspace, /operation\.studioId === "games" \? 1800000/);
});

test("Games prototype-upgrade completion wording resolves to the existing create_game executor", async () => {
  const { normalizeRegisteredStudioOperation } = await import("../supabase/functions/nyx-core/studio-operation-registry.js");
  for (const phrase of [
    "upgrade_prototype_and_complete_requirement",
    "upgrade prototype and complete requirements",
    "complete_existing_prototype",
    "upgrade_incomplete_prototype"
  ]) {
    assert.equal(normalizeRegisteredStudioOperation("games", phrase), "create_game", phrase);
  }
  assert.equal(
    normalizeRegisteredStudioOperation("games", "verify_prototype_upgrade_and_complete_requirements"),
    "test_game"
  );
});


test("instruction-driven games persist and restore progress through the sandbox-safe Project Files storage bridge", () => {
  const runtime = readFileSync(new URL("../src/studios/GameInstructionRuntime.js", import.meta.url), "utf8");
  assert.match(runtime, /const STORAGE_KEY="nyx\.game\.progress\."/);
  assert.match(runtime, /NYX_GAME_STORAGE_SAVE/);
  assert.match(runtime, /NYX_GAME_STORAGE_LOAD/);
  assert.match(runtime, /NYX_GAME_STORAGE_LOADED/);
  assert.match(runtime, /event\.data\?\.type==="NYX_GAME_RESTORE_PROGRESS"/);
  assert.match(runtime, /parent\.postMessage\(\{type:"NYX_GAME_PROGRESS",payload:data\}/);
  assert.match(runtime, /storageLoaded=true/);
  assert.match(game, /NYX_GAME_STORAGE_CLEAR/);
  assert.match(game, /NYX_GAME_STORAGE_CLEARED/);
  assert.match(game, /e\.source!==gameFrameRef\.current\?\.contentWindow/);
});


test("creator-directed adventure briefs become a real island collectible-puzzle-gate loop", async () => {
  const { normalizeInstructionGameDesign, createInstructionDrivenGameHtml } = await import("../src/studios/GameInstructionRuntime.js");
  const brief = "You play as a person who gets stranded on a misty island. Find three pieces of a broken radio signal, solve a puzzle in the island environment, and open the lighthouse gate.";
  const design = normalizeInstructionGameDesign({}, brief);
  assert.deepEqual(design.entities.filter(entity => entity.kind === "item" && /radio signal fragment/i.test(entity.name)).map(entity => entity.name), [
    "Radio signal fragment 1", "Radio signal fragment 2", "Radio signal fragment 3"
  ]);
  const puzzle = design.entities.find(entity => entity.kind === "switch" && /lighthouse signal puzzle/i.test(entity.name));
  const gate = design.entities.find(entity => entity.kind === "door" && /lighthouse gate/i.test(entity.name));
  assert.deepEqual(puzzle.requiresItems, ["Radio signal fragment 1", "Radio signal fragment 2", "Radio signal fragment 3"]);
  assert.equal(puzzle.grantsItem, "Lighthouse frequency code");
  assert.equal(gate.requiresItem, "Lighthouse frequency code");
  assert.equal(design.entities.some(entity => entity.kind === "npc" && /^person$/i.test(entity.name)), false);
  assert.deepEqual(design.objectives, [
    "Find radio signal fragment 1", "Find radio signal fragment 2", "Find radio signal fragment 3",
    "Solve the lighthouse signal puzzle", "Open the lighthouse gate"
  ]);
  const html = createInstructionDrivenGameHtml({ title: "Signal in the Fog", brief, gameDesign: {}, gameInstanceId: "signal-in-the-fog-test" });
  assert.match(html, /MISTY ISLAND · LIGHTHOUSE COAST/);
  assert.match(html, /NYX_GAME_STORAGE_SAVE/);
  assert.match(html, /Lighthouse signal puzzle/);
  assert.match(html, /Lighthouse frequency code/);
  assert.match(html, /Restart/);
});


test("Games planner project-initialization steps resolve to the registered create_game executor", async () => {
  const { normalizeRegisteredStudioOperation, combineGamesStudioOperations } = await import("../supabase/functions/nyx-core/studio-operation-registry.js");
  const { getStudioExecutionRoute } = await import("../src/studios/StudioExecutionPipeline.js");
  for (const phrase of ["init_project", "initialize_project", "initialise_project", "create_project", "setup_project", "start_project", "setup_game_project", "start_game_project", "init_game", "initialize_game", "new_game", "design_game", "generate_game", "build_game", "generate_assets", "create_assets", "package_game", "export_game", "save_game", "new_project", "begin_project", "begin_new_game", "build_game_project", "generate_game_project", "create_adventure", "create_puzzle"]) {
    assert.equal(normalizeRegisteredStudioOperation("games", phrase), "create_game", phrase);
  }
  for (const phrase of ["build_world", "design_world", "generate_world", "initialize_world", "generate_level"]) {
    assert.equal(normalizeRegisteredStudioOperation("games", phrase), "create_level", phrase);
  }
  for (const phrase of ["playtest_game", "debug_game", "verify_game"]) {
    assert.equal(normalizeRegisteredStudioOperation("games", phrase), "test_game", phrase);
  }
  const normalized = [
    { studioId: "games", operation: normalizeRegisteredStudioOperation("games", "init_project"), parameters: { title: "Signal in the Fog" } },
    { studioId: "games", operation: normalizeRegisteredStudioOperation("games", "create_game"), parameters: { brief: "Build the playable adventure" } }
  ];
  const combined = combineGamesStudioOperations(normalized);
  assert.equal(combined.length, 1);
  assert.equal(combined[0].operation, "create_game");
  assert.equal(combined[0].parameters.requestedOperations.length, 2);
  assert.equal(getStudioExecutionRoute(combined[0]).component, "GameProductionWorkspace");
});
