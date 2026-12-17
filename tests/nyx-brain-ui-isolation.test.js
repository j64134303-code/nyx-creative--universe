import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read=path=>readFileSync(path,"utf8");
const workspace=read("src/studios/StudioWorkspace.jsx");
const engine=read("src/studios/StudioEngine.js");
const retrieval=read("src/studios/VideoRetrievalEngine.jsx");
const gameWorkspace=read("src/studios/GameProductionWorkspace.jsx");
const animationWorkspace=read("src/studios/AnimationProductionWorkspace.jsx");
const animationAdapter=read("supabase/functions/nyx-brain/animation-production-adapters.ts");
const audioWorkspace=read("src/studios/AudioProductionWorkspace.jsx");
const researchHub=read("src/ResearchHub.jsx");
const enginePanel=read("src/components/EngineConnectionsPanel.jsx");
const brainIndex=read("supabase/functions/nyx-brain/index.ts");
const app=read("src/App.jsx");

test("Brain mode routes chat through nyx-brain and does not fall through to nyx-core on errors",()=>{
 const brainBranch=engine.indexOf('if (import.meta.env.VITE_NYX_BRAIN_ENABLED === "true")');
 const brainInvoke=engine.indexOf('supabase.functions.invoke("nyx-brain"',brainBranch);
 const brainThrow=engine.indexOf('throw new Error("NYX Brain request failed:',brainInvoke);
 const legacyInvoke=engine.indexOf('supabase.functions.invoke(\n    "nyx-core"',brainBranch);
 assert.ok(brainBranch>=0&&brainInvoke>brainBranch&&brainThrow>brainInvoke&&legacyInvoke>brainThrow);
 assert.ok(engine.slice(brainThrow,legacyInvoke).includes("return {"));
});

test("Film workspace gates every direct legacy-core route when Brain mode is enabled",()=>{
 const legacyCalls=[...workspace.matchAll(/functions\.invoke\("nyx-core"/g)];
 assert.ok(legacyCalls.length>=2,"Expected legacy-only feature routes to remain available behind guards.");
 assert.match(workspace,/directMediaSearch\s*=\s*import\.meta\.env\.VITE_NYX_BRAIN_ENABLED\s*!==\s*"true"/);
 assert.match(workspace,/isRunwayConnectionQuestion\s*&&\s*import\.meta\.env\.VITE_NYX_BRAIN_ENABLED\s*!==\s*"true"/);
 assert.match(workspace,/onGenerateNarration=\{import\.meta\.env\.VITE_NYX_BRAIN_ENABLED\s*===\s*"true"\s*\?\s*undefined/);
 assert.match(workspace,/onTranscribeMedia=\{import\.meta\.env\.VITE_NYX_BRAIN_ENABLED\s*===\s*"true"\s*\?\s*undefined/);
 assert.match(workspace,/onSearchMusic=\{import\.meta\.env\.VITE_NYX_BRAIN_ENABLED\s*===\s*"true"\s*\?\s*undefined/);
 assert.match(workspace,/onAnalyzeShots=\{import\.meta\.env\.VITE_NYX_BRAIN_ENABLED\s*===\s*"true"\s*\?\s*undefined/);
});

test("Video Retrieval does not mount its legacy importer in Brain mode",()=>{
 assert.match(workspace,/VITE_NYX_BRAIN_ENABLED\s*!==\s*"true"\s*&&\s*<FilmWorkspaceErrorBoundary label="Footage retrieval">/);
 assert.match(retrieval,/if\s*\(projectId\s*&&\s*!brainEnabled\)\s*\{/);
 const guard=retrieval.indexOf('if (brainEnabled) { setError("Use NYX chat to find and import footage.');
 const importCall=retrieval.indexOf("await importResearchMedia(",guard);
 assert.ok(guard>=0&&importCall>guard);
 assert.match(retrieval,/disabled=\{brainEnabled\s*\|\|/);
});

test("paid legacy video generation is not mounted while Brain owns Film execution",()=>{
 assert.match(workspace,/studioId === "film"\s*&&\s*filmVideoRequest\s*&&\s*import\.meta\.env\.VITE_NYX_BRAIN_ENABLED\s*!==\s*"true"\s*&&\s*\(/);
});

test("Brain-generated games appear in the Games studio as playable saved project files",()=>{
 assert.match(workspace,/studioId === "games"[^\n]*GameProductionWorkspace/);
 assert.match(workspace,/brainMode=\{import\.meta\.env\.VITE_NYX_BRAIN_ENABLED === "true"\}/);
 assert.match(gameWorkspace,/metadata\?\.artifactType==="playable_html"/);
 assert.match(gameWorkspace,/<iframe[^>]+sandbox="allow-scripts"[^>]+srcDoc=\{brainMode\?previewHtml/);
 assert.match(gameWorkspace,/Download saved game/);
 assert.match(gameWorkspace,/function injectGameSelfTestBridge/);
 assert.match(gameWorkspace,/NYX_GAME_SELF_TEST_RESULT/);
 assert.match(gameWorkspace,/report\[key\]===true/);
 assert.match(gameWorkspace,/event\.source!==gameFrameRef\.current\?\.contentWindow/);
});
test("Brain-generated 2D and 3D animation scenes appear in the Animation studio",()=>{
 assert.match(workspace,/studioId === "animation"[^\n]*AnimationProductionWorkspace/);
 assert.match(animationAdapter,/artifactType:mode==="2d"\?"animated_html":"rigged_3d_html"/);
 assert.match(animationWorkspace,/metadata\?\.generator==="nyx-animation-scene-engine"/);
 assert.match(animationWorkspace,/<iframe[^>]+sandbox="allow-scripts"[^>]+srcDoc=\{brainSceneHtml/);
 assert.match(animationWorkspace,/injectAnimationSelfTestBridge/);
 assert.match(animationWorkspace,/NYX_ANIMATION_SELF_TEST_RESULT/);
 assert.match(animationWorkspace,/report\.visualChange===true/);
});

test("Brain image deliverables render inline in chat while audio keeps a direct listen link",()=>{
 assert.match(engine,/mime\.startsWith\("image\/"\)/);
 assert.match(engine,/!\[/);
 assert.match(engine,/mime\.startsWith\("audio\/"\)\s*\?\s*"Listen"/);
});

test("Brain mode shows saved audio playback instead of mounting legacy audio search/import controls",()=>{
 assert.match(workspace,/brainMode=\{import\.meta\.env\.VITE_NYX_BRAIN_ENABLED === "true"\}/);
 assert.match(audioWorkspace,/brainMode\?<div className="nyx-brain-audio-deliveries">/);
 assert.match(audioWorkspace,/asset\.asset_type==="audio"&&asset\.signedUrl/);
 assert.match(audioWorkspace,/<audio controls preload="metadata" src=\{asset\.signedUrl\}/);
});

test("Brain mode never mounts legacy Research, Voice or Audiobook request surfaces",()=>{
 assert.match(workspace,/VITE_NYX_BRAIN_ENABLED\s*!==\s*"true"\s*&&\s*<details className="nyx-universal-research"/);
 assert.match(workspace,/VITE_NYX_BRAIN_ENABLED\s*!==\s*"true"\s*&&\s*studioExecution\s*&&\s*hasStudioExecutionOperation\(studioExecution, "voice"\)/);
 assert.match(workspace,/VITE_NYX_BRAIN_ENABLED\s*!==\s*"true"\s*&&\s*studioExecution\s*&&\s*hasStudioExecutionOperation\(studioExecution, "audiobooks"\)/);
});

test("Research Hub uses the new Brain request path and does not import through legacy core in Brain mode",()=>{
 assert.match(researchHub,/import \{ runStudioRequest \} from "\.\/studios\/StudioEngine\.js"/);
 assert.match(researchHub,/await runStudioRequest\(/);
 assert.doesNotMatch(researchHub,/functions\.invoke\(\s*"nyx-core"/);
 assert.match(researchHub,/VITE_NYX_BRAIN_ENABLED === "true"[\s\S]{0,220}Ask NYX in chat to find and import this media/);
});
test("Engine status checks use NYX Brain and report actual registered capabilities",()=>{
 assert.match(app,/<EngineConnectionsPanel user=\{user\} brainMode=\{import\.meta\.env\.VITE_NYX_BRAIN_ENABLED === "true"\} \/>/);
 assert.match(enginePanel,/supabase\.functions\.invoke\(brainMode \? "nyx-brain" : "nyx-core"/);
 assert.match(brainIndex,/if\(body\.action==="engine_status"\)/);
 assert.match(brainIndex,/listRegisteredAdapters\(\)/);
 assert.match(brainIndex,/listRuntimeCapabilities\(\)/);
});

test("Film image reference import cannot call the legacy importer while Brain mode is active",()=>{
 assert.match(workspace,/mediaType === "image" && import\.meta\.env\.VITE_NYX_BRAIN_ENABLED === "true"[\s\S]{0,220}Ask NYX in chat to find and import image references/);
});

test("Browser game and animation runtime reports are saved against the owner-scoped Brain deliverable",()=>{
 assert.match(gameWorkspace,/action:"confirm_game_runtime"/);
 assert.match(animationWorkspace,/action:"confirm_animation_runtime"/);
 assert.match(brainIndex,/body\.action==="confirm_game_runtime"\|\|body\.action==="confirm_animation_runtime"/);
 assert.match(brainIndex,/runtime_browser_check:runtimeVerification/);
 assert.match(brainIndex,/\.eq\("user_id",data\.user\.id\)/);
});

test("The main NYX chat routes natural-language requests to Brain without an error fallback to legacy core",()=>{
 assert.match(app,/useNYXBrain\s*\?\s*"nyx-brain"\s*:\s*"nyx-core"/);
 assert.match(app,/if\s*\(useNYXBrain\)/);
 assert.match(app,/brainVersion/);
 assert.match(app,/body:\s*useNYXBrain\s*\?/);
});
