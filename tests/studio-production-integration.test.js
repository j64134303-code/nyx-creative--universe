import test from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { STUDIO_EXECUTION_ROUTES, getStudioExecutionRoute, selectStudioHandoffAssets, normalizeStudioOperationDependencies, orderStudioOperations, selectAudioMixSourceAssets, prepareStudioExecutionPlan } from "../src/studios/StudioExecutionPipeline.js";
import { STUDIO_OPERATION_REGISTRY } from "../supabase/functions/nyx-core/studio-operation-registry.js";
import { createStudioWorkerAssignment } from "../src/studios/StudioWorkerRuntime.js";
const expected=["film","music","books","voice","games","marketing","characters","audio","animation","comedy","audiobooks","research"];
import { enforceStudioIntakeGate } from "../src/studios/StudioIntakeGate.js";
test("a clarification blocks every production operation until the creator answers", () => {
 const gated = enforceStudioIntakeGate({mode:"create",clarification:"Which visual style should the film use?",operations:[{studioId:"film",operation:"render_video",parameters:{}}]});
 assert.equal(gated.required,true); assert.equal(gated.plan.mode,"clarification"); assert.deepEqual(gated.operations,[]);
});
test("a clear creative brief passes through to the real studio executor", () => {
 const operations=[{studioId:"books",operation:"write_book",parameters:{genre:"mystery"}}];
 const gated=enforceStudioIntakeGate({mode:"create",clarification:null,operations});
 assert.equal(gated.required,false); assert.deepEqual(gated.operations,operations);
});

test("every registered studio operation creates a worker assignment with a verified project-save contract",()=>{
 for(const [studioId,entry] of Object.entries(STUDIO_OPERATION_REGISTRY)){
  for(const operation of entry.operations){
   const assignment=createStudioWorkerAssignment({
    operation:{studioId,operation,parameters:{creatorBrief:"Natural-language integration test request."}},
    executionId:"registry-test-"+studioId+"-"+operation,
    productionRunId:"registry-test-run"
   });
   assert.equal(assignment.studioId,studioId);
   assert.equal(assignment.operation,operation);
   assert.equal(assignment.outputContract.mustSaveToProject,true,studioId+"/"+operation);
   const isVerificationOnlyGameStage=studioId==="games"&&["create_game","test_game"].includes(operation);
   assert.equal(assignment.outputContract.mustBeHandoffReady,!isVerificationOnlyGameStage,studioId+"/"+operation);
   if(isVerificationOnlyGameStage) assert.equal(assignment.outputContract.prototypeMayBeSavedForVerification,true,studioId+"/"+operation);
  }
 }
});
test("all twelve studios have a mounted execution route and at least one operation",()=>{
 assert.deepEqual(Object.keys(STUDIO_EXECUTION_ROUTES).sort(),expected.slice().sort());
 for(const id of expected){const route=STUDIO_EXECUTION_ROUTES[id];assert.ok(route.component,id+" component");assert.ok(route.engineModule,id+" engine");assert.ok(route.operations.length,id+" operations");assert.equal(getStudioExecutionRoute({studioId:id,operation:route.operations[0]}),route);}
});
test("only quality-cleared upstream assets can cross a studio handoff",()=>{
 const operation={studioId:"film",operation:"create_timeline",dependsOn:["music","research","characters"]};
 const assets=[
  {id:"music-ok",studio_id:"music",metadata:{handoffReady:true,qualityStatus:"verified"}},
  {id:"research-only",studio_id:"research",metadata:{handoffReady:true,qualityStatus:"reference_only"}},
  {id:"character-blocked",studio_id:"characters",metadata:{handoffReady:false,qualityStatus:"verified"}},
  {id:"other-studio",studio_id:"games",metadata:{handoffReady:true,qualityStatus:"verified"}}
 ];
 assert.deepEqual(selectStudioHandoffAssets(operation,assets).map(x=>x.id),["music-ok"]);
});


test("Audio mix automatically receives available Music, Voice and sound-effect producers without failure-coupling",()=>{
 const operations=normalizeStudioOperationDependencies([
  {studioId:"audio",operation:"mix_audio",dependsOn:[]},
  {studioId:"audio",operation:"create_sound_effect"},
  {studioId:"music",operation:"create_beat"},
  {studioId:"voice",operation:"generate_voice"}
 ]);
 const mix=operations.find(item=>item.studioId==="audio"&&item.operation==="mix_audio");
 assert.deepEqual(mix.dependsOn,[]);
 assert.deepEqual(mix.optionalDependsOn,["music:create_beat","voice:generate_voice","audio:create_sound_effect"]);
 const ordered=orderStudioOperations(operations,["voice","music","audio"]);
 assert.deepEqual(ordered.map(item=>item.studioId+":"+item.operation),[
  "voice:generate_voice","music:create_beat","audio:create_sound_effect","audio:mix_audio"
 ]);
});

test("Audio mix prefers the Music master and avoids mixing duplicate stems or previous mixes",()=>{
 const assets=[
  {id:"music-master",studio_id:"music",asset_type:"audio",metadata:{deliverableType:"instrumental-arrangement-mix-wav",handoffReady:true,qualityStatus:"verified"}},
  {id:"music-stem",studio_id:"music",asset_type:"audio",metadata:{deliverableType:"instrumental-arrangement-stem",handoffReady:true,qualityStatus:"verified"}},
  {id:"voice",studio_id:"voice",asset_type:"audio",metadata:{deliverableType:"voice-performance-wav",handoffReady:true,qualityStatus:"verified"}},
  {id:"sfx",studio_id:"audio",asset_type:"audio",metadata:{deliverableType:"generated-sound-effect",handoffReady:true,qualityStatus:"verified"}},
  {id:"old-mix",studio_id:"audio",asset_type:"audio",metadata:{deliverableType:"multitrack-stereo-mix-wav"}},
  {id:"reference",studio_id:"music",asset_type:"audio",metadata:{deliverableType:"generated-beat-wav",qualityStatus:"reference_only"}}
 ];
 assert.deepEqual(selectAudioMixSourceAssets(assets).map(item=>item.id),["music-master","voice","sfx"]);
});

test("specialist queue can hand off to Film without an undeclared document-preview variable",async()=>{
 const {readFile}=await import("node:fs/promises");
 const workspace=await readFile(new URL("../src/studios/StudioWorkspace.jsx",import.meta.url),"utf8");
 assert.doesNotMatch(workspace,/documentPreviewIds/);
 assert.match(workspace,/setFilmEditCommand\(\{/);
});

test("Research is optional enrichment for every studio except Film media import",()=>{
 const studios=["film","music","books","voice","games","marketing","characters","audio","animation","comedy","audiobooks"];
 const operations=normalizeStudioOperationDependencies(studios.map(studioId=>({
  studioId,
  operation:studioId==="film"?"create_timeline":"create_document",
  dependsOn:["research"]
 })).concat([{studioId:"film",operation:"import_media",dependsOn:["research"]}]));
 for(const studioId of studios){
  const operation=operations.find(item=>item.studioId===studioId);
  assert.deepEqual(operation.dependsOn,[],studioId+" must not be blocked by Research");
  assert.deepEqual(operation.optionalDependsOn,["research"],studioId+" may receive Research assets when available");
 }
 const filmImport=operations.find(item=>item.studioId==="film"&&item.operation==="import_media");
 assert.deepEqual(filmImport.dependsOn,["research"]);
});


import { shouldRequireCreatorSampleReview, createCreatorSampleReview } from "../src/studios/StudioReviewCheckpoint.js";

test("substantial multi-stage projects require a first-sample review",()=>{
 assert.equal(shouldRequireCreatorSampleReview({operations:[{studioId:"books"},{studioId:"voice"}],brief:"Create a story"}),true);
 assert.equal(shouldRequireCreatorSampleReview({operations:[{studioId:"games",operation:"create_game"}],brief:"Build an open-world survival game"}),true);
 assert.equal(shouldRequireCreatorSampleReview({operations:[{studioId:"music",operation:"create_beat"}],brief:"Make a short beat"}),false);
});

test("creator review checkpoint only accepts a saved artifact tied to a run and studio operation",()=>{
 assert.equal(createCreatorSampleReview({runId:"run-1",operation:{studioId:"music",operation:"produce_song"},artifact:{id:"asset-1"}}).status,"awaiting_creator_review");
 assert.equal(createCreatorSampleReview({runId:"run-1",operation:{studioId:"music"},artifact:{}}),null);
});


test("universal production queue pauses after its first verified sample until creator review",async()=>{
 const {readFile}=await import("node:fs/promises");
 const workspace=await readFile(new URL("../src/studios/StudioWorkspace.jsx",import.meta.url),"utf8");
 assert.match(workspace,/if \(!queue \|\| queue\.awaitingCreatorReview\) return;/);
 assert.match(workspace,/shouldKeepActiveStudioOperation\(activeStudioOperationRef\.current, queue\)/);
 assert.match(workspace,/queue\.awaitingCreatorReview = true;/);
 assert.match(workspace,/handleCreatorSampleReview\("approve"\)/);
 assert.match(workspace,/handleCreatorSampleReview\("revise", creatorSampleFeedback\)/);
 assert.match(workspace,/creatorFeedback: revision/);
});

test("handoffs reject stale verified flags when artifact validation or quality status is incomplete",()=>{
 const operation={studioId:"film",operation:"create_timeline",dependsOn:["music"]};
 const assets=[
  {id:"valid",studio_id:"music",metadata:{handoffReady:true,qualityStatus:"verified",artifactValidation:{valid:true}}},
  {id:"needs-review",studio_id:"music",metadata:{handoffReady:true,qualityStatus:"needs_review"}},
  {id:"invalid-contract",studio_id:"music",metadata:{handoffReady:true,qualityStatus:"verified",artifactValidation:{valid:false}}},
  {id:"legacy-unverified",studio_id:"music",metadata:{handoffReady:true}}
 ];
 assert.deepEqual(selectStudioHandoffAssets(operation,assets).map(item=>item.id),["valid"]);
});

test("Audio mixer excludes assets without a current verified handoff contract",()=>{
 const assets=[
  {id:"verified",studio_id:"music",asset_type:"audio",metadata:{deliverableType:"generated-beat-wav",handoffReady:true,qualityStatus:"verified"}},
  {id:"needs-review",studio_id:"music",asset_type:"audio",metadata:{deliverableType:"generated-beat-wav",handoffReady:true,qualityStatus:"needs_review"}},
  {id:"missing-contract",studio_id:"music",asset_type:"audio",metadata:{deliverableType:"generated-beat-wav",handoffReady:true}}
 ];
 assert.deepEqual(selectAudioMixSourceAssets(assets).map(item=>item.id),["verified"]);
});

test("every saved audio and video artifact is reopened from private Project Files before handoff", async () => {
 const assets = await readFile(new URL("../src/studios/ProjectAssets.js", import.meta.url), "utf8");
 assert.match(assets, /stored-project-file-browser-decoded/);
 assert.match(assets, /verifyPlayableAudioUrl\(signed\.signedUrl\)/);
 assert.match(assets, /verifyPlayableVideoUrl\(signed\.signedUrl\)/);
 assert.match(assets, /qualityStatus: "failed"/);
 assert.match(assets, /handoffReady: false/);
});

test("new productions never inherit previous-run assets unless the creator explicitly selected them", () => {
 const operation = { studioId:"audio", operation:"mix_audio", dependsOn:["music"], parameters:{ assetIds:["explicit-old"] } };
 const assets = [
  { id:"old-implicit", studio_id:"music", metadata:{ productionRunId:"previous-run", handoffReady:true, qualityStatus:"verified" } },
  { id:"current-run", studio_id:"music", metadata:{ productionRunId:"current-run", handoffReady:true, qualityStatus:"verified" } },
  { id:"explicit-old", studio_id:"music", metadata:{ productionRunId:"previous-run", handoffReady:true, qualityStatus:"verified" } }
 ];
 const result = selectStudioHandoffAssets(operation, assets, { productionRunId:"current-run", currentRunAssetIds:[] });
 assert.deepEqual(result.map(asset => asset.id), ["current-run", "explicit-old"]);
});

test("an explicitly selected saved asset can be handed off even when no automatic studio dependency exists", () => {
 const operation = { studioId:"film", operation:"create_timeline", dependsOn:[], parameters:{ referenceAssetIds:["chosen-image"] } };
 const assets = [
  { id:"chosen-image", studio_id:"characters", metadata:{ productionRunId:"previous-run", handoffReady:true, qualityStatus:"verified" } },
  { id:"unselected-image", studio_id:"characters", metadata:{ productionRunId:"previous-run", handoffReady:true, qualityStatus:"verified" } }
 ];
 assert.deepEqual(selectStudioHandoffAssets(operation, assets, { productionRunId:"current-run" }).map(asset => asset.id), ["chosen-image"]);
});

test("automatic character references are restricted to verified matching identities or explicit IDs", async () => {
 const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace, /explicitCharacterReferenceIds/);
 assert.match(workspace, /requestedCharacterNames/);
 assert.match(workspace, /requestedCharacterNames\.has\(String\(asset\.metadata\?\.characterName/);
 assert.match(workspace, /currentRunAssetIds\.has\(asset\?\.id\)/);
 assert.match(workspace, /productionRunId: queue\.id, currentRunAssetIds/);
 assert.match(workspace, /explicitlyReferencedCharacterAssetIds/);
 assert.match(workspace, /requestedCharacterName/);
 assert.match(workspace, /verifiedCharacterAssets\.find\(asset => requestedCharacterName/);
 assert.match(workspace, /verifiedCharacterAssets\.length === 1/);
 assert.match(workspace, /verifiedExplicitCharacterAssetIds/);
 assert.match(workspace, /characterAssetIds: \[\.\.\.new Set\(/);
 assert.match(workspace, /\.\.\.\(queue\.characterAssetIds \|\| \[\]\)/);
});

test("character animation requires a same-run Character Studio identity operation unless an approved asset is explicit", () => {
 const operations = [
  { studioId:"characters", operation:"generate_character", parameters:{ characterName:"Mara", characterBible:{name:"Mara",visualDescription:"A red-haired mechanic"} } },
  { studioId:"animation", operation:"create_animation", parameters:{ requiresCharacterAnimation:true, characterName:"Mara" } }
 ];
 const normalized = normalizeStudioOperationDependencies(operations);
 const animation = normalized.find(operation => operation.studioId === "animation");
 assert.ok(animation.dependsOn.includes("characters:generate_character"));
 const ordered = orderStudioOperations(normalized);
 assert.equal(ordered[0].studioId, "characters");
 assert.throws(() => normalizeStudioOperationDependencies([
  { studioId:"animation", operation:"create_animation", parameters:{ requiresCharacterAnimation:true, characterName:"Mara" } }
 ]), /verified identity reference/);
 const explicitlySelected = normalizeStudioOperationDependencies([
  { studioId:"animation", operation:"create_animation", parameters:{ requiresCharacterAnimation:true, referenceAssetIds:["approved-character-id"] } }
 ]);
 assert.deepEqual(explicitlySelected[0].dependsOn, []);
});

test("one studio can execute multiple distinct stages in the same shared production run", () => {
 const audioPlan = prepareStudioExecutionPlan({
  mode:"create", leadStudio:"audio", supportingStudios:[],
  operations:[
   { studioId:"audio", operation:"create_sound_effect", parameters:{ soundPrompt:"subway train brakes" } },
   { studioId:"audio", operation:"mix_audio", parameters:{ mixBrief:"subway atmosphere" }, dependsOn:["audio:create_sound_effect"] }
  ]
 });
 assert.equal(audioPlan.preflight.operationCount, 2);
 assert.deepEqual(audioPlan.orderedOperations.map(operation => operation.operation), ["create_sound_effect", "mix_audio"]);

 const animationPlan = prepareStudioExecutionPlan({
  mode:"create", leadStudio:"animation", supportingStudios:[],
  operations:[
   { studioId:"animation", operation:"create_animation", parameters:{ sceneId:"scene-1", shotId:"shot-1" } },
   { studioId:"animation", operation:"create_animation", parameters:{ sceneId:"scene-2", shotId:"shot-2" } }
  ]
 });
 assert.equal(animationPlan.preflight.operationCount, 2);
 assert.deepEqual(animationPlan.orderedOperations.map(operation => operation.parameters.sceneId), ["scene-1", "scene-2"]);
});

test("repeated same-type stages require distinct scene or character identity", () => {
 assert.throws(() => prepareStudioExecutionPlan({
  mode:"create", leadStudio:"animation", supportingStudios:[],
  operations:[
   { studioId:"animation", operation:"create_animation", parameters:{ sceneId:"scene-1" } },
   { studioId:"animation", operation:"create_animation", parameters:{ sceneId:"scene-1" } }
  ]
 }), /duplicate work/);
 const characterPlan = prepareStudioExecutionPlan({
  mode:"create", leadStudio:"characters", supportingStudios:[],
  operations:[
   { studioId:"characters", operation:"generate_character", parameters:{ characterName:"Mara", prompt:"red-haired mechanic" } },
   { studioId:"characters", operation:"generate_character", parameters:{ characterName:"Dara", prompt:"subway guard" } }
  ]
 });
 assert.equal(characterPlan.preflight.operationCount, 2);
});

test("StudioWorkspace executes and persists every planned Character identity job", async () => {
 const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace, /for \(const \[operationIndex, characterJob\] of plannedOperations\.entries\(\)/);
 assert.match(workspace, /characterJobResults\s*\.filter\(result => result\.characterCreated !== true\)/);
 assert.match(workspace, /for \(const result of characterJobResults\)/);
 assert.match(workspace, /ledgerOperations\[result\.operationIndex\]/);
});

test("completion artifacts and failure callbacks are bound to the exact active stage ID", async () => {
 const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace, /asset\.metadata\?\.studioExecutionId === active\.executionId/);
 assert.match(workspace, /!result\?\.executionId \|\| active\.executionId !== result\.executionId/);
});
