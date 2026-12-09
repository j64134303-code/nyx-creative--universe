import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workspace=readFileSync(new URL("../src/studios/StudioWorkspace.jsx",import.meta.url),"utf8");
const core=readFileSync(new URL("../supabase/functions/nyx-core/index.ts",import.meta.url),"utf8");
const components=[
 ["books","BookProductionWorkspace"],["audiobooks","AudiobookProductionWorkspace"],
 ["music","BeatMakerWorkspace"],["games","GameProductionWorkspace"],["voice","VoiceProductionWorkspace"],
["audio","AudioProductionWorkspace"],
 ["animation","AnimationProductionWorkspace"],["marketing","MarketingProductionWorkspace"]
];

test("research handoffs are semantic and execute inside the requesting studio project",()=>{
 const research=readFileSync(new URL("../src/studios/ResearchProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.doesNotMatch(core,/const RESEARCH_KEYWORDS/);
 assert.match(core,/function detectResearchRequest\(_message: string\): boolean \{\s*return false;/);
 assert.match(workspace,/execution=\{studioExecution \? \{ \.\.\.studioExecution, studioId: "research" \} : null\}/);
 assert.match(workspace,/requestingStudioId=\{studioId\}/);
 assert.match(research,/operation\.parameters\?\.importMedia === true/);
 assert.doesNotMatch(research,/explicitlyRequestsImport=.*test\(nextQuery\)/);
 assert.match(research,/studioId:requestingStudioId/);
});
test("studio chat hands its structured execution plan to every production workspace",()=>{
 assert.match(workspace,/setStudioExecution\(\{/);
 for(const [id,name] of components){
  assert.match(workspace,new RegExp('studioExecution && \\(studioExecution\\.plan\\?\\.operations \\|\\| \\[\\]\\)\\.some\\(operation => operation\\.studioId === "'+id+'"'));
  assert.match(workspace,new RegExp(name+'[\\s\\S]{0,220}execution=\\{\\{\\.\\.\\.studioExecution, studioId: "'+id+'"\\}\\}'));
 }
});

test("planner defines natural-language operations for every non-Film production studio",()=>{
 for(const operation of ["create_beat","write_book","write_chapter","narrate_chapter","generate_voice","create_game","create_campaign","generate_character","create_sound_effect","create_animation","write_sketch","research_web"]){
  assert.ok(core.includes(operation),"missing operation "+operation);
 }
 assert.match(core,/Do not require special command words, prefixes, slash commands, keywords or studio-specific syntax/);
});

test("all studios persist creator uploads into their own project",()=>{
 assert.match(workspace,/if \(projectForRequest\) \{/);
 assert.match(workspace,/studioId \+ "-chat"/);
});

test("every studio exposes the same live research panel and import workflow",()=>{
 assert.match(workspace,/<ResearchProductionWorkspace/);
 assert.match(workspace,/<details className="nyx-universal-research"/);
 const research=readFileSync(new URL("../src/studios/ResearchProductionWorkspace.jsx",import.meta.url),"utf8");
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

test("Character Studio image jobs execute when another studio leads the shared project",()=>{
 assert.match(workspace,/operation\?\.operation === "generate_character" && operation\?\.studioId === "characters"/);
 assert.match(workspace,/const characterJob = plannedOperations\.find\(operation =>[\s\S]{0,180}operation\?\.studioId === "characters"/);
 assert.doesNotMatch(workspace,/operation\.studioId === "animation" && \["create_animation","animate_character"\]/);
});
test("supporting studio jobs are mounted inside the active studio project",()=>{
 assert.match(workspace,/characterJob && projectForRequest/);
 assert.match(workspace,/execution=\{\{\.\.\.studioExecution, studioId: "music"\}\}/);
 assert.match(workspace,/execution=\{\{\.\.\.studioExecution, studioId: "voice"\}\}/);
 assert.match(workspace,/execution=\{\{\.\.\.studioExecution, studioId: "audio"\}\}/);
});
