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
  assert.match(game, /verifiedExistingArtifact:true,verifiedAssetId:manualTestSession\.assetId/);
  assert.match(workspace, /result\?\.verifiedExistingArtifact === true && result\?\.verifiedAssetId/);
  assert.match(workspace, /queue\.knownAssets \|\| \[\]/);
  assert.match(workspace, /validateStudioArtifact\(verifiedExistingArtifact, result\.studioId\)/);
  assert.match(workspace, /completionArtifacts\.map\(asset => asset\.id\)/);
  assert.match(workspace, /manualPlaytestEvidence: result\.manualPlaytestEvidence/);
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
  assert.match(runtime, /storageLoaded=true/);
  assert.match(game, /NYX_GAME_STORAGE_CLEAR/);
  assert.match(game, /NYX_GAME_STORAGE_CLEARED/);
  assert.match(game, /e\.source!==gameFrameRef\.current\?\.contentWindow/);
});
