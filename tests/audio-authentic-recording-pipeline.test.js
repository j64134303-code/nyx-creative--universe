import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STUDIO_OPERATION_REGISTRY } from "../supabase/functions/nyx-core/studio-operation-registry.js";

const workspace=readFileSync(new URL("../src/studios/AudioProductionWorkspace.jsx",import.meta.url),"utf8");
const core=readFileSync(new URL("../supabase/functions/nyx-core/index.ts",import.meta.url),"utf8");
const engine=readFileSync(new URL("../src/studios/StudioEngine.js",import.meta.url),"utf8");
const matrix=readFileSync(new URL("../NYX-PRODUCTION-ENGINE-MATRIX.md",import.meta.url),"utf8");
const pipeline=readFileSync(new URL("../src/studios/StudioExecutionPipeline.js",import.meta.url),"utf8");

test("Audio Production sources authentic licensed recordings instead of synthesizing real-world sounds",()=>{
 assert.match(workspace,/https:\/\/api\.openverse\.org\/v1\/audio\//);
 assert.match(workspace,/license_type:"commercial,modification"/);
 assert.match(workspace,/new Set\(\["cc0","pdm","by","by-sa"\]\)/);
 assert.match(workspace,/importResearchMedia\(/);
 assert.match(workspace,/sourceKind:"authentic-licensed-recordings"/);
 assert.match(workspace,/renderMode:"recorded-source-mix"/);
 assert.match(workspace,/sourceRecords:/);
 assert.doesNotMatch(workspace,/generateSoundEffect\(/);
 assert.doesNotMatch(workspace,/renderSoundDesign\(/);
 assert.match(workspace,/No matching recording with an approved reusable licence/);
});

test("NYX planner makes authentic recordings the default for all Audio Studio requests",()=>{
 assert.match(core,/Default to authentic recordings for all real-world sources/);
 assert.match(core,/Never use oscillator\/noise synthesis as a substitute/);
 assert.match(engine,/default source path for Audio Production/);
 assert.match(matrix,/authentic recordings for each requested layer/);
});

test("Audio source search rejects unsupported licences and requires saved project assets before mixing",()=>{
 const search=workspace.slice(workspace.indexOf("async function searchRealAudio"),workspace.indexOf("function download"));
 assert.match(search,/REAL_AUDIO_LICENSES\.has/);
 assert.match(workspace,/if\(!saved\?\.id\)/);
 assert.match(workspace,/if\(!asset\?\.signedUrl\)/);
 assert.match(workspace,/sourceAssetIds:loaded\.map/);
});


test("Audio Production receives only connected creation and mixing operations",()=>{
 assert.ok(pipeline.includes("STUDIO_OPERATION_REGISTRY.audio.operations"));
 assert.deepEqual(STUDIO_OPERATION_REGISTRY.audio.operations,["create_sound_effect","mix_audio"]);
 assert.match(workspace,/\["create_sound_effect","mix_audio"\]\.includes\(item\.operation\)/);
 assert.match(workspace,/const queryLayers=\["birds","wind","leaves","rustle","laughter","crystal","guitar","lion","owl","elephant","insects","water","ocean","rain","thunder","piano","strings","flute","brass","fire","traffic","engine","crowd","footsteps","percussion"\]/);
 assert.match(core,/operation\.studioId === "audio" && operation\.operation === "search_audio"[\s\S]*?operation: "create_sound_effect"/);
 assert.doesNotMatch(core,/audio: \["create_sound_effect", "search_audio"\]/);
});


test("Audio mix waits for authentic recording creation and never treats Research search as an Audio operation",()=>{
 assert.match(pipeline,/hasOperation\("audio", \["create_sound_effect"\]\)/);
 assert.doesNotMatch(pipeline,/hasOperation\("audio", \["create_sound_effect", "search_audio"\]\)/);
 assert.match(pipeline,/authentic-recording-sound-design-mix/);
});

test("Openverse Jamendo recordings are accepted only through the HTTPS host allowlist",()=>{
 assert.ok(core.includes('host === "jamendo.com" || host.endsWith(".jamendo.com")'));
 assert.match(core,/value\.protocol === "https:" && !value\.username && !value\.password/);
});

test("Audio search retries bounded transient failures and source imports fall through candidates",()=>{
 assert.match(workspace,/for\(let attempt=0;attempt<2;attempt\+\+\)/);
 assert.match(workspace,/response\.headers\.get\("retry-after"\)/);
 assert.match(workspace,/return results\.slice\(0,4\)/);
 assert.match(workspace,/for\(const item of candidates\)/);
 assert.match(workspace,/Saved source readback failed/);
 assert.match(workspace,/throw new Error\("No playable licensed recording for/);
 assert.match(workspace,/sourceRecords:imported\.map/);
 assert.match(workspace,/sourceKind:"authentic-licensed-recordings"/);
});


test("Audio sources are searched concurrently and decoded to mobile-safe mono before mixing",()=>{
 assert.match(workspace,/Promise\.all\(uniqueLayers\.map/);
 assert.match(workspace,/AbortSignal\.timeout\(15000\)/);
 assert.match(workspace,/const targetRate=16000/);
 assert.match(workspace,/sampleRate:22050/);
});

test("Single-studio requests do not require collaboration and Audio owns soundscapes",()=>{
 assert.match(core,/Collaboration is conditional on the actual work, never mandatory by default/);
 assert.match(core,/A focused task that one studio owns must be executed by that studio alone/);
 assert.match(core,/A sound-effect or soundscape request is Audio-only/);
});


test("Soundscape output preserves requested duration and crossfades source clips",()=>{
 const workspace=readFileSync(new URL("../src/studios/AudioProductionWorkspace.jsx",import.meta.url),"utf8");
 const mixer=readFileSync(new URL("../src/studios/AudioStudioEngine.js",import.meta.url),"utf8");
 assert.match(workspace,/duration-anchor/);
 assert.match(workspace,/targetDuration\*16000/);
 assert.match(mixer,/fadeIn:clamp\(track\.fadeInSeconds/);
 assert.match(mixer,/const envelope=Math\.min\(1/);
});
