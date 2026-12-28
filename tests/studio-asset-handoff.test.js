import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("cross-studio handoffs resolve voice scripts from complete written deliverables", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /completeScriptDeliverable/);
  assert.match(workspace, /parameters\.script = completeScriptText/);
  assert.match(workspace, /\|\| \/\^asset:/);
  assert.match(workspace, /savedAssetInventory/);
});

test("Audio Studio uses explicit IDs or same-run audio only, never unrelated project recordings", async () => {
  const audio = await read("../src/studios/AudioProductionWorkspace.jsx");
  assert.match(audio, /const rawRequestedIds=Array\.isArray\(p\.assetIds\)/);
  assert.match(audio, /selectAudioMixSourceAssets\(sameRunAssets\)/);
  assert.match(audio, /sameRunAssets=execution\.productionRunId/);
  assert.match(audio, /requestedIds\.has\(asset\.id\)/);
  assert.doesNotMatch(audio, /selectAudioMixSourceAssets\(inventory\)/);
});

test("chat-generated Comedy scripts are saved as project assets", async () => {
  const comedy = await read("../src/studios/ComedyProductionWorkspace.jsx");
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(comedy, /saveProjectAsset/);
  assert.match(comedy, /deliverableType: "comedy-script"/);
  assert.match(comedy, /confirmStudioAssetHandoff\(onProjectSaved, asset, execution\.id\)/);
  assert.match(workspace, /ComedyProductionWorkspace[\s\S]*?onProjectSaved=\{handleStudioProjectAssetSaved\}/);
});

test("specialist studios execute one at a time and Film waits for confirmed saved assets", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /function dispatchNextStudioOperation\(\)/);
  assert.match(workspace, /activeStudioOperationRef\.current = \{ executionId, ledgerExecutionId: operation\.ledgerExecutionId, studioId: operation\.studioId/);
  assert.match(workspace, /function handleStudioProjectAssetSaved\(asset, sourceExecutionId = null\)/);
  assert.match(workspace, /createSignedUrl\(contractAsset\.storage_path, 60 \* 10\)/);
  const assetSaveStart = workspace.indexOf("async function handleStudioProjectAssetSaved");
  const recoveryStart = workspace.indexOf("// Resume the newest interrupted production run", assetSaveStart);
  const assetSaveHandler = workspace.slice(assetSaveStart, recoveryStart);
  assert.match(assetSaveHandler, /createSignedUrl\(contractAsset\.storage_path, 60 \* 10\)/);
  assert.doesNotMatch(assetSaveHandler, /\.map\(asset => .*createSignedUrl/);
  assert.match(workspace, /dispatchNextStudioOperation\(\)/);
  assert.match(workspace, /studioExecutionQueueRef\.current\.filmCommand = nextFilmEditCommand/);
  assert.match(workspace, /if \(queue\.filmCommand\) \{/);
  assert.match(workspace, /generatedVisualAssets\.map\(asset => asset\.id\)/);
  assert.match(workspace, /audioAssetIds/);
  assert.match(workspace, /Independent stages will continue; dependent stages and Film export will be held/);
  assert.match(workspace, /onProjectSaved=\{handleStudioProjectAssetSaved\}/);
});

test("dependent Audio and Animation operations receive saved upstream asset IDs", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /completedAudioIds/);
  assert.match(workspace, /parameters\.assetIds = \[\.\.\.new Set/);
  assert.match(workspace, /characterAsset\.id/);
  assert.match(workspace, /asset\.metadata\?\.identityReference === true/);
});

import { confirmStudioAssetHandoff } from "../src/studios/StudioAssetHandoff.js";


test("Games preserves an explicit platformer request from the user brief or planner context", async () => {
  const games = await read("../src/studios/GameProductionWorkspace.jsx");
  assert.match(games, /const platformerRoutingContext=\[creatorBrief,JSON\.stringify\(p\),JSON\.stringify\(execution\.plan\|\|\{\}\)\]\.join\(" "\)/);
  assert.match(games, /const explicitPlatformer=\/\\b\(platformer\|platform game\|2d platform\|platform jumper\|side\.\?scrolling\)\\b\/i\.test\(platformerRoutingContext\)/);
  assert.match(games, /genres:explicitPlatformer\?\["platformer"\]:\(p\.genres\|\|p\.genre\)/);
  assert.match(games, /gameMode:explicitPlatformer\?"platformer":\(GAME_MODES\.some\(item=>item\.id===String\(p\.gameMode\|\|p\.mode\|\|""\)&&String\(p\.gameMode\|\|p\.mode\|\|""\)!=="custom"\)\?\(p\.gameMode\|\|p\.mode\):undefined\)/);
  assert.doesNotMatch(games, /simpleBrowserPlatformer/);
  assert.doesNotMatch(games, /creatorDirected2DBrowser/);
  assert.match(games, /creatorDirected:true/);
  assert.match(games, /assessGameBuildPreflight\(projectSpec\)/);
  assert.match(games, /browserQaEvidence\?\.passed!==true/);
  assert.match(games, /completedFromStartToFinish:true/);
  assert.doesNotMatch(games, /if\(!finalBuildAssessment\.professionalReady\|\|finalBuildAssessment\.templateFallbackAllowed!==false\)/);
  assert.doesNotMatch(games, /buildAssessment\.browser2DStarterAvailable=true/);
  assert.doesNotMatch(games, /buildAssessment\.requiresEngineAdapter=false/);
});

test("Games keeps one production operation open while all of its deliverables are registered", async () => {
  const workspace = await read("../src/studios/StudioWorkspace.jsx");
  assert.match(workspace, /requiresExplicitCompletion: \["music", "books", "voice", "audiobooks", "research", "games"\]\.includes\(operation\.studioId\)/);
  assert.match(workspace, /if \(activeOperation\.requiresExplicitCompletion\) return true/);
});

test("verified studio asset handoff preserves asset and execution identity", async () => {
  const asset = { id: "asset-1" };
  let received;
  const result = await confirmStudioAssetHandoff(async (...args) => { received = args; return true; }, asset, "run-1");
  assert.equal(result, asset);
  assert.deepEqual(received, [asset, "run-1"]);
});

test("rejected Project Files handoff cannot be reported as studio completion", async () => {
  await assert.rejects(
    () => confirmStudioAssetHandoff(async () => false, { id: "asset-2" }, "run-2"),
    /could not register it in Project Files/
  );
});

test("missing optional handoff callback does not break standalone file export", async () => {
  const asset = { id: "asset-3" };
  assert.equal(await confirmStudioAssetHandoff(undefined, asset), asset);
});
