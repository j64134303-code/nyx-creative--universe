import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workspace=readFileSync(new URL("../src/studios/StudioWorkspace.jsx",import.meta.url),"utf8");
const core=readFileSync(new URL("../supabase/functions/nyx-core/index.ts",import.meta.url),"utf8");
const components=[
 ["books","BookProductionWorkspace"],["audiobooks","AudiobookProductionWorkspace"],
 ["music","BeatMakerWorkspace"],["games","GameProductionWorkspace"],["voice","VoiceProductionWorkspace"],
 ["research","ResearchProductionWorkspace"],["audio","AudioProductionWorkspace"],
 ["animation","AnimationProductionWorkspace"],["marketing","MarketingProductionWorkspace"]
];

test("studio chat hands its structured execution plan to every production workspace",()=>{
 assert.match(workspace,/setStudioExecution\(\{/);
 for(const [id,name] of components){
  assert.match(workspace,new RegExp('studioId === "'+id+'" && studioExecution\\?\\.studioId === studioId[\\s\\S]{0,240}<'+name));
  assert.match(workspace,new RegExp(name+'[\\s\\S]{0,180}execution=\\{studioExecution'));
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
