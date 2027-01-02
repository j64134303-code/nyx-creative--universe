import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STUDIO_EXECUTION_ROUTES, STUDIO_DOCUMENT_OPERATIONS, getStudioExecutionRoute, hasStudioExecutionOperation, isStudioDocumentOperation, normalizeStudioOperationDependencies, normalizeStudioOperationName, normalizeStudioOperations, prepareStudioExecutionPlan } from "../src/studios/StudioExecutionPipeline.js";
import { STUDIO_OPERATION_REGISTRY, combineBooksStudioOperations } from "../supabase/functions/nyx-core/studio-operation-registry.js";

const workspace=readFileSync(new URL("../src/studios/StudioWorkspace.jsx",import.meta.url),"utf8");
const core=readFileSync(new URL("../supabase/functions/nyx-core/index.ts",import.meta.url),"utf8");
const voiceWorkspace=readFileSync(new URL("../src/studios/VoiceProductionWorkspace.jsx",import.meta.url),"utf8");
const components=[
 ["books","BookProductionWorkspace"],["audiobooks","AudiobookProductionWorkspace"],
 ["music","BeatMakerWorkspace"],["games","GameProductionWorkspace"],["voice","VoiceProductionWorkspace"],
["audio","AudioProductionWorkspace"],
 ["animation","AnimationProductionWorkspace"],["marketing","MarketingProductionWorkspace"],
 ["comedy","ComedyProductionWorkspace"],["research","ResearchProductionWorkspace"]
];

test("fresh universal chats do not auto-restore interrupted messages from an older request",()=>{
 assert.match(workspace,/const shouldRestorePendingMessage = !\(universalMode && newProjectOnStart\)/);
 assert.match(workspace,/if \(shouldRestorePendingMessage\) \{/);
 assert.match(workspace,/Retry remains an explicit action from that original history item/);
});
test("NYX CORE planner maps genre-specific platformer operation text to the registered game executor",()=>{
 assert.match(core, /platformer\|puzzle\|rpg\|role playing\|adventure\|racing/);
 assert.match(core, /\[\/\(create\|build\|develop\|make\|prototype\).*\(game\|playable\|platformer\|puzzle\|rpg\|role playing\|adventure\|racing\|simulation\|strategy\|shooter\|runner\|sandbox\|arcade\)\/, "create_game"\]/);
});

test("Voice narrate_text planner operations normalize to the real speech executor",()=>{
 assert.equal(normalizeStudioOperationName("voice","narrate_text"),"generate_voice");
 assert.equal(normalizeStudioOperationName("voice","narrate"),"generate_voice");
 assert.equal(STUDIO_OPERATION_REGISTRY.voice.aliases.narratetext,"generate_voice");
});
test("explicit Continue can recover one saved run from the active project after reopening it",()=>{
 assert.match(workspace,/const activeCreatorBrief = \[\.\.\.messages\]\.reverse\(\)\.find\([\s\S]*?\)\?\.content\?\.trim\(\) \|\| "";/);
 assert.match(workspace,/const eligibleRunGroups = requestedRunId[\s\S]*?\? \[\.\.\.groupedRuns\.values\(\)\]\.filter\(runRows =>[\s\S]*?row\.production_run_id === requestedRunId/);
 assert.match(workspace,/prioritizeRecoverableRunsForConversation\([\s\S]*?activeConversationId,[\s\S]*?activeCreatorBrief/);
 assert.match(workspace,/allowConversationMismatch: Boolean\(requestedRunId\)/);
 assert.match(workspace,/projectRunResolution = resolveRecoverableProjectRun\(eligibleRunGroups, requestedProjectRunTitle\)/);
 assert.match(workspace,/const selectedRunRows = projectRunResolution\.status === "selected"/);
 assert.match(workspace,/allowConversationMismatch: true/);
});
test("Books write_text and writebook planner operations normalize to the real story-writing executor",()=>{
 assert.equal(normalizeStudioOperationName("books","write_text"),"write_book");
 assert.equal(normalizeStudioOperationName("books","writebook"),"write_book");
 assert.equal(normalizeStudioOperationName("books","write_story"),"write_book");
 assert.match(core,/STUDIO_OPERATION_REGISTRY/);
});

test("misassigned story-writing operations are reassigned to Books before executor validation",()=>{
 assert.ok(core.includes("function resolvePlannerOperationOwner("));
 assert.ok(core.includes('"createoutline", "developoutline", "chapteroutline", "planchapters"'));
 assert.match(core,/return \{ studioId: "books", operation: "write_book" \}/);
});
test("planner aliases normalize to real registered engines before dispatch",()=>{
 const cases=[
  ["research","search","research_web"],
  ["books","writeStory","write_book"],
  ["film","writeScreenplay","develop_script"],
  ["film","createStoryboard","create_storyboard"],
  ["film","edit_video","render_video"],
  ["voice","synthesizeSpeech","generate_voice"],
  ["voice","synthesizeVoice","generate_voice"],
  ["voice","generate_narration","generate_voice"],
  ["music","composeMusic","create_beat"],
  ["audio","generateSoundEffects","create_sound_effect"],
  ["audio","searchAudio","create_sound_effect"],
  ["audio","mixAudio","mix_audio"],
  ["audio","mix_tracks","mix_audio"],
  ["animation","animateStoryboard","create_animation"],
  ["film","renderVideo","render_video"],
  ["marketing","createCampaign","create_campaign"]
 ];
 for(const [studio,plannerName,engineName] of cases){
  assert.equal(normalizeStudioOperationName(studio,plannerName),engineName,studio+"/"+plannerName);
 }
 const normalized=normalizeStudioOperationDependencies(cases.map(([studio,plannerName])=>({studioId:studio,operation:plannerName,parameters:{},dependsOn:[]})));
 assert.deepEqual(normalized.map(item=>item.operation),cases.map(item=>item[2]));
 const audioSearch = normalizeStudioOperations([{ studioId: "audio", operation: "searchAudio", parameters: { query: "African sunrise ambience" } }]);
 assert.deepEqual(audioSearch.map(item => [item.studioId, item.operation]), [["audio", "create_sound_effect"]]);
 assert.deepEqual(normalizeStudioOperations([{ studioId: "film", operation: "saveProject" }]), []);
});
test("film qualityCheck is folded into the real render verification instead of dispatched to a missing engine",()=>{
 const jobs=normalizeStudioOperations([
  {studioId:"film",operation:"renderVideo",parameters:{outputFormat:"mp4"}},
  {studioId:"film",operation:"qualityCheck",parameters:{},dependsOn:["film"]}
 ]);
 assert.equal(jobs.length,1);
 assert.equal(jobs[0].operation,"render_video");
 assert.equal(jobs[0].parameters.qualityCheckRequested,true);
});
test("server planner validation canonicalizes the same legacy operation aliases",()=>{
 for(const name of ["normalizeNYXPlannerOperationName","STUDIO_OPERATION_REGISTRY","normalizeRegisteredStudioOperation","quality_check"]){
  assert.ok(core.includes(name),"server validator missing "+name);
 }
 const registry=readFileSync(new URL("../supabase/functions/nyx-core/studio-operation-registry.js",import.meta.url),"utf8");
 for(const alias of ["writestory","synthesizespeech","synthesizevoice","composemusic","generatesoundeffects","searchaudio","animatestoryboard"]){ assert.ok(registry.includes(alias),"shared registry missing alias "+alias); }
 assert.match(core,/const qualityCheckRequested = normalizedOperations\.some/);
 assert.match(core,/parameters\.layers = effects/);
});
test("Animation refreshes owner-verified character image URLs instead of requiring a stale signed URL",()=>{
 const assets=readFileSync(new URL("../src/studios/ProjectAssets.js",import.meta.url),"utf8");
 const animation=readFileSync(new URL("../src/studios/AnimationProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.match(assets,/export async function refreshProjectAssetSignedUrl/);
 assert.match(assets,/\.eq\("user_id", user\.id\)/);
 assert.match(assets,/createSignedUrl\(record\.storage_path, 60 \* 10\)/);
 assert.match(animation,/refreshProjectAssetSignedUrl\(asset\)/);
 assert.match(animation,/asset\.metadata\?\.identityReference===true\)/);
 assert.doesNotMatch(animation,/asset\.metadata\?\.identityReference===true&&asset\.signedUrl/);
});
test("explicit Audio recovery is authorized by planner semantic intent and uses the real executor",()=>{
 assert.match(core,/function buildDeterministicAudioFallback\(\s*context: RequestContext,\s*semanticIntent: NYXExecutionPlan\["mode"\]\s*\)/);
 assert.match(core,/const audioIsSelected = context\.studio\.id === "audio" \|\| context\.universalMode/);
 assert.match(core,/context\.studio\.id === "audio" \|\| \(context\.universalMode && parsed\.executionPlan\.leadStudio === "audio"\)/);
 assert.match(core,/buildDeterministicAudioFallback\(context, parsed\.executionPlan\.mode\)/);
 assert.match(core,/operation: "create_sound_effect"/);
 assert.match(core,/sourceRequirement: "genuine licensed recordings only"/);
});

test("research handoffs are semantic and execute inside the requesting studio project",()=>{
 const research=readFileSync(new URL("../src/studios/ResearchProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.doesNotMatch(core,/const RESEARCH_KEYWORDS/);
 assert.ok(core.includes("function detectSupportingStudios(") && core.includes("return [];"));
 assert.doesNotMatch(core,/STUDIO_KEYWORDS|getStudioMatchScore|matchedKeyword/);
 assert.ok(workspace.includes('hasStudioExecutionOperation(studioExecution, "research")'));
 assert.match(workspace,/requestingStudioId=\{studioExecution\?\.requestingStudioId \|\| studioId\}/);
 assert.match(research,/operation\.parameters\?\.importMedia===true/);
 assert.doesNotMatch(research,/explicitlyRequestsImport=.*test\(nextQuery\)/);
 assert.match(research,/studioId:effectiveRequestingStudioId/);
 assert.match(research,/confirmStudioAssetHandoff\(onProjectSaved, verifiedAsset,sourceExecutionId\)/);
 assert.match(research,/onOperationCompleted\?\.\(\{studioId:"research",operation:operation\.operation,executionId:execution\.id\}\)/);
 assert.match(workspace,/requiresExplicitCompletion: \["music", "books", "voice", "audiobooks", "research", "games"\]\.includes\(operation\.studioId\)/);
});
test("studio chat hands each structured operation to the workspace registered for its engine",()=>{
 assert.match(workspace,/const mountedExecution = \{/);
 assert.match(workspace,/setStudioExecution\(mountedExecution\)/);
 for(const [id,name] of components){
  assert.ok(workspace.includes('hasStudioExecutionOperation(studioExecution, "'+id+'")'),id+" workspace is not mounted from the shared engine registry");
  assert.match(workspace,new RegExp(name+'[\\s\\S]{0,300}execution='));
 }
});

test("Voice narration handoffs respect the endpoint limit and retry incomplete WAVs safely",()=>{
 assert.match(workspace,/parameters\.script = completeScriptText\.slice\(0, 3000\)/);
 assert.ok(voiceWorkspace.includes('screenplayFallback?.content||"").trim()'));
 assert.match(voiceWorkspace,/MAX_LONG_FORM_CHARACTERS = 9000/);
 assert.match(voiceWorkspace,/splitNarrationText\(script, 2800\)/);
 assert.match(core,/function splitNarrationText\(value: string, maxLength = 160\)/);
 assert.match(core,/setTimeout\(resolve, retryAttempt \* 900\)/);
 assert.match(core,/normalizeOrpheusWavPayload\(retryBytes\)/);
});

test("NYX CORE applies natural-language control across every studio and project workflow", () => {
 assert.match(core,/NATURAL LANGUAGE FIRST — UNIVERSAL NYX RULE/);
 assert.match(core,/Apply this rule across all twelve studios, every project type, research, editing, generation, handoffs, saving and export/);
 assert.match(core,/Never tell the creator to rewrite a request to include a trigger word/);
});

test("all twelve studios receive the universal end-to-end production execution contract",()=>{
 const engine=readFileSync(new URL("../src/studios/StudioEngine.js",import.meta.url),"utf8");
 for(const requirement of [
  "UNIVERSAL PRODUCTION EXECUTION — ALL TWELVE STUDIOS:",
  "END-TO-END OWNERSHIP",
  "STUDIO-SPECIFIC EXECUTION",
  "QUALITY AND RECOVERY",
  "HONEST COMPLETION",
  "PROJECT CONTINUITY",
  "COLLABORATION",
  "NO TECHNICAL BURDEN",
  "COST AND PERMISSIONS",
  "ADAPTIVE SCOPE"
 ]) assert.ok(engine.includes(requirement),"missing universal production rule: "+requirement);
 assert.match(engine,/const universalProductionDirective = \[/);
 assert.ok(engine.includes("${universalProductionDirective}"));
});

test("all projects use adaptive creative intake and produce a tangible first sample before scaling substantial work",()=>{
 const engine=readFileSync(new URL("../src/studios/StudioEngine.js",import.meta.url),"utf8");
 for(const requirement of [
  "CREATIVE INTAKE — EVERY PROJECT TYPE:",
  "project-specific intake question",
  "Do not show irrelevant fields",
  "FIRST SAMPLE / PROTOTYPE:",
  "A plan or production checklist is not a sample.",
  "For small, clear requests, complete the whole requested deliverable"
 ]) assert.ok(engine.includes(requirement),"missing universal project workflow rule: "+requirement);
});

test("one canonical operation registry serves every studio in planner validation and browser dispatch",()=>{
 const ids=["film","music","books","voice","games","marketing","characters","audio","animation","comedy","audiobooks","research"];
 assert.deepEqual(Object.keys(STUDIO_OPERATION_REGISTRY).sort(),ids.slice().sort());
 for(const id of ids){
  assert.deepEqual(STUDIO_EXECUTION_ROUTES[id].operations,STUDIO_OPERATION_REGISTRY[id].operations,id+" route/registry drift");
  assert.ok(STUDIO_OPERATION_REGISTRY[id].operations.length,id+" has no executable operations");
 }
 assert.match(core,/Object\.entries\(STUDIO_OPERATION_REGISTRY\)/);
 assert.ok(core.includes('from "./studio-operation-registry.js"'));
});
test("ordinary-language operation descriptions normalize across all twelve studios",()=>{
 const cases=[
  ["film","write screenplay","develop_script"],
  ["music","make song","produce_song"],
  ["books","create outline","create_outline"],
  ["voice","narrate text","generate_voice"],
  ["games","build game","create_game"],
  ["marketing","launch campaign","create_campaign"],
  ["characters","design character","generate_character"],
  ["audio","sound design","create_sound_effect"],
  ["animation","animate storyboard","create_animation"],
  ["comedy","write standup","write_standup"],
  ["audiobooks","narrate chapter","narrate_chapter"],
  ["research","investigate","research_web"]
 ];
 for(const [studio,plainLanguage,operation] of cases){
  assert.equal(normalizeStudioOperationName(studio,plainLanguage),operation,studio+" natural-language mapping");
  assert.ok(STUDIO_OPERATION_REGISTRY[studio].operations.includes(operation),studio+" mapped to an unregistered executor");
 }
 const phraseCases=[
  ["film","storyboard a short film","create_storyboard"],
  ["music","compose an instrumental","create_beat"],
  ["books","plan the chapters","create_outline"],
  ["voice","narrate this passage","generate_voice"],
  ["games","build a playable prototype","create_game"],
  ["marketing","promote my new shop","create_campaign"],
  ["characters","design a creature","generate_character"],
  ["audio","record outdoor ambience","create_sound_effect"],
  ["animation","animate this character","create_animation"],
  ["comedy","write a comedy scene","write_comedy_scene"],
  ["audiobooks","read this chapter aloud","narrate_chapter"],
  ["research","fact-check this claim","verify_facts"]
 ];
 for(const [studio,phrase,operation] of phraseCases){
  assert.equal(normalizeStudioOperationName(studio,phrase),operation,studio+" phrase intent");
 }
 assert.match(core,/NATURAL LANGUAGE FIRST — UNIVERSAL NYX RULE/);
 assert.match(core,/REGISTRY-LOCKED EXECUTION CONTRACT — MANDATORY FOR EVERY STUDIO/);
});

test("song-writing requests are routed to Song Producer, never the generic document saver",()=>{
 const producer=readFileSync(new URL("../src/studios/SongProducerWorkspace.jsx",import.meta.url),"utf8");
 assert.deepEqual(STUDIO_DOCUMENT_OPERATIONS.music,["create_document"]);
 assert.equal(isStudioDocumentOperation({studioId:"music",operation:"write_song"}),false);
 assert.equal(isStudioDocumentOperation({studioId:"music",operation:"create_lyrics"}),false);
 assert.match(workspace,/\["produce_song", "write_song", "create_lyrics"\]\.includes\(item\.operation\)/);
 assert.match(workspace,/lyrics\.trim\(\)\s*\?/);
 assert.match(workspace,/NYX has opened Music Studio.s Song Producer/);
 assert.match(workspace,/Song preferences must be confirmed before NYX writes any lyrics/);
 assert.match(workspace,/intakeRequired: !String\(lyrics \|\| ""\)\.trim\(\)/);
 assert.match(producer,/What kind of song are we making\?/);
 assert.match(producer,/What should the song be about\?/);
 assert.match(producer,/Language/);
 assert.match(producer,/Vocal direction/);
 assert.match(producer,/createSongFromBrief/);
 assert.match(producer,/shared Music Studio production queue/);
 assert.match(producer,/NYX will not spend Suno credits at this step/);
 assert.match(producer,/onCreatorRequest\(brief\)/);
 assert.doesNotMatch(producer,/runStudioRequest/);
 assert.match(workspace,/onCreatorRequest=\{brief => handleSubmit\(null, brief\)\}/);
});
test("document-only operations have an owning studio route and a real Project Files writer",()=>{
 const documentWorkspace=readFileSync(new URL("../src/studios/StudioDocumentWorkspace.jsx",import.meta.url),"utf8");
 const contracts=readFileSync(new URL("../supabase/functions/_shared/nyx-production-contract.js",import.meta.url),"utf8");
 const pipeline=readFileSync(new URL("../src/studios/StudioExecutionPipeline.js",import.meta.url),"utf8");
 for(const [studioId,operations] of Object.entries(STUDIO_DOCUMENT_OPERATIONS)){
  for(const operation of operations){
   const job={studioId,operation};
   assert.ok(getStudioExecutionRoute(job),studioId+"/"+operation+" has no execution route");
   assert.equal(getStudioExecutionRoute(job).component,"StudioDocumentWorkspace");
   assert.equal(getStudioExecutionRoute(job).executionMode,"verified-document-save");
   assert.equal(isStudioDocumentOperation(job),true);
  }
 }
 assert.match(pipeline,/export const STUDIO_DOCUMENT_OPERATIONS/);
 assert.match(documentWorkspace,/saveProjectAsset/);
 assert.match(documentWorkspace,/confirmStudioAssetHandoff/);
 assert.match(documentWorkspace,/studioExecutionId: execution\.id/);
 assert.match(documentWorkspace,/studioOperation: operation\.operation/);
 assert.match(documentWorkspace,/allPlannedOperations/);
 assert.match(documentWorkspace,/onOperationCompleted/);
 assert.match(documentWorkspace,/await onOperationCompleted\?\.\(\{ studioId, operation: operation\.operation, executionId: execution\.id \}\)/);
 assert.doesNotMatch(documentWorkspace,/if \(studioId === "music" \|\| studioId === "books"\)/);
 assert.match(documentWorkspace,/handoffAccepted === false/);
 assert.match(documentWorkspace,/No placeholder file was saved/);
 assert.match(core,/Use only these canonical studio IDs and connected executors/);
 assert.ok(STUDIO_OPERATION_REGISTRY.books.operations.includes("write_book"));
 assert.ok(STUDIO_OPERATION_REGISTRY.audiobooks.operations.includes("create_document"));
 assert.ok(core.includes("Object.entries(STUDIO_OPERATION_REGISTRY).map"));
 assert.match(contracts,/books: \{ name: "Books & Writing"/);
 assert.match(contracts,/audiobooks: \{ name: "Audiobook Production"/);
});
test("all studios persist creator uploads into their own project",()=>{
 assert.match(workspace,/if \(projectForRequest\) \{/);
 assert.match(workspace,/studioId \+ "-chat"/);
});

test("every studio exposes the same live research panel and import workflow",()=>{
 const research=readFileSync(new URL("../src/studios/ResearchProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.match(workspace,/<ResearchProductionWorkspace/);
 assert.match(workspace,/onResearchAnswer=\{async \(\{executionId,research,targetStudioId\}\) =>/);
 assert.match(workspace,/researchExecutionId: executionId/);
 assert.match(research,/handledChatAnswer\.current!==execution\.id/);
 assert.match(workspace,/<summary>\{studio\.name\} Research & Production Intelligence<\/summary>/);
 assert.match(workspace,/if \(operation\.studioId === "research"\) setResearchPanelOpen\(true\)/);
 assert.match(workspace,/<details className="nyx-universal-research" open=\{researchPanelOpen \|\| studioId === "research" \|\| Boolean\(studioExecution && hasStudioExecutionOperation\(studioExecution, "research"\)\)\}/);
 const assets=readFileSync(new URL("../src/studios/ProjectAssets.js",import.meta.url),"utf8");
 assert.match(research,/importResearchMedia/);
 assert.match(research,/verifyResearchMediaPlayback/);
 assert.match(research,/downloadUrl/);
 assert.match(research,/pdf|docx|xlsx|pptx|epub/);
 assert.match(assets,/action: "research_import_media"/);
 assert.match(core,/image, video, audio and document research imports are supported/);
 assert.match(core,/supported, verifiable document file/);
 assert.match(assets,/function verifyResearchMediaPlayback/);
});

test("Marketing executes ad-copy requests as ad copy rather than creating an unrelated calendar",()=>{
 const marketing=readFileSync(new URL("../src/studios/MarketingProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.match(marketing,/op\.operation==="write_ad_copy"/);
 assert.match(marketing,/returnedDeliverables\.map/);
 assert.match(marketing,/Actual Marketing deliverables received/);
 assert.match(marketing,/Ad copy variations/);
 assert.match(marketing,/marketing-ad-copy/);
 const chatExecution=marketing.slice(marketing.indexOf("const returnedDeliverables"),marketing.indexOf("if(!nextPosts.length"));
 assert.doesNotMatch(chatExecution,/templates\.map/);
 assert.match(core,/Do not issue arrange_music, create_melody or master_audio as completed Music jobs/);
 assert.match(core,/parameters\.arrangement=true/);
 assert.match(core,/If the creator asks to mix existing project audio, assign the concrete mix_audio operation to Audio Production/);
});
test("Character Studio image jobs execute when another studio leads the shared project",()=>{
 assert.match(workspace,/operation\?\.operation === "generate_character" && operation\?\.studioId === "characters"/);
 assert.match(workspace,/for \(const \[operationIndex, characterJob\] of plannedOperations\.entries\(\)/);
 assert.match(workspace,/characterJob\?\.operation !== "generate_character" \|\| characterJob\?\.studioId !== "characters"/);
 assert.match(workspace,/characterJobResults/);
 assert.doesNotMatch(workspace,/operation\.studioId === "animation" && \["create_animation","animate_character"\]/);
});
test("supporting studio jobs are mounted inside the active studio project",()=>{
 assert.match(workspace,/if \(!projectForRequest \|\| !characterPrompt\.trim\(\)\)/);
 assert.match(workspace,/execution=\{\{\.\.\.studioExecution, studioId: "music"\}\}/);
 assert.match(workspace,/execution=\{\{\.\.\.studioExecution, studioId: "voice"\}\}/);
 assert.match(workspace,/execution=\{studioExecution && hasStudioExecutionOperation\(studioExecution, "audio"\) \? \{\.\.\.studioExecution, studioId: "audio"\} : null\}/);
});


test("research media import uses owner-scoped RLS for asset records and service role only for private storage",()=>{
 const start=core.indexOf("async function handleResearchMediaImportRequest");
 const end=core.indexOf("\n\nexport const STUDIO_REGISTRY",start);
 const handler=core.slice(start,end);
 assert.match(handler,/await client\.from\("nyx_project_assets"\)[\s\S]{0,250}\.eq\("user_id", context\.user\.id\)/);
 assert.match(handler,/await client\.from\("nyx_project_assets"\)\.insert/);
 assert.match(handler,/admin\.storage\.from\("nyx-project-assets"\)\.upload/);
 assert.doesNotMatch(handler,/admin\.from\("nyx_project_assets"\)/);
 assert.doesNotMatch(handler,/if \(existing\)[\s\S]{0,250}if \(existing\)/);
});


test("Audio Production executes planner-assigned project mixes and persists a stereo WAV",()=>{
 const audio=readFileSync(new URL("../src/studios/AudioProductionWorkspace.jsx",import.meta.url),"utf8");
 const engine=readFileSync(new URL("../src/studios/AudioStudioEngine.js",import.meta.url),"utf8");
 assert.ok(STUDIO_EXECUTION_ROUTES.audio.operations.includes("create_sound_effect"));
 assert.ok(STUDIO_EXECUTION_ROUTES.audio.operations.includes("mix_audio"));
 assert.match(workspace,/hasStudioExecutionOperation\(studioExecution, "audio"\)/);
 assert.match(audio,/operation==="mix_audio"/);
 assert.match(audio,/listProjectAssets\(\{projectId\}\)/);
 assert.match(audio,/mixAudioTracks\(loaded/);
 assert.match(audio,/deliverableType:"multitrack-stereo-mix-wav"/);
 assert.match(engine,/export function mixAudioTracks/);
 assert.match(engine,/encodeStereoWav/);
});


test("Character Studio uses owner-scoped RLS for reference reads and generated asset records",()=>{
 const start=core.indexOf("async function handleCharacterImageGenerationRequest");
 const end=core.indexOf("async function handleResearchMediaImportRequest",start);
 const handler=core.slice(start,end);
 assert.match(handler,/await client\.from\("nyx_project_assets"\)\.select/);
 assert.match(handler,/await client\.from\("nyx_project_assets"\)\.insert/);
 assert.match(handler,/admin\.storage\.from\("nyx-project-assets"\)\.upload/);
 assert.doesNotMatch(handler,/admin\.from\("nyx_project_assets"\)/);
});


test("Animation Studio honours planner duration in the actual WebM recording and saved metadata",()=>{
 const animation=readFileSync(new URL("../src/studios/AnimationProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.match(animation,/const requestedDuration=Number\(p\.durationSeconds\|\|p\.duration\)\|\|5;if\(requestedDuration>3600\)/);
 assert.match(animation,/pendingRenderDuration\.current=nextDuration/);
 assert.match(animation,/record\(seconds\)/);
 assert.match(animation,/clipDuration\*1000/);
  assert.match(animation,/recorder\.start\(1000\)/);
 assert.match(animation,/durationSeconds:renderedDurationRef\.current/);
});


test("NYX CORE understands the expanded Music and Beat Making controls in plain language",()=>{
 assert.match(core,/For Music operations, use create_beat for beat production/);
 assert.match(core,/genre, bpm, bars, swing, key, scale, kit/);
 assert.match(core,/mood \(emotional, cinematic, uplifting, dark, soulful, energetic or dreamy\)/);
 assert.match(core,/progression \(emotional, cinematic, uplifting, dark, soulful, amapiano, classic or tension\)/);
 assert.match(core,/mastering \(clean, punch, warm, cinematic or wide\)/);
 assert.match(core,/Never create a separate Audio operation just to export Music stems/);
});
 
test("Music chat can request a real instrumental mix and separate saved stems",()=>{
 const music=readFileSync(new URL("../src/studios/BeatMakerWorkspace.jsx",import.meta.url),"utf8");
 const engine=readFileSync(new URL("../src/studios/BeatMakerEngine.js",import.meta.url),"utf8");
 assert.match(core,/parameters\.arrangement=true/);
 assert.match(music,/p\.arrangement===true/);
 assert.match(music,/generateArrangement\(\{\.\.\.next,patterns:next\.patterns\}\)/);
 assert.match(music,/deliverableType:"instrumental-arrangement-stem"/);
 assert.match(engine,/export function generateArrangement/);
 assert.match(engine,/label:"Chord pad"/);
 assert.match(engine,/label:"Melody"/);
});


test("shared project manifest gives the planner exact asset IDs for production handoffs",()=>{
 assert.match(workspace,/assetId: \$\{asset\.id\}/);
 assert.match(core,/exact saved audio assetIds/);
});


test("Animation receives the approved Character Studio identity reference from shared project assets",()=>{
 const animation=readFileSync(new URL("../src/studios/AnimationProductionWorkspace.jsx",import.meta.url),"utf8");
 const engine=readFileSync(new URL("../src/studios/AnimationStudioEngine.js",import.meta.url),"utf8");
 assert.match(workspace,/projectAssets=\{projectAssets\}/);
 assert.match(animation,/identityReference===true/);
 assert.match(animation,/characterAssetId/);
 assert.match(animation,/renderAnimationFrame\(ctx,\{preset,time:/);
 assert.match(engine,/ctx\.drawImage\(image/);
 assert.match(core,/parameters\.useCharacterReference=true/);
 assert.match(core,/parameters\.characterAssetId/);
 assert.match(core,/character-bounce/);
});


test("NYX CORE planner instruction entries remain comma-separated for Edge Function deployment",()=>{
 assert.match(core,/pass approved shared project assets\/canon between them\.",\s*"- For an end-to-end Film/);
 assert.doesNotMatch(core,/pass approved shared project assets\/canon between them\.";\s*"- For an end-to-end Film/);
});


test("Audiobook and Game plans use only operations with connected executors",()=>{
 assert.match(core,/Do not issue edit_narration as an Audiobook operation/);
 assert.match(core,/assign mix_audio to Audio Production/);
 assert.match(core,/Do not issue create_game_asset as a completed operation/);
 assert.match(core,/test_game opens the latest saved playable game for creator-led manual testing/);
 const audiobook=readFileSync(new URL("../src/studios/AudiobookProductionWorkspace.jsx",import.meta.url),"utf8");
 const game=readFileSync(new URL("../src/studios/GameProductionWorkspace.jsx",import.meta.url),"utf8");
 const audio=readFileSync(new URL("../src/studios/AudioProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.match(audiobook,/\["create_document", "narrate_chapter", "assemble_audiobook"\]/);
 assert.match(game,/\["create_document","create_game","create_level","implement_mechanics","test_game"\]/);
 assert.match(audio,/\["create_sound_effect","mix_audio"\]/);
});


test("orchestration preserves all studios with concrete operations up to the twelve-studio cap",()=>{
 const start=core.indexOf("function buildOrchestrationFromExecutionPlan(");
 const end=core.indexOf("\n\n/* -------------------------",start);
 const orchestration=core.slice(start,end);
 assert.match(orchestration,/\.slice\(0, MAX_SELECTED_STUDIOS - 1\)/);
 assert.match(orchestration,/leadStudioId,\s*\.\.\.supporting,\s*\.\.\.input\.selectedStudios/);
 assert.doesNotMatch(orchestration,/\.slice\(0, 5\)/);
 assert.match(orchestration,/Every studio with a concrete executable operation must survive orchestration/);
 assert.match(core,/rawOperations\s*\.slice\(0, 24\)/);
 assert.match(core,/Except for Film, Books, Games and Character Studio, assign at most one executable operation per studio/);
});


test("NYX structured planning recovers from provider JSON-mode rejection and output truncation",()=>{
 assert.match(core,/jsonMode\?: boolean/);
 assert.match(core,/options\.jsonMode \? \{ response_format: \{ type: "json_object" \} \} : \{\}/);
 assert.match(core,/max_tokens: Math\.max\(150, Math\.min\(4096,/);
 assert.match(core,/maxInputChars: 14_000, maxTokens: 4_096, jsonMode: true/);
 assert.match(core,/retrying without provider-enforced JSON mode/);
 assert.match(core,/jsonMode: false/);
 assert.match(core,/NYX structured OpenRouter fallback failed/);
 assert.match(core,/Groq retry after provider rate-limit window failed/);
 assert.match(core,/Use only the 12 canonical NYX studios and their exact IDs/);
 assert.match(core,/function buildCompactStudioExecutorContract\(\)/);
 assert.match(core,/buildCompactStudioExecutorContract\(\)/);
 assert.match(core,/CURRENT EXECUTION INPUT — use this exact request and orchestration/);
 assert.match(core,/Never invent workspace:\/\/ addresses, output workspace paths, task IDs, saved files, media renders or completed work/);
 assert.match(core,/No studio engines were started and no production outputs were created/);
});


test("planner recovery accepts canonical supporting studios beyond the initial lead-only selection",()=>{
 assert.match(core,/Validate against the canonical registry instead/);
 assert.match(core,/recoveredOperations\.every\(operation =>\s*Boolean\(getStudio\(operation\.studioId\)\)\s*\)/);
});

test("all-studio coverage comes from semantic planning, never a keyword-built creative fallback",()=>{
 assert.match(core,/function completeExplicitAllStudioExecutionPlan\(/);
 assert.match(core,/parsed = completeExplicitAllStudioExecutionPlan\(context, parsed\)/);
 const start=core.indexOf("function completeExplicitAllStudioExecutionPlan");
 const end=core.indexOf("async function generateNYXStructuredResponse",start);
 const helper=core.slice(start,end);
 assert.match(helper,/return parsed/);
 assert.doesNotMatch(helper,/scenePlan|create_timeline|Lead Character|asksForAllStudios|asksToCreate/);
 assert.doesNotMatch(core,/function buildDeterministicAllStudioFallback/);
});

test("planner recovery never invents creative drafts absent from the creator request",()=>{
 assert.match(core,/generated = planningResult/);
 assert.match(core,/normalizeNYXDeliverables\(/);
 assert.doesNotMatch(core,/deterministicDeliverables|NYX — Twelve Studios at Work|Lead Character/);
});

test("Audiobook Studio saves an audiobook-ready text artifact without requiring paid narration",()=>{
 const audiobook=readFileSync(new URL("../src/studios/AudiobookProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.ok(STUDIO_EXECUTION_ROUTES.audiobooks.operations.includes("create_document"));
 assert.ok(STUDIO_EXECUTION_ROUTES.audiobooks.operations.includes("narrate_chapter"));
 assert.ok(STUDIO_EXECUTION_ROUTES.audiobooks.operations.includes("assemble_audiobook"));
 assert.match(workspace,/hasStudioExecutionOperation\(studioExecution, "audiobooks"\)/);
 assert.match(audiobook,/\["create_document", "narrate_chapter", "assemble_audiobook"\]/);
 assert.match(audiobook,/deliverableType: "audiobook-ready-script"/);
 assert.match(audiobook,/Audiobook-ready narration saved to NYX Project Files/);
});


test("Film and Character engines are invoked by their dedicated execution paths",()=>{
 assert.match(workspace,/for \(const \[operationIndex, characterJob\] of plannedOperations\.entries\(\)/);
 assert.match(workspace,/characterJob\?\.operation !== "generate_character" \|\| characterJob\?\.studioId !== "characters"/);
 assert.ok(workspace.includes("generateCharacterReference("));
 assert.match(workspace, /characterCreated: characterOperationCompleted/);
 assert.match(workspace, /characterIdentityVerified: verifiedIdentity/);
 assert.ok(workspace.includes("FilmTimelineEditor"));
 assert.ok(workspace.includes("setFilmEditCommand("));
 assert.ok(core.includes("handleCharacterImageGenerationRequest"));
});

test("multi-studio collaboration is determined by semantic planning without injecting unrelated studios",()=>{
 assert.match(core,/function completeExplicitAllStudioExecutionPlan\(/);
 const start=core.indexOf("function completeExplicitAllStudioExecutionPlan");
 const end=core.indexOf("async function generateNYXStructuredResponse",start);
 const helper=core.slice(start,end);
 assert.match(helper,/return parsed/);
 assert.doesNotMatch(helper,/missingOperations|supportingStudios|fallbackDeliverables|hasFilmRenderOperation/);
});

test("saving a handoff signs only the new asset instead of re-signing the entire project on mobile", () => {
 const start = workspace.indexOf("async function handleStudioProjectAssetSaved");
 const end = workspace.indexOf("// Resume the newest interrupted production run", start);
 const handler = workspace.slice(start, end);
 assert.match(handler, /createSignedUrl\(contractAsset\.storage_path, 60 \* 10\)/);
 assert.match(handler, /refreshedAssetRecord/);
 assert.doesNotMatch(handler, /\.map\(asset => .*createSignedUrl/);
});

test("all twelve canonical studios resolve to their registered execution engine",()=>{
 const expected={
  film:["FilmTimelineEditor","FilmProceduralVisuals.js","create_timeline"],
  music:["BeatMakerWorkspace","BeatMakerEngine.js","create_beat"],
  books:["BookProductionWorkspace","BookStudioEngine.js","write_chapter"],
  voice:["VoiceProductionWorkspace","film_narration","generate_voice"],
  games:["GameProductionWorkspace","GameStudioEngine.js","create_game"],
  marketing:["MarketingProductionWorkspace","create_campaign","create_campaign"],
  characters:["CharacterCreationEngine","character_generate_image","generate_character"],
  audio:["AudioProductionWorkspace","AudioStudioEngine.js","create_sound_effect"],
  animation:["AnimationProductionWorkspace","AnimationStudioEngine.js","create_animation"],
  comedy:["ComedyProductionWorkspace","write_comedy_scene","write_comedy_scene"],
  audiobooks:["AudiobookProductionWorkspace","AudiobookStudioEngine.js","create_document"],
  research:["ResearchProductionWorkspace","research_web","research_web"]
 };
 assert.equal(Object.keys(STUDIO_EXECUTION_ROUTES).length,12);
 for(const [studio,[component,engine,operation]] of Object.entries(expected)){
  const route=STUDIO_EXECUTION_ROUTES[studio];
  assert.ok(route,studio+" has no engine route");
  assert.equal(route.component,component);
  assert.ok(route.engineModule.includes(engine),studio+" has no engine binding");
  assert.ok(getStudioExecutionRoute({studioId:studio,operation}),studio+" operation is not executable");
  assert.ok(hasStudioExecutionOperation({plan:{operations:[{studioId:studio,operation}]}},studio));
 }
 assert.equal(getStudioExecutionRoute({studioId:"music",operation:"unwired_operation"}),null);
 assert.equal(hasStudioExecutionOperation({plan:{operations:[{studioId:"music",operation:"unwired_operation"}]}}, "music"),false);
});

test("each active studio execution carries its resolved engine identity",()=>{
 assert.ok(workspace.includes("engineModule: engineRoute.engineModule, executionMode: engineRoute.executionMode"));
 assert.ok(workspace.includes("engineRoute: { component: engineRoute.component, engineModule: engineRoute.engineModule, executionMode: engineRoute.executionMode }"));
});

test("unregistered studio operations are rejected before they can hang the staged queue", async () => {
 const pipeline=readFileSync(new URL("../src/studios/StudioExecutionPipeline.js",import.meta.url),"utf8");
 const workspaceSource=readFileSync(new URL("../src/studios/StudioWorkspace.jsx",import.meta.url),"utf8");
 assert.match(pipeline,/export function getStudioExecutionRoute/);
 assert.match(workspaceSource,/const engineRoute = getStudioExecutionRoute\(sourceOperation\)/);
 assert.match(workspaceSource,/no registered execution engine for/);
 assert.match(workspaceSource,/dispatchNextStudioOperation\(\);\s*return;/);
});
test("engine diagnostics distinguish connected local renderers from missing external credentials",()=>{
 const start=core.indexOf("async function handleEngineStatusRequest");
 const end=core.indexOf("\nasync function handleNYXRequest",start);
 const handler=core.slice(start,end);
 assert.match(handler,/id: "music-generation"[\s\S]*status: "built_in_unverified"/);
 assert.match(handler,/id: "audio-production"[\s\S]*status: "built_in_unverified"/);
 assert.match(handler,/id: "animation-render"[\s\S]*status: "built_in_unverified"/);
 assert.match(handler,/id: "game-build"[\s\S]*status: "built_in_unverified"/);
  assert.match(handler,/id: "character-image-generation"[\s\S]*\.\.\.cloudflare/);
 assert.match(handler,/id: "book-production"[\s\S]*groq\.status/);
  assert.equal(handler.includes('id: "music-generation", status: "not_implemented"'), false);
});



test("multi-artifact Music and Books operations wait for every saved file before releasing downstream studios",()=>{
 const music=readFileSync(new URL("../src/studios/BeatMakerWorkspace.jsx",import.meta.url),"utf8");
 const books=readFileSync(new URL("../src/studios/BookProductionWorkspace.jsx",import.meta.url),"utf8");
 const assets=readFileSync(new URL("../src/studios/ProjectAssets.js",import.meta.url),"utf8");
 assert.match(workspace,/requiresExplicitCompletion: \["music", "books", "voice", "audiobooks", "research", "games"\]\.includes\(operation\.studioId\)/);
 assert.match(workspace,/if \(activeOperation\.requiresExplicitCompletion\) return/);
 assert.match(workspace,/onOperationCompleted=\{result => handleStudioOperationCompleted\(\{ \.\.\.result, executionId: studioExecution\?\.id \|\| null \}\)\}/);
 assert.match(music,/verifyProjectAudioAsset\(savedAsset\)/);
 assert.match(assets,/function verifyPlayableAudioUrl\(url\)/);
 assert.match(assets,/audio\.oncanplay/);
 assert.match(assets,/stored-wav-object-header-checked-and-browser-audio-decoded/);
 assert.match(music,/verifiedAssets\.length!==5/);
 assert.match(music,/for\(const savedAsset of \[mixAsset,\.\.\.stemAssets\]\)/);
 assert.match(music,/onOperationCompleted\?\.\(\{studioId:"music",operation:op\.operation,executionId:execution\.id,verifiedAudioExportSet:true/);
 assert.match(books,/await confirmStudioAssetHandoff\(onProjectSaved, manuscriptAsset, execution\.id\)/);
 assert.match(books,/await confirmStudioAssetHandoff\(onProjectSaved, epubAsset, execution\.id\)/);
 assert.match(books,/onOperationCompleted\?\.\(\{studioId:"books",operation:operation\.operation,executionId:execution\.id\}\)/);
});

test("fresh song requests do not get trapped by an unrelated active production run",()=>{
 assert.match(workspace,/const isNewSongCreationRequest =/);
 assert.match(workspace,/!isNewSongCreationRequest/);
 assert.match(workspace,/if \(isNewSongCreationRequest && \(studioExecutionQueueRef\.current \|\| activeStudioOperationRef\.current\)\)/);
 assert.match(workspace,/leadStudioId: isNewSongCreationRequest \? "music"/);
});

test("semantic continuation resumes saved Film runs instead of invoking a new planner run",()=>{
 assert.match(workspace,/const explicitResumeRequest =\s*conversationalIntent\?\.intent === "continue"/);
 assert.match(workspace,/conversationalIntent\?\.intent === "continue"/);
 assert.match(workspace,/resolveRecoverableProjectRun/);
 assert.match(workspace,/conversationId: activeConversationId/);
 assert.match(workspace,/No duplicate project or run was created/);
 assert.match(workspace,/if \(explicitResumeRequest\)/);
 assert.doesNotMatch(workspace,/shortContinuationAcknowledgement|affirmativeContinuation/);
});

test("unverified MP4 completion text cannot become a narration script",()=>{
 assert.match(workspace,/function isUsableNarrationScript\(value\)/);
 assert.match(workspace,/playback verified/);
 assert.doesNotMatch(workspace,/\) \|\| \(output\.deliverables \|\| \[\]\)\.find/);
});
test("Voice does not save a partial Orpheus response as a complete narration",()=>{
 const voice=readFileSync(new URL("../src/studios/VoiceProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.match(voice,/data\.partial\s*===\s*true/);
 assert.match(voice,/chunks\.length\s*!==\s*Number\(data\.totalSegments\)/);
});
test("Books can recover a substantive chapter from explicit chapter fields or a complete response body",()=>{
 const books=readFileSync(new URL("../src/studios/BookProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.match(books,/params\.chapterText \|\| params\.manuscriptText \|\| params\.content/);
 assert.match(books,/responseChapter\.length > 0/);
 assert.match(books,/String\(item\.content\)\.trim\(\)\.length > 0/);
});


test("Audio mixing treats every source studio as optional so any successfully generated tracks can be mixed", () => {
  const operations = normalizeStudioOperationDependencies([
    { studioId: "audio", operation: "mix_audio", dependsOn: ["music", "voice", "audio"] }
  ]);
  assert.deepEqual(operations[0].dependsOn, []);
  assert.deepEqual(operations[0].optionalDependsOn, ["music", "voice", "audio"]);
});

test("Audio mix infers missing planner IDs only from the active production run", () => {
  const audio = readFileSync(new URL("../src/studios/AudioProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(audio, /selectAudioMixSourceAssets\(sameRunAssets\)/);
  assert.match(audio, /asset\.metadata\?\.productionRunId===execution\.productionRunId/);
  assert.match(audio, /Explicit IDs remain authoritative/);
  assert.match(audio, /unrelated older recording from the wider project library/);
  assert.match(audio, /requestedIds\.size\s*\?\s*inventory\.filter/);
});

test("Audio Production accepts legacy planner effectsList and natural-language brief layers", () => {
  const audio = readFileSync(new URL("../src/studios/AudioProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(audio, /Array\.isArray\(p\.effectsList\)/);
  assert.match(audio, /p\.originalRequest/);
  assert.match(audio, /layer==="rustle"\?"leaves"/);
});


test("simple desktop-and-Android platformer requests use one responsive browser build and only the playable file enters the handoff queue", () => {
  const games = readFileSync(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(games, /const browserPlatformerRequest=explicitPlatformer/);
  assert.match(games, /const requestedTargetPlatforms=\(browserPlatformerRequest\|\|explicitBrowser2DRequest\|\|crossDeviceBrowserRequest\|\|explicit2_5DRequest\)\?\["browser"\]/);
  assert.match(games, /targetPlatforms:requestedTargetPlatforms/);
  assert.doesNotMatch(games, /for\(const asset of assets\) await confirmStudioAssetHandoff/);
  assert.match(games, /Register only the[\s\S]{0,220}primary playable build/);
});

test("Games reports every invalid or unsaved assigned operation as failed instead of leaving the queue dispatched", async () => {
  const games = readFileSync(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(games, /Games Studio did not receive a complete game concept[\s\S]{0,240}onOperationFailed/);
  assert.match(games, /Game concept could not be saved[\s\S]{0,180}onOperationFailed/);
  assert.match(games, /Game generated but could not be saved[\s\S]{0,180}onOperationFailed/);
  assert.match(games, /No project is available to save the generated game[\s\S]{0,180}onOperationFailed/);
});

test("Comedy and Audiobook accept complete assigned text when planner deliverable labels are inconsistent", async () => {
 const comedy=readFileSync(new URL("../src/studios/ComedyProductionWorkspace.jsx",import.meta.url),"utf8");
 const audiobook=readFileSync(new URL("../src/studios/AudiobookProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.match(comedy,/params\.script, params\.comedyScript, params\.sceneText, params\.content, params\.text/);
 assert.match(comedy,/usableResponse/);
 assert.match(comedy,/productionRunId: execution\.productionRunId/);
 assert.match(audiobook,/params\.narrationScript, params\.script, params\.chapterText/);
 assert.match(audiobook,/usableResponse/);
 assert.match(audiobook,/productionRunId: execution\.productionRunId/);
 assert.match(audiobook,/params\.narrationScript, params\.script, params\.chapterText, params\.manuscriptText, params\.content, params\.text/);
});

test("Film command is attached before the specialist queue starts so final render cannot be skipped by a queue race",()=>{
 const assignment=workspace.indexOf("studioExecutionQueueRef.current.filmCommand = nextFilmEditCommand");
 const dispatch=workspace.indexOf("if (studioExecutionQueueRef.current && !activeStudioOperationRef.current && !directMediaSearch)",assignment);
 assert.ok(assignment>=0 && dispatch>assignment);
 assert.match(workspace,/conversationId: queue\.conversationId \|\| null/);
});

test("provider rate limits use the independent fallback and truncated outputs are rejected",()=>{
 const fallback=core.slice(core.indexOf("function canUseFallback("),core.indexOf("const MAX_PROVIDER_INPUT_CHARS"));
 assert.match(fallback,/error\.status === 413/);
 assert.doesNotMatch(fallback,/error\.status === 429/);
 assert.match(core,/firstChoice\?\.finish_reason === "length"/);
 assert.match(core,/AI provider truncated the response at its output limit/);
 assert.match(core,/\[429, 422\]\.includes\(error\.status \?\? 0\)/);
 assert.match(core,/const groqRateLimited = groqFailure instanceof NYXProviderError && groqFailure\.status === 429/);
 assert.match(core,/canUseFallback\(groqFailure\) \|\| groqRateLimited/);
});

test("Groq TPM throttles allow at most two provider-timed retries",()=>{
 assert.match(core,/function getProviderRetryDelayMs/);
 assert.match(core,/error\.message\.match\(\/try again in\\s\+/);
 assert.match(core,/ms\|milliseconds\?/);
 assert.match(core,/unit === "ms" \|\| unit\.startsWith\("millisecond"\)/);
 assert.match(core,/unit === "m" \|\| unit\.startsWith\("minute"\)/);
 assert.match(core,/attempt <= 2/);
 assert.match(core,/getProviderRetryDelayMs\(rateLimitFailure\)/);
 assert.match(core,/await new Promise<void>\(resolve => setTimeout\(resolve, retryDelayMs\)\)/);
 assert.match(core,/NYX Groq is rate-limited; waiting for the provider retry window/);
 assert.match(core,/Never spin or retry without a provider-supplied interval/);
});

test("Film preserves dialogue awareness when Audio Studio hands off a completed stereo mix",()=>{
 const film=readFileSync(new URL("../src/studios/FilmTimelineEditor.jsx",import.meta.url),"utf8");
 assert.match(film,/isFullMix: asset\.metadata\?\.deliverableType === "multitrack-stereo-mix-wav"/);
 assert.match(film,/containsDialogue: Array\.isArray\(asset\.metadata\?\.sourceAssetIds\)/);
 assert.match(film,/\["voice", "audiobooks"\]\.includes\(source\.studio_id\)/);
 assert.match(film,/track\.type === "dialogue" \|\| track\.containsDialogue === true/);
 assert.match(film,/const dialogueWindows = effectiveAudioTracks/);
 assert.match(film,/track\.type === "music" && hasDialogueTrack && !dialogueWindows\.length && track\.isFullMix !== true/);
 assert.match(film,/const duckLevel = level \* 0\.32/);
 assert.match(film,/gain\.gain\.linearRampToValueAtTime\(duckLevel/);
});


test("Film productions automatically add Audio mixing when any Music, Voice or SFX source is assigned", () => {
  const start = workspace.indexOf("}).concat(");
  const end = workspace.indexOf(").map(item => {", start);
  const scheduling = workspace.slice(start, end);
  const film = readFileSync(new URL("../src/studios/FilmTimelineEditor.jsx", import.meta.url), "utf8");
  assert.match(film, /requiredSoundDesignTypes[\s\S]{0,160}wantsSoundEffects \? \["sfx"\] : \[\]/);
  assert.match(scheduling, /executionPlan\.operations\.some\(item => item\.studioId === "film" && \["create_timeline", "render_video", "generate_video"\]\.includes\(item\.operation\)\)/);
  assert.match(scheduling, /item\.studioId === "music" && item\.operation === "create_beat"/);
  assert.match(scheduling, /item\.studioId === "voice" && \["generate_voice", "direct_performance"\]\.includes\(item\.operation\)/);
  assert.match(scheduling, /item\.studioId === "audio" && item\.operation === "create_sound_effect"/);
  assert.match(scheduling, /!executionPlan\.operations\.some\(item => item\.studioId === "audio" && item\.operation === "mix_audio"\)/);
});


test("Audiobook is an explicit-completion studio so multi-chapter narration cannot release dependents early", () => {
 assert.match(workspace,/requiresExplicitCompletion: \["music", "books", "voice", "audiobooks", "research", "games"\]\.includes\(operation\.studioId\)/);
 assert.ok(workspace.includes("onOperationCompleted={result => handleStudioOperationCompleted"));
 const audiobook=readFileSync(new URL("../src/studios/AudiobookProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.ok(audiobook.includes("await confirmStudioAssetHandoff(onProjectSaved, asset, execution.id)"));
 assert.ok(audiobook.includes('onOperationCompleted?.({studioId:"audiobooks",operation:operation.operation,executionId:execution.id})'));
 assert.ok(audiobook.includes("await confirmStudioAssetHandoff(onProjectSaved, fullAsset, execution.id)"));
});


test("long-form Audiobook operations receive a long timeout and mobile recovery uses the same threshold", () => {
 assert.match(workspace,/operationTimeoutMs = operation\.studioId === "games" \? 1800000 : operation\.studioId === "film" \? 240000 : operation\.studioId === "audiobooks" \? 900000/);
 assert.match(workspace,/staleAfterMs = active\?\.studioId === "games" \? 1800000 : active\?\.studioId === "film" \? 240000 : active\?\.studioId === "audiobooks" \? 900000/);
});


test("Voice can recover its script from the saved Film screenplay when no Voice-tagged script is attached",()=>{
 const voice=readFileSync(new URL("../src/studios/VoiceProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.match(voice,/screenplayFallback=deliverables\.find/);
 assert.match(voice,/voiceScriptDeliverable\?\.content\|\|screenplayFallback\?\.content/);
});


test("Voice waits for its saved Project Files handoff and explicitly completes its queue operation", async () => {
 const voice=readFileSync(new URL("../src/studios/VoiceProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.match(voice,/handoffAccepted=await onProjectSaved\?\.\(asset,execution\.id\)/);
 assert.match(voice,/onOperationCompleted\?\.\(\{studioId:"voice",operation:op\.operation,executionId:execution\.id\}\)/);
 const workspace=readFileSync(new URL("../src/studios/StudioWorkspace.jsx",import.meta.url),"utf8");
 assert.match(workspace,/requiresExplicitCompletion: \["music", "books", "voice", "audiobooks", "research", "games"\]\.includes\(operation\.studioId\)/);
 assert.match(workspace,/<VoiceProductionWorkspace[\s\S]*?onOperationCompleted=\{result => handleStudioOperationCompleted/);
});


test("Audio Production sources real instrumental recordings for requested musical tones",()=>{
 const audio=readFileSync(new URL("../src/studios/AudioProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.match(audio,/p\.musicalTone===true\|\|p\.includeMusicalTone===true/);
 assert.match(audio,/layers\.push\("piano"\)/);
 assert.match(audio,/searchRealAudio\(/);
 assert.match(audio,/importResearchMedia\(/);
 assert.match(audio,/sourceKind:"authentic-licensed-recordings"/);
 assert.doesNotMatch(audio,/renderSoundDesign\(/);
 assert.doesNotMatch(audio,/generateSoundEffect\(/);
 assert.match(core,/A creator reply that selects an offered option/);
 assert.ok(core.includes("function applyAudioCreativeIntent("));
  const audioResolver=core.slice(core.indexOf("function applyAudioCreativeIntent"),core.indexOf("/* -------------------------\n   18. RUN THE COMPLETE AI RESPONSE"));
 assert.match(audioResolver,/const brief = context\.message/);
 assert.doesNotMatch(audioResolver,/context\.history/);
 assert.ok(core.includes("parameters.musicalTone = true"));
 assert.ok(core.includes("parameters.noBackgroundMusic = true"));
 assert.ok(core.includes("parsed = applyAudioCreativeIntent(context, parsed)"));
 assert.ok(audio.includes("await confirmStudioAssetHandoff(onProjectSaved, asset,execution.id)"));
 assert.ok(audio.includes('onOperationCompleted?.({studioId:"audio",operation:op.operation,executionId:execution.id})'));
});


test("Audio Studio routes broad sound categories to authentic source search and has no synthetic production fallback",()=>{
 const engine=readFileSync(new URL("../src/studios/AudioStudioEngine.js",import.meta.url),"utf8");
 const audio=readFileSync(new URL("../src/studios/AudioProductionWorkspace.jsx",import.meta.url),"utf8");
 const catalog=readFileSync(new URL("../src/studios/AudioSoundCatalog.js",import.meta.url),"utf8");
 const coreSource=readFileSync(new URL("../supabase/functions/nyx-core/index.ts",import.meta.url),"utf8");
 for(const type of ["sunrise","birds","wind","rain","thunder","ocean","water","fire","insects","horse","breathing","crowd","traffic","engine","machine","door","glass","metal","clock","alarm","laser","sci-fi","explosion","magic","wind-chimes","piano","laughter","crystal","guitar","bass","drums","strings","flute","brass","synth","applause","dog","cat","custom"]){
  assert.ok(engine.includes('id:"'+type+'"'),"missing sound family "+type);
 }
 for(const type of ["lion","elephant","owl","wolf","hyena","cow","goat","sheep","snake","eagle","chicken","pig","hippo","zebra","guitar","piano","crystal","laughter","wind","leaves","birds"]){
  assert.ok(catalog.includes('"'+type+'"'),"missing source category "+type);
 }
 assert.match(audio,/https:\/\/api\.openverse\.org\/v1\/audio\//);
 assert.match(audio,/importResearchMedia\(/);
 assert.match(audio,/sourceKind:"authentic-licensed-recordings"/);
 assert.doesNotMatch(audio,/renderSoundDesign\(/);
 assert.doesNotMatch(audio,/generateSoundEffect\(/);
 assert.match(engine,/Procedural audio generation is disabled for production/);
  const resolver=coreSource.slice(coreSource.indexOf("function applyAudioCreativeIntent"),coreSource.indexOf("/* -------------------------\n   18. RUN THE COMPLETE AI RESPONSE"));
 assert.match(resolver,/const brief = context\.message/);
 assert.doesNotMatch(resolver,/context\.history/);
 assert.match(resolver,/requestedDuration/);
 assert.match(resolver,/parameters\.durationSeconds = requestedDuration/);
 assert.match(resolver,/const layerRules: Array/);
 assert.match(resolver,/\b\(\?:crystal/);
 assert.match(resolver,/\b\(\?:tropical guitar/);
 assert.match(resolver,/parameters\.noBackgroundMusic = true/);
});

test("Audio chat delivery never substitutes a previous recording for the current request",()=>{
 const workspace=readFileSync(new URL("../src/studios/StudioWorkspace.jsx",import.meta.url),"utf8");
 const core=readFileSync(new URL("../supabase/functions/nyx-core/index.ts",import.meta.url),"utf8");
 assert.ok(workspace.includes("function getChatAudioDeliveries(projectAssets, messages, studioId)"));
 assert.match(workspace,/latestRequest\?\.createdAt \|\| latestRequest\?\.created_at/);
 assert.match(workspace,/if \(!Number\.isFinite\(requestTime\)\) return \[\]/);
 assert.match(workspace,/asset\.metadata\?\.createdFromChat !== true/);
 assert.match(workspace,/assetTime >= requestTime/);
 assert.doesNotMatch(workspace,/requestMatches\.length \? requestMatches : savedAudio/);
 assert.match(workspace,/getChatAudioDeliveries\(projectAssets, messages, studioId\)\.map\(asset/);
 assert.match(core,/ordinary local creative media[\s\S]{0,260}do not ask “shall I proceed\?”/);
 assert.match(core,/hasExplicitAudioGeneration[\s\S]{0,420}parsed\.followUpQuestion/);
 assert.match(core,/NYX is generating and saving your audio now/);
 assert.match(core,/lowerDeliverableText\.includes\("<audio"\)/);
 assert.match(core,/lowerDeliverableText\.includes\("&lt;audio"\)/);
 assert.match(core,/lowerDeliverableText\.includes\("&amp;lt;audio"\)/);
 assert.ok(core.includes('lowerDeliverableText.includes("audio controls src=")'));
 assert.match(core,/lowerDeliverableText\.includes\("project:\/\/"\)/);
 assert.match(core,/lowerDeliverableText\.includes\("workspace:\/\/"\)/);
 assert.doesNotMatch(core,/requestedStudioId === "audio"[\s\S]{0,180}lowerDeliverableText/);
 assert.match(core,/Never put HTML, JSX, Markdown code blocks, <audio> tags, project:\/\//);
});


test("NYX integrated routing answers questions directly and isolates unrelated past projects",()=>{
 const coreSource=readFileSync(new URL("../supabase/functions/nyx-core/index.ts",import.meta.url),"utf8");
 const workspaceSource=readFileSync(new URL("../src/studios/StudioWorkspace.jsx",import.meta.url),"utf8");
 const prompt=coreSource.slice(coreSource.indexOf("REQUEST SCOPE AND PROJECT ISOLATION"),coreSource.indexOf("CENTRAL INTELLIGENCE"));
 assert.match(prompt,/direct question[\s\S]*must be answered directly/);
 assert.match(prompt,/not a production command[\s\S]*must not create a work order/);
 assert.match(prompt,/Never merge assets, scripts, characters, research, audio/);
 assert.match(prompt,/explicitly opens\/returns to it[\s\S]*current request clearly depends/);
 assert.match(prompt,/read-only[\s\S]*executionPlan\.operations and production deliverables empty/);
 assert.match(workspaceSource,/a new chat starts with an isolated project instead of inheriting the last active project|createNewProject|newProject/);
 assert.match(workspaceSource,/activeProjectId/);
});


test("Audio Production receives a ten-minute execution and mobile recovery window for multi-source recording imports and mixing",()=>{
 const workspace=readFileSync(new URL("../src/studios/StudioWorkspace.jsx",import.meta.url),"utf8");
 assert.match(workspace,/operation\.studioId === "audio" \? 600000/);
 assert.match(workspace,/active\?\.studioId === "audio" \? 600000/);
});


test("Manual studio selection never invents a collaborator for a single-studio task",()=>{
 const core=readFileSync(new URL("../supabase/functions/nyx-core/index.ts",import.meta.url),"utf8");
 const mergeStart=core.indexOf("function mergeStudioSelections");
 const merge=core.slice(mergeStart,core.indexOf('if (mode === "automatic")',mergeStart));
 assert.match(merge,/if \(mode === "manual"\)[\s\S]*?for \(const studioId of creatorSelections\)/);
 assert.doesNotMatch(merge,/if \(mode === "manual"\)[\s\S]*?for \(const studioId of recommendations\)/);
 assert.match(core,/Collaboration is conditional on the actual work, never mandatory by default/);
});


test("Studio execution surfaces normalized engine failure evidence instead of hiding it behind a generic failure",()=>{
 const workspace=readFileSync(new URL("../src/studios/StudioWorkspace.jsx",import.meta.url),"utf8");
 assert.match(workspace,/normalizeStudioFailureEvidence\(/);
 assert.match(workspace,/error_message: failureEvidence\.message/);
 assert.match(workspace,/setError\(failureEvidence\.message/);
});

test("Film operations are provided by the registered Film editor, not a deterministic fallback allowlist",()=>{
 assert.equal(STUDIO_EXECUTION_ROUTES.film.component,"FilmTimelineEditor");
 for(const operation of ["develop_script","create_timeline","render_video","generate_video","edit_timeline","create_storyboard"]){
  assert.ok(STUDIO_EXECUTION_ROUTES.film.operations.includes(operation),"Film editor registry is missing "+operation);
 }
 assert.doesNotMatch(core,/const fallbackOperationAllowlist:/);
});


test("explicit resume without an active project searches saved runs before creating a project",()=>{
 assert.match(workspace,/if \(!projectForRequest && !explicitResumeRequest && !readOnlyConversationQuestion\)/);
 assert.match(workspace,/if \(explicitResumeRequest\)/);
 assert.match(workspace,/listUserProjects\(\)/);
 assert.match(workspace,/.in\("project_id", projectIds\)/);
 assert.match(workspace,/resolveRecoverableProjectRun/);
 assert.match(workspace,/No new project or production run was created/);
});

test("Film continuation with no ledger starts the first run from the saved brief in the same project",()=>{
 assert.match(workspace,/from\("nyx_conversations"\)[\s\S]{0,120}select\("project_id"\)/);
 assert.match(workspace,/const originalCreatorBrief = messages\.find/);
 assert.match(workspace,/creatorMessage = originalCreatorBrief/);
 assert.match(workspace,/finalCreatorMessage = originalCreatorBrief/);
 assert.match(workspace,/original request is saved, but its first production run was never created/);
 assert.match(workspace,/if \(!recoveredQueue\)[\s\S]{0,1200}if \(!originalCreatorBrief\)/);
});

test("direct image requests always route to the real Character Studio renderer when the planner omits its image operation",()=>{
 assert.match(workspace,/const explicitImageRequest =/);
 assert.match(workspace,/if \(!plannerNeedsClarification && explicitImageRequest && !hasCharacterImageOperation\) \{/);
 assert.match(workspace,/imageMode: "creative"/);
 assert.match(workspace,/width: 1024/);
 assert.match(workspace,/height: 576/);
 assert.match(workspace,/generateCharacterReference\(\{/);
 assert.match(workspace,/Character Studio could not verify/);
 assert.match(core,/const imageMode = body\.imageMode === "creative"/);
 assert.ok(core.includes("@cf/black-forest-labs/flux-2-klein-4b"));
 assert.match(core,/deliverableType: imageMode \? "generated-image-png"/);
});


test("Research report assignments start the live research executor and hold the queue until evidence and report handoff finish",()=>{
 const research=readFileSync(new URL("../src/studios/ResearchProductionWorkspace.jsx",import.meta.url),"utf8");
 const workspace=readFileSync(new URL("../src/studios/StudioWorkspace.jsx",import.meta.url),"utf8");
 assert.match(research,/\["research_web","search_images","search_videos","search_audio","search_documents","verify_facts","create_research_report"\]\.includes\(item\.operation\)/);
 assert.match(research,/action:"studio_research"/);
 assert.match(research,/onResearchAnswer\?\.\(\{executionId:execution\.id,research:nextResults,targetStudioId\}\)/);
 assert.match(workspace,/requiresExplicitCompletion: \["music", "books", "voice", "audiobooks", "research", "games"\]\.includes\(operation\.studioId\)/);
 assert.match(workspace,/operation\.studioId === "research" \? 180000/);
});


test("planner interprets natural language semantically without action-word triggers",()=>{
 const core=readFileSync(new URL("../supabase/functions/nyx-core/index.ts",import.meta.url),"utf8");
 assert.match(core,/Understand the meaning of the complete utterance, not a bag of trigger words/);
 assert.match(core,/speech-to-text errors, colloquial language, and mixed-language phrasing/);
 assert.match(core,/Understand negation and its scope before planning/);
 assert.match(core,/Operation identifiers are implementation details/);
 assert.match(core,/Research is a capability available inside every studio/);
 assert.match(core,/plannerIdentifiesExecutableIntent/);
 const start=core.indexOf("const plannerIdentifiesExecutableIntent =");
 const end=core.indexOf("if (",start);
 const recovery=core.slice(start,end);
 assert.doesNotMatch(recovery,/context\.message|\\b\(/);
});

test("planner language understanding is semantic rather than keyword-triggered",()=>{
 assert.match(core,/Understand the meaning of the complete utterance, not a bag of trigger words/);
 assert.match(core,/speech-to-text errors, colloquial language, and mixed-language phrasing/);
 assert.match(core,/Understand negation and its scope before planning/);
 assert.match(core,/Operation identifiers are implementation details/);
 assert.match(core,/Research is a capability available inside every studio/);
 assert.match(core,/plannerIdentifiesExecutableIntent/);
 const start=core.indexOf("const plannerIdentifiesExecutableIntent =");
 const end=core.indexOf("if (",start);
 assert.doesNotMatch(core.slice(start,end),/context\\.message/);
 const researchStart=core.indexOf("const researchIntent = plannedExecution.researchRequired === true");
 const researchEnd=core.indexOf("const researchAuthorized =",researchStart);
 assert.ok(researchStart>=0 && researchEnd>researchStart);
 assert.doesNotMatch(core.slice(researchStart,researchEnd),/context\\.message/);
});


test("semantic planner interprets ordinary paraphrases without requiring trigger words",()=>{
 const start=core.indexOf("SEMANTIC UNDERSTANDING AND ROUTING PROTOCOL");
 const end=core.indexOf("Use the project and conversation context",start);
 assert.ok(start>=0&&end>start,"semantic routing protocol is missing or misplaced");
 const protocol=core.slice(start,end);
 for(const rule of [
  /whole message as a human would/,
  /presence or absence of particular words as a gate/,
  /Infer the owning studio from the capability needed/,
  /operation name is an implementation choice/,
  /Resolve follow-ups against the active conversation and project context/,
  /safe, reversible professional defaults/,
  /semantic coverage check/,
  /Never use a keyword list/
 ]) assert.match(protocol,rule);
 assert.match(core,/Apply this rule across all twelve studios/);
 assert.match(core,/Do not require special command words, prefixes, slash commands, keywords or studio-specific syntax/);
});

test("semantic routing preserves the one-studio rule and requires executable specialist ownership",()=>{
 assert.match(core,/Collaboration is conditional on the actual work/);
 assert.match(core,/A focused task that one studio owns must be executed by that studio alone/);
 assert.match(core,/Every operation must name the studio that owns the work/);
 assert.match(core,/Each collaborator must have a concrete dependent task and executable operation/);
});


test("studio dispatch starts the owning workspace and timeout without waiting for the ledger network write",()=>{
 const dispatchStart=workspace.indexOf("async function dispatchNextStudioOperation()");
 const dispatchEnd=workspace.indexOf("async function handleStudioOperationCompleted",dispatchStart);
 const dispatch=workspace.slice(dispatchStart,dispatchEnd);
 const mount=dispatch.indexOf("const mountedExecution = {");
 const timeout=dispatch.indexOf("window.setTimeout(async () =>",mount);
 const ledger=dispatch.indexOf("void persistStudioLedger(queue, sourceOperation");
 assert.ok(mount>=0,"owning studio workspace is mounted");
 assert.ok(timeout>mount,"timeout is armed after mounting the workspace");
 assert.ok(ledger>timeout,"network-backed ledger persistence cannot gate studio startup");
 assert.match(dispatch,/setSongProducerPinnedExecution\(mountedExecution\)/);
 assert.doesNotMatch(dispatch.slice(mount,timeout),/await persistStudioLedger\(queue, sourceOperation/);
});

test("Audio fallback uses the planner's semantic intent instead of creator trigger words",()=>{
 const start=core.indexOf("function buildDeterministicAudioFallback(");
 const end=core.indexOf("function completeExplicitAllStudioExecutionPlan",start);
 const fallback=core.slice(start,end);
 assert.match(fallback,/semanticIntent: NYXExecutionPlan\["mode"\]/);
 assert.match(fallback,/semanticIntent !== "create"/);
 assert.doesNotMatch(fallback,/requestsAudio/);
 assert.match(core,/buildDeterministicAudioFallback\(context, parsed\.executionPlan\.mode\)/);
});

const studioEngine=readFileSync(new URL("../src/studios/StudioEngine.js",import.meta.url),"utf8");

test("every NYX studio receives shared natural-language understanding instructions",()=>{
 assert.match(studioEngine,/CREATOR LANGUAGE UNDERSTANDING — EVERY NYX STUDIO AND EVERY CONVERSATION/);
 assert.match(studioEngine,/Understand meaning, not wording/);
 assert.match(studioEngine,/spelling mistakes, speech-to-text errors, incomplete sentences, mixed languages/);
 assert.match(studioEngine,/relevant conversation history, the active project, approved decisions, saved work and current workflow state/);
 assert.match(studioEngine,/finish the job/);
 assert.match(studioEngine,/Understand negation and contrasts accurately/);
 assert.match(studioEngine,/without dragging in an unrelated old project/);
 assert.match(studioEngine,/\$\{creatorLanguageDirective\}/);
});

test("natural-language understanding is not limited to universal chat or one studio",()=>{
 const directiveStart=studioEngine.indexOf("const creatorLanguageDirective =");
 const directiveEnd=studioEngine.indexOf("const universalProductionDirective =",directiveStart);
 const directive=studioEngine.slice(directiveStart,directiveEnd);
 assert.ok(directiveStart>=0 && directiveEnd>directiveStart);
 assert.doesNotMatch(directive,/universalMode\s*\?/);
 assert.match(studioEngine,/\$\{creatorLanguageDirective\}/);
});


test("conversation intent is passed into every studio planner as live workflow context",()=>{
 const workspace=readFileSync(new URL("../src/studios/StudioWorkspace.jsx",import.meta.url),"utf8");
 const engine=readFileSync(new URL("../src/studios/StudioEngine.js",import.meta.url),"utf8");
 assert.match(workspace,/conversationIntent: conversationalIntent/);
 assert.match(workspace,/conversationalIntent\?\.intent === "question" && conversationalIntent\.confidence >= 0\.8/);
 assert.match(workspace,/executionPlan = executionPlan \? \{ \.\.\.executionPlan, mode: "conversation", operations: \[\] \} : null/);
 assert.match(engine,/conversationIntent = null/);
 assert.match(engine,/CURRENT CONVERSATION INTENT — INTERPRETED FROM THE CREATOR'S MESSAGE AND RECENT HISTORY/);
 assert.match(engine,/A question is read-only: answer it without creating production operations/);
});


test("Song Producer stays mounted after the specialist queue clears so Suno connection remains accessible",()=>{
 assert.match(workspace,/const \[songProducerPinnedExecution, setSongProducerPinnedExecution\] = useState\(null\)/);
 assert.match(workspace,/setSongProducerPinnedExecution\(mountedExecution\)/);
 assert.match(workspace,/if \(\["produce_song", "write_song", "create_lyrics"\]\.includes\(operation\.operation\)\)/);
 assert.match(workspace,/songProducerPinnedExecution && <section className="nyx-pinned-song-producer"/);
 assert.match(workspace,/<SongProducerWorkspace[\s\S]*?execution=\{\{\.\.\.songProducerPinnedExecution, studioId: "music"\}\}/);
 assert.match(workspace,/onClick=\{\(\) => setSongProducerPinnedExecution\(null\)\}/);
});


test("required intake blocks every deterministic media fallback before execution",()=>{
 assert.match(workspace,/if \(!plannerNeedsClarification && completeSongRequest && !hasSongProducerOperation\) \{/);
 assert.match(workspace,/if \(!plannerNeedsClarification && explicitImageRequest && !hasCharacterImageOperation\) \{/);
 assert.match(workspace,/if \(!plannerNeedsClarification && routedLeadStudioId === "film" && isExplicitFilmVideoCreationRequest\(finalCreatorMessage\)/);
 assert.match(workspace,/const explicitlyRequestedVideo = !plannerNeedsClarification &&/);
 assert.match(workspace,/if \(!plannerNeedsClarification && !plannedOperations\.length &&/);
});


test("Books planner maps outline requests to the registered outline document executor",()=>{
 assert.equal(STUDIO_OPERATION_REGISTRY.books.aliases.writestory,"write_book");
 assert.equal(STUDIO_OPERATION_REGISTRY.books.aliases.writetext,"write_book");
 assert.equal(STUDIO_OPERATION_REGISTRY.books.aliases.createoutline,"create_outline");
 assert.deepEqual(STUDIO_OPERATION_REGISTRY.books.operations,["write_book","write_chapter","create_outline","format_ebook","revise_manuscript","edit_manuscript","create_cover_brief","create_document"]);
});


test("Books save-action aliases resolve to the real manuscript-writing executor",()=>{
 for(const alias of ["saveasset","savefile","savedocument","saveasasset"]){
  assert.equal(STUDIO_OPERATION_REGISTRY.books.aliases[alias],"write_book");
 }
 const pipeline=readFileSync(new URL("../src/studios/StudioExecutionPipeline.js",import.meta.url),"utf8");
 assert.ok(pipeline.includes("STUDIO_OPERATION_REGISTRY.books.operations"));
 assert.match(core,/studioId === "books" && \["saveasset", "savefile", "savedocument", "saveasasset"\]\.includes\(compact\)/);
});

test("redundant Books save steps are removed when the manuscript writer already saves its deliverable",()=>{
  const core = readFileSync(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.match(core,/Books writing operations persist their completed manuscript through the/);
  assert.match(core,/const hasBooksWriter = operations\.some\(operation =>/);
  assert.match(core,/const isBooksSaveStep = studioId === "books" && action\.includes\("save"\)/);
  assert.match(core,/plan\.operations = operations/);
});


test("multiple Books planner actions collapse into one complete write_book workflow", () => {
 const plan = combineBooksStudioOperations([
  {studioId:"books",operation:"create_outline",parameters:{title:"A New Dawn",outline:["One","Two"]},dependsOn:[]},
  {studioId:"books",operation:"write_book",parameters:{genre:"literary fiction",characters:["Amina"]},dependsOn:["research"]},
  {studioId:"books",operation:"save_document",parameters:{format:"markdown"},dependsOn:[]},
  {studioId:"voice",operation:"generate_voice",parameters:{script:"Chapter one"},dependsOn:["books"]}
 ]);
 const books = plan.filter(item=>item.studioId==="books");
 assert.equal(books.length,1);
 assert.equal(books[0].operation,"write_book");
 assert.equal(books[0].parameters.title,"A New Dawn");
 assert.equal(books[0].parameters.genre,"literary fiction");
 assert.equal(books[0].parameters.combinedBooksWorkflow,true);
 assert.equal(books[0].parameters.requestedOperations.length,3);
 assert.deepEqual(books[0].dependsOn,["research"]);
 assert.equal(plan.find(item=>item.studioId==="voice").operation,"generate_voice");
});


test("Books combined workflow passes the actual execution-plan validator", () => {
 const prepared = prepareStudioExecutionPlan({
  mode:"create",
  leadStudio:"books",
  supportingStudios:[],
  operations:[
   {studioId:"books",operation:"create_outline",parameters:{title:"A New Dawn",outline:["One","Two"]},dependsOn:[]},
   {studioId:"books",operation:"write_book",parameters:{genre:"literary fiction",characters:["Amina"]},dependsOn:[]}
  ]
 });
 assert.equal(prepared.operations.filter(item=>item.studioId==="books").length,1);
 assert.equal(prepared.operations[0].operation,"write_book");
 assert.equal(prepared.operations[0].parameters.combinedBooksWorkflow,true);
});

test("Research reports use the Research executor while generic documents use the shared document writer", () => {
 const research = readFileSync(new URL("../src/studios/ResearchProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.ok(STUDIO_DOCUMENT_OPERATIONS.research.includes("create_document"));
 assert.ok(!STUDIO_DOCUMENT_OPERATIONS.research.includes("create_research_report"));
 assert.match(research, /"create_research_report"\]\s*\.includes\(item\.operation\)/);
 assert.doesNotMatch(research, /"create_document"\]\s*\.includes\(item\.operation\)/);
 assert.equal(getStudioExecutionRoute({ studioId: "research", operation: "create_research_report" }).component, "ResearchProductionWorkspace");
 assert.equal(getStudioExecutionRoute({ studioId: "research", operation: "create_document" }).component, "StudioDocumentWorkspace");
});

test("Book outline requests resolve to the standalone outline document operation", () => {
 assert.ok(STUDIO_OPERATION_REGISTRY.books.operations.includes("create_outline"));
 assert.equal(normalizeStudioOperationName("books","create_outline"),"create_outline");
 assert.equal(normalizeStudioOperationName("books","createoutline"),"create_outline");
 assert.equal(getStudioExecutionRoute({studioId:"books",operation:"create_outline"}).component,"StudioDocumentWorkspace");
 assert.equal(getStudioExecutionRoute({studioId:"books",operation:"create_outline"}).executionMode,"verified-document-save");
});

test("outline plus ebook formatting stays separate when no manuscript operation is requested", () => {
 const operations = combineBooksStudioOperations([
  {studioId:"books",operation:"create_outline",parameters:{title:"A New Dawn"}},
  {studioId:"books",operation:"format_ebook",parameters:{format:"epub"}}
 ]);
 assert.deepEqual(operations.map(item => item.operation), ["create_outline","format_ebook"]);
});


test("shared studio queues persist only the first runnable stage before dispatch and insert later stages on demand",()=>{
 const queueStart=workspace.indexOf("const ledgerQueue = {");
 const queueEnd=workspace.indexOf("for (const result of characterJobResults)",queueStart);
 const queueSetup=workspace.slice(queueStart,queueEnd);
 const dispatchStart=workspace.indexOf("async function dispatchNextStudioOperation()");
 const dispatchEnd=workspace.indexOf("async function handleStudioOperationCompleted",dispatchStart);
 const dispatch=workspace.slice(dispatchStart,dispatchEnd);
 assert.match(workspace,/orderedOperations\.forEach\(\(operation, index\) => \{\s*operation\.needsLedgerInsert = index > 0;/);
 assert.match(queueSetup,/snapshotLedgerExecutionId: orderedOperations\[0\]\?\.ledgerExecutionId/);
 assert.match(queueSetup,/const firstRunnableOperation = orderedOperations\[0\]/);
 assert.match(queueSetup,/persistStudioLedger\(ledgerQueue, firstRunnableOperation, \{ status: "planned" \}\)/);
 assert.doesNotMatch(queueSetup,/Promise\.all\(ledgerOperations\.map\(operation =>\s*persistStudioLedger/);
 assert.match(dispatch,/if \(sourceOperation\.needsLedgerInsert\)/);
 assert.match(dispatch,/sourceOperation\.needsLedgerInsert = false/);
 assert.match(workspace,/const snapshotOperation = \(activeQueue\.ledgerOperations \|\| \[\]\)\.find/);
 assert.doesNotMatch(workspace,/Promise\.all\(\(activeQueue\.ledgerOperations \|\| \[\]\)\.map/);
 const replanStart=workspace.indexOf("const newLedgerOperations = mergedRecovery.operations.map");
 const replanEnd=workspace.indexOf("const supersededKeys",replanStart);
 assert.match(workspace.slice(replanStart,replanEnd),/needsLedgerInsert: true/);
});


test("server planner validation permits multi-stage plans for Film, Books, Games and Character Studio", () => {
 const core=readFileSync(new URL("../supabase/functions/nyx-core/index.ts",import.meta.url),"utf8");
 assert.match(core,/!\["film",\s*"books",\s*"games",\s*"characters"\]\.includes\(studioId\)/);
 assert.match(core,/shared-workspace combiners in/);
});


test("2.5D Games binds only planner-authored asset roles to verified upstream handoffs", async () => {
 const games = readFileSync(new URL("../src/studios/GameProductionWorkspace.jsx",import.meta.url),"utf8");
 const quality = readFileSync(new URL("../src/studios/Game2_5DProductionQuality.js",import.meta.url),"utf8");
 const core = readFileSync(new URL("../supabase/functions/nyx-core/index.ts",import.meta.url),"utf8");
 assert.match(games, /preparePlannerAuthored2_5DAssets/);
 assert.match(games, /execution\?\.handoffAssetRecords/);
 assert.match(games, /characterBible\?\.assetRole/);
 assert.match(games, /gameAudioRole/);
 assert.match(games, /validateGame2_5DBlueprint/);
 assert.match(games, /validateGame2_5DProductionQuality/);
 assert.match(games, /exact saved image was not delivered/);
 assert.match(games, /exact saved sound was not delivered/);
 assert.match(core, /upstreamAssetIds/);
 assert.match(games, /never creates or edits[\s\S]*planner-authored world/);
 assert.doesNotMatch(games, /createGame2_5DSceneBlueprint/);
 assert.match(quality, /requiredWorldElements/);
 assert.doesNotMatch(quality, /lighthouse|shoreline|radio beacon/);
});

test("Audio Production saves separate NYX-planned audio roles from one operation", async () => {
 const audio = readFileSync(new URL("../src/studios/AudioProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.match(audio, /assetRequests/);
 assert.match(audio, /gameAudioRole:String\(assetRole\|\|""\)/);
 assert.match(audio, /assetRole:String\(request\.assetRole\|\|""\)/);
 assert.match(audio, /createdAssets\.push\(created\.asset\.id\)/);
});

test("2.5D live acceptance has an independent test slot",()=>{
 const workflow=readFileSync(new URL("../.github/workflows/nyx-live-chat-to-2-5d-game.yml",import.meta.url),"utf8");
 assert.match(workflow,/group: nyx-live-chat-to-2-5d-game-test/);
 assert.match(workflow,/cancel-in-progress: true/);
 assert.match(workflow,/OPENROUTER_API_KEY: \$\{\{ secrets\.OPENROUTER_API_KEY \}\}/);
});

test("planner executor validation normalizes explicit studio and action aliases but never guesses missing executors",()=>{
 assert.match(core,/function normalizePlannerOperationAliases/);
 assert.match(core,/normalizePlannerOperationAliases\(plan\);\s*normalizePlannerStudioAssignments\(plan\)/);
 assert.match(core,/operation\.studio_id/);
 assert.match(core,/operation\.action/);
 assert.match(core,/operation\.params/);
 assert.match(core,/operationKeys = Object\.keys\(operation\)/);
 assert.match(core,/normalizePlannerStudioAssignments\(plan\);[\s\S]*assertNYXPlannerConsistency\(plan\)/);
 assert.match(core,/has no connected studio executor/);
 assert.match(core,/hasPlannerAuthoredGameBlueprint/);
 assert.match(core,/studioIdObject\.id/);
 assert.match(core,/executorStudioId\.id/);
 assert.match(core,/return \{ studioId: canonicalStudio, operation: "create_game" \}/);
 assert.match(core,/modeAliases: Record<string, string>/);
 assert.match(core,/operationStudios\.size > 1 \? "handoff"/);
 assert.match(core,/operations\.length > 0 \? "create"/);
});

test("planner single-operation envelopes accept explicit leadStudio and operation fields",()=>{
 assert.match(core,/payload\.leadStudio,/);
 assert.match(core,/payload\.lead_studio,/);
 assert.match(core,/payload\.operation, payload\.operationName/);
 assert.match(core,/dependentOperations/);
 assert.match(core,/SUPPORTED_PLANNER_OPERATIONS\[owner\.studioId\]\?\.has\(owner\.operation\)/);
 assert.match(core,/The AI planner response is missing its execution plan/);
});
