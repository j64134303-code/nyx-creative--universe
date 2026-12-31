import test from "node:test";
import assert from "node:assert/strict";
import { createGameHtml } from "../src/studios/GameStudioEngine.js";

test("platformer builds reachable stepped platforms with landing collision physics",()=>{
 const html=createGameHtml({title:"Platform test",mode:"platformer"});
 assert.match(html,/const platforms=\[\{x:0,y:500,w:960,h:40\}/);
 assert.match(html,/oldY\+player\.h<=p\.y\+2/);
 assert.match(html,/player\.y\+player\.h>=p\.y/);
 assert.match(html,/player\.onGround=true/);
 assert.match(html,/const finish=\{x:910,y:402,w:20,h:98\}/);
});

test("runner goals remain reachable by jumping and other modes retain keyboard/touch controls",()=>{
 const html=createGameHtml({mode:"runner"});
 assert.match(html,/goal\.y=C\.mode==="runner"\?H-145/);
 assert.match(html,/jumpQueued=true/);
 assert.match(html,/data-key="TouchUp"/);
});


test("game artifact quality accepts interactive branching stories as well as canvas games", async () => {
 const { inspectStudioArtifactFile } = await import("../src/studios/StudioArtifactQuality.js");
 const { createGameAdaptationHtml } = await import("../src/studios/GameAdaptationEngine.js");
 const makeFile = html => {
   const file = new Blob([html], { type: "text/html;charset=utf-8" });
   Object.defineProperty(file, "name", { value: "test-game.html" });
   return file;
 };
 const narrative = createGameAdaptationHtml({
   title: "The Missing Letter",
   scenes: [
     { id: "start", chapter: "1", heading: "The Station", body: "A letter lies on the bench.", objective: "Inspect it.", choices: [{ label: "Read it", next: "end", result: "The truth is revealed." }] },
     { id: "end", chapter: "2", heading: "The Truth", body: "The mystery is solved.", objective: "Finish the case.", choices: [], ending: true }
   ],
   startSceneId: "start"
 });
 const narrativeResult = await inspectStudioArtifactFile(makeFile(narrative), "games", {});
 assert.equal(narrativeResult.valid, true, narrativeResult.errors?.join(", "));
 assert.equal(narrativeResult.evidence.gameType, "branching-narrative");
 const canvasResult = await inspectStudioArtifactFile(makeFile(createGameHtml({ mode: "platformer" })), "games", {});
 assert.equal(canvasResult.valid, true, canvasResult.errors?.join(", "));
 assert.equal(canvasResult.evidence.gameType, "canvas");
 const staticResult = await inspectStudioArtifactFile(makeFile("<!doctype html><html><body><h1>Game</h1><p>No controls</p></body></html>"), "games", {});
 assert.equal(staticResult.valid, false);
 assert.ok(staticResult.errors.includes("game_entrypoint_or_controls_missing"));
});


test("optional Game Studio 3D tooling is loaded only when creators use imported models", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.doesNotMatch(workspace, /import\s+\{\s*compileGame3DRuntimeAssets\s*\}\s+from/);
 assert.doesNotMatch(workspace, /import\s+Game3DAssetPreview\s+from/);
 assert.match(workspace, /import\("\.\/Game3DRuntimeAssetCompiler\.js"\)/);
 assert.match(workspace, /React\.lazy\(\(\) => import\("\.\/Game3DAssetPreview\.jsx"\)\)/);
});


test("adapter-required game scaffolds never report a finished playable game", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 const start = workspace.indexOf("if(buildAssessment.requiresEngineAdapter)");
 const first3D = workspace.indexOf("const is3D=buildAssessment.browser3DStarterAvailable", start);
 const end = workspace.indexOf("const is3D=buildAssessment.browser3DStarterAvailable", first3D + 1);
 assert.ok(start >= 0 && first3D > start && end > first3D, "adapter-required build branch must exist");
 const branch = workspace.slice(start, end);
 assert.ok(branch.includes("saveGameSupportFiles"));
 assert.ok(workspace.includes("buildStatus:assessment.status"));
 assert.ok(branch.includes("No playable build is available yet"));
 assert.ok(branch.includes("onOperationFailed?.("));
 assert.match(branch,/if\(isBrowserGameCandidate&&prototypeAsset\)/,"only a validated complete 2D game may report completion");
 assert.match(branch,/onOperationCompleted\?\.\(/,"the complete 2D game path must report successful completion");
 assert.match(branch,/verifyGeneratedGame\(prototypeHtml/);
 assert.match(branch,/const prototypeSave=prototypeHtml\?/);
});


test("simple browser game candidates remain prototypes until gameplay verification passes", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace,/const isBrowserGameCandidate=\(simpleBrowserPlatformer\|\|creatorDirected2DBrowser\)&&!isAdaptation&&!buildAssessment\.browser3DStarterAvailable/);
 assert.match(workspace,/prototypeType=isBrowserGameCandidate\?"playable-html5-2d-prototype"/);
 assert.match(workspace,/prototypeOnly:true,finishedGame:false/);
 assert.match(workspace,/if\(isBrowserGameCandidate&&prototypeAsset\)/);
 assert.match(workspace,/finishedGame:false,prototypeOnly:true/);
});

test("Game Studio playtests reopen only the playable artifact from the same production run", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 const start = workspace.indexOf('if(op.operation==="test_game")');
 const end = workspace.indexOf('const next={title:', start);
 const branch = workspace.slice(start, end);
 assert.match(branch, /const productionRunId=String\(execution\.productionRunId\|\|"\"\)\s*;/);
 assert.match(branch, /String\(asset\.metadata\?\.productionRunId\|\|""\)===productionRunId/);
 assert.match(branch, /will not test a different game's file/);
});

test("chat-generated game artifacts are validated before the Games Studio saves them", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace, /async function verifyGeneratedGame\(/);
 assert.match(workspace, /inspectStudioArtifactFile\(new File\(\[source\],name/);
 assert.match(workspace, /qualityStatus:checked\.evidence\.status/);
 assert.match(workspace, /Playable game prototype passed NYX file checks/);
 assert.match(workspace, /prototypeOnly:true,finishedGame:false/);
 assert.match(workspace, /deliverableType:isAdaptation\?"playable-html5-adaptation-prototype":\(is3D\?"playable-html5-3d-prototype":"playable-html5-2d-prototype"\)/);
 const { createGameHtml } = await import("../src/studios/GameStudioEngine.js");
 const html = createGameHtml({ title: "Coin Quest", mode: "platformer", instructions: "Move, jump, collect coins and reach the finish." });
 const file = new File([html], "Coin-Quest.html", { type: "text/html;charset=utf-8" });
 const { inspectStudioArtifactFile } = await import("../src/studios/StudioArtifactQuality.js");
 const checked = await inspectStudioArtifactFile(file, "games", { deliverableType: "playable-html5-game" });
 assert.equal(checked.valid, true, checked.errors?.join(", "));
 assert.equal(checked.evidence.gameType, "canvas");
});


test("plain-language Coin Quest brief routes to NYX's complete built-in 2D platformer engine", async () => {
  const { createGameProjectSpec, assessGameBuildRequirements } = await import("../src/studios/GameCreationArchitecture.js");
  const brief = "Create Coin Quest, a fully playable 2D platformer for desktop and Android browsers. Include left and right movement, jumping, collectible coins, hazards, a finish flag, restart, touch controls, and save/resume progress.";
  const spec = createGameProjectSpec({
    title: "Coin Quest",
    brief,
    targetPlatforms: ["browser"],
    gameMode: "platformer"
  });
  const assessment = assessGameBuildRequirements(spec);
  assert.equal(spec.gameMode, "platformer");
  assert.equal(assessment.browser2DStarterAvailable, true, JSON.stringify({ genres: spec.genres, mode: spec.gameMode, targets: spec.targetPlatforms, assessment }));
  assert.equal(assessment.requiresEngineAdapter, false);
  const html = createGameHtml({ title: spec.title, mode: spec.gameMode, instructions: brief });
  assert.match(html, /data-hold="left"/);
  assert.match(html, /data-jump/);
  assert.match(html, /NYX_GAME_PROGRESS/);
  assert.match(html, /NYX_GAME_RESTORE_PROGRESS/);
});


test("NYX game self-repair diagnoses and safely fixes mobile viewport and canvas touch support, then revalidates", async () => {
 const { validateAndRepairGame } = await import("../src/studios/GameSelfRepair.js");
 const { inspectStudioArtifactFile } = await import("../src/studios/StudioArtifactQuality.js");
 const html = '<!doctype html><html><head><title>Repair me</title></head><body><canvas id="game"></canvas><script>const c=document.querySelector("canvas");window.addEventListener("keydown",()=>{});function loop(){requestAnimationFrame(loop)}loop();</script></body></html>';
 const result = await validateAndRepairGame({
  html,
  validate: source => {
   const file = new Blob([source], { type: "text/html;charset=utf-8" });
   Object.defineProperty(file, "name", { value: "repair-test.html" });
   return inspectStudioArtifactFile(file, "games", {});
  }
 });
 assert.equal(result.validation.valid, true, result.validation.errors?.join(", "));
 assert.equal(result.report.status, "repaired");
 assert.ok(result.report.repairs.includes("inserted_mobile_viewport"));
 assert.ok(result.report.repairs.includes("enabled_canvas_touch_input"));
 assert.match(result.html, /name="viewport"/);
 assert.match(result.html, /touch-action:\s*none/i);
});

test("NYX game self-repair refuses to invent missing gameplay and reports why the build remains blocked", async () => {
 const { validateAndRepairGame } = await import("../src/studios/GameSelfRepair.js");
 const { inspectStudioArtifactFile } = await import("../src/studios/StudioArtifactQuality.js");
 const html = '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><h1>Not a game</h1></body></html>';
 const result = await validateAndRepairGame({
  html,
  validate: source => {
   const file = new Blob([source], { type: "text/html;charset=utf-8" });
   Object.defineProperty(file, "name", { value: "blocked-test.html" });
   return inspectStudioArtifactFile(file, "games", {});
  }
 });
 assert.equal(result.validation.valid, false);
 assert.equal(result.report.status, "blocked");
 assert.ok(result.report.diagnostics.some(item => item.code === "game_entrypoint_or_controls_missing"));
 assert.equal(result.report.repairs.length, 0);
});

test("explicit creator 2D browser brief overrides planner device and 3D guesses", async () => {
 const { createGameProjectSpec, assessGameBuildRequirements } = await import("../src/studios/GameCreationArchitecture.js");
 const brief = "Create Subway Escape: Night Shift as a fully playable 2D horror game. Build Level 1 with an abandoned underground subway station, dark tunnels, flickering lights, a brass key, a hostile guard ordered to defend the emergency exit, a service baton, and a locked emergency exit. Make the guard aggressive and challenging. Include mobile controls, health, combat, objective tracking, and save/resume.";
 const spec = createGameProjectSpec({ title:"Subway Escape: Night Shift", brief, targetPlatforms:["browser"], requires3D:false });
 const assessment = assessGameBuildRequirements(spec);
 assert.deepEqual(spec.targetPlatforms, ["browser"]);
 assert.equal(assessment.browser3DStarterAvailable, false);
 assert.equal(assessment.requiresEngineAdapter, false, JSON.stringify({ genres:spec.genres, mode:spec.gameMode, assessment }));
 assert.equal(assessment.browser2DStarterAvailable, true);
});

test("creator-directed original browser 2D games bypass blueprint-only routing and save as playable games", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace, /const requiresLayered2D5D=\(buildAssessment\.dimensionPlan\?\.requested\|\|\[\]\)\.includes\("2\.5d"\)/);
 assert.match(workspace, /creatorDirected2DBrowser=\(explicitBrowser2DRequest\|\|crossDeviceBrowserRequest\)&&!requiresLayered2D5D/);
 assert.match(workspace, /if\(creatorDirected2DBrowser\)\{buildAssessment\.browser3DStarterAvailable=false;buildAssessment\.browser2DStarterAvailable=true;buildAssessment\.requiresEngineAdapter=false;buildAssessment\.adapterRequirements=\[\];/);
 assert.match(workspace, /browser2DStarterAvailable&&!requiresLayered2D5D\?createGameHtml/);
 assert.match(workspace, /const isBrowserGameCandidate=\(simpleBrowserPlatformer\|\|creatorDirected2DBrowser\)&&!isAdaptation/);
 assert.match(workspace, /creatorDirected:true/);
 assert.match(workspace, /const creatorBrief=String\(execution\.userMessage\|\|execution\.message\|\|execution\.request/);
 assert.match(workspace, /const explicitBrowser2DRequest=/);
 assert.match(workspace, /requestedTargetPlatforms=\(browserPlatformerRequest\|\|explicitBrowser2DRequest\|\|crossDeviceBrowserRequest\)/);
 assert.match(workspace, /requires3D:\(explicitBrowser2DRequest\|\|crossDeviceBrowserRequest\)\?false/);
 assert.match(workspace, /prototypeOnly:true,finishedGame:false/);
 assert.match(workspace, /deliverableType:prototypeType/);
 assert.match(workspace, /Playable 2D browser prototype generated and saved/);
 assert.match(workspace, /if\(isBrowserGameCandidate&&prototypeAsset\)/);
});

test("2.5D requests are never routed to the generic 2D prototype fallback", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace, /const requiresLayered2D5D=\(buildAssessment\.dimensionPlan\?\.requested\|\|\[\]\)\.includes\("2\.5d"\)/);
 assert.match(workspace, /!requiresLayered2D5D&&projectSpec\.targetPlatforms\.includes\("browser"\)/);
 assert.match(workspace, /browser2DStarterAvailable&&!requiresLayered2D5D\?createGameHtml/);
});

test("unlisted 3D creator genres receive a creator-directed browser starter but remain adapter-required", async () => {
 const { createGameProjectSpec, assessGameBuildRequirements } = await import("../src/studios/GameCreationArchitecture.js");
 const { createGameHtml } = await import("../src/studios/GameStudioEngine.js");
 const spec = createGameProjectSpec({ title: "Sky Kingdom", brief: "Create an original open-world sky kingdom RPG with flying mounts, quests and faction diplomacy." });
 const assessment = assessGameBuildRequirements(spec);
 assert.equal(spec.gameMode, "custom");
 assert.equal(assessment.creatorDirectedBrowserStarterAvailable, true);
 assert.equal(assessment.browser2DStarterAvailable, false);
 assert.equal(assessment.requiresEngineAdapter, true);
 assert.equal(assessment.browser3DStarterAvailable, true);
});


test("explicit 2D browser requests never absorb a required 2.5D or 3D composition", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace, /const requiresLayered2D5D=\(buildAssessment\.dimensionPlan\?\.requested\|\|\[\]\)\.includes\("2\.5d"\)/);
 assert.match(workspace, /creatorDirected2DBrowser=\(explicitBrowser2DRequest\|\|crossDeviceBrowserRequest\)&&!requiresLayered2D5D&&projectSpec\.targetPlatforms\.includes\("browser"\)/);
 assert.match(workspace, /browser2DStarterAvailable&&!requiresLayered2D5D\?createGameHtml/);
 assert.match(workspace, /isBrowserGameCandidate=\(simpleBrowserPlatformer\|\|creatorDirected2DBrowser\)/);
});


test("Subway Escape receives its own creator-directed horror level instead of a generic preset", async () => {
 const { normalizeInstructionGameDesign, createInstructionDrivenGameHtml } = await import("../src/studios/GameInstructionRuntime.js");
 const brief = "Create Subway Escape: Night Shift as a fully playable 2D horror game. Build Level 1 with an abandoned underground subway station, dark tunnels, flickering lights, a brass key, a hostile guard ordered to defend the emergency exit, a service baton, and a locked emergency exit. Make the guard aggressive and challenging. Include mobile controls, health, combat, objective tracking, and save/resume.";
 const design = normalizeInstructionGameDesign({}, brief);
 const guard = design.entities.find(item => item.kind === "enemy" && /guard/i.test(item.name));
 const key = design.entities.find(item => item.kind === "item" && item.name === "Brass key");
 const baton = design.entities.find(item => item.kind === "item" && item.name === "Service baton");
 const exit = design.entities.find(item => item.kind === "door" && item.name === "Emergency exit");
 assert.ok(guard && guard.speed > 1 && guard.health >= 8 && guard.attackCooldown < 50);
 assert.equal(guard.command, "guard");
 assert.ok(key);
 assert.ok(baton);
 assert.equal(exit?.requiresItem, "Brass key");
 assert.deepEqual(design.objectives, ["Find the brass key", "Collect the service baton", "Defeat the guard", "Unlock the emergency exit"]);
 assert.match(design.world, /abandoned underground subway station/i);
 const html = createInstructionDrivenGameHtml({ title: "Subway Escape: Night Shift", brief });
 assert.match(html, /NIGHT SERVICE/);
 assert.match(html, /TRACK ACCESS/);
 assert.match(html, /Math\.sin\(frame\*\.19/);
 assert.match(html, /data-key="up"/);
 assert.match(html, /Locked: requires/);
 assert.match(html, /Service baton equipped/);
 assert.match(html, /localStorage\.setItem\(STORAGE_KEY/);
});

test("saved-game playtest lookup accepts the exact 2D prototype created by Subway Escape", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 const start = workspace.indexOf('if(op.operation==="test_game")');
 const end = workspace.indexOf('const next={title:', start);
 const branch = workspace.slice(start, end);
 assert.ok(start >= 0 && end > start, "saved-game playtest branch must exist");
 assert.ok(branch.includes('asset.metadata?.deliverableType==="playable-html5-2d-prototype"'), "2D prototype must be eligible for playtesting");
 assert.ok(branch.includes('String(asset.metadata?.productionRunId||"")===productionRunId'), "playtest must remain scoped to the same production run");
 assert.ok(branch.includes("will not test a different game's file"), "must reject another game's saved file");
});


test("recovered Game Studio execution uses the durable brief and restores its requested title", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace, /execution\.workerAssignment\?\.originalBrief/);
 assert.match(workspace, /execution\.productionManifest\?\.brief/);
 assert.match(workspace, /execution\.baseExecution\?\.message/);
 assert.match(workspace, /const explicitBriefTitle=creatorBrief\.match/);
 assert.match(workspace, /if\(explicitBriefTitle\)next\.title=explicitBriefTitle/);
 assert.match(workspace, /briefTitle&&\(!p\.title[\s\S]{0,250}my nyx game/i);
});

test("Game Studio receives the single NYX execution, builds the creator brief, saves the exact run's playable game and gates completion on playtest", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
 const game = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 const engine = await readFile(new URL("../src/studios/GameStudioEngine.js", import.meta.url), "utf8");
 const mount = workspace.slice(workspace.indexOf("<GameProductionWorkspace"), workspace.indexOf("</React.Suspense>", workspace.indexOf("<GameProductionWorkspace")));
 assert.match(mount, /execution=\{\{\.\.\.studioExecution, studioId: "games"\}\}/);
 assert.match(mount, /projectId=\{studioExecution\?\.projectId \|\| projectId\}/);
 assert.match(game, /execution\.productionRunId/);
 assert.match(game, /const creatorBrief=String\(execution\.userMessage\|\|execution\.message/);
 assert.match(game, /creatorDirected2DBrowser=\(explicitBrowser2DRequest\|\|crossDeviceBrowserRequest\)/);
 assert.match(game, /createGameHtml\(\{\.\.\.next,brief:creatorBrief,gameDesign:next\.gameDesign,levelCampaign,creatorDirected:true/);
 assert.match(engine, /if \(creatorDirected\) return createInstructionDrivenGameHtml/);
 assert.match(game, /verifyGeneratedGame\(prototypeHtml/);
 assert.match(game, /productionRunId:execution\.productionRunId/);
 assert.match(game, /await confirmStudioAssetHandoff\(onProjectSaved,prototypeAsset,execution\.id\)/);
 assert.match(game, /setPreviewHtml\(requiresManualPlaytest\?await loadSavedGameHtml\(prototypeAsset\):prototypeHtml\)/);
 assert.match(game, /if\(prototypeAsset&&requiresManualPlaytest\)/);
 assert.match(game, /creator-attested-manual-playthrough/);
 assert.match(game, /onOperationCompleted\?\.\(\{studioId:"games",operation:manualTestSession\.completionOperation/);
 assert.match(game, /onOperationFailed\?\.\(\{studioId:"games",operation:manualTestSession\.completionOperation/);
 assert.match(game, /will not test a different game's file/);
});

test("phone-and-computer targets remain browser-compatible without downgrading requested visual dimensions", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace, /crossDeviceBrowserRequest=\/\\b\(phone\|mobile\|android\|iphone\|ipad\|computer\|desktop\)\\b\/i\.test\(creatorBrief\)/);
 assert.match(workspace, /requestedTargetPlatforms=\(browserPlatformerRequest\|\|explicitBrowser2DRequest\|\|crossDeviceBrowserRequest\)\?\["browser"\]/);
 assert.match(workspace, /requiresLayered2D5D=\(buildAssessment\.dimensionPlan\?\.requested\|\|\[\]\)\.includes\("2\.5d"\)/);
 assert.match(workspace, /creatorDirected2DBrowser=\(explicitBrowser2DRequest\|\|crossDeviceBrowserRequest\)&&!requiresLayered2D5D/);
 assert.match(workspace, /browser2DStarterAvailable&&!requiresLayered2D5D\?createGameHtml/);
});

test("2.5D composition is not advertised as connected until a playable renderer consumes generated scene data", async () => {
 const { GAME_ENGINE_ADAPTER_CATALOG, resolveGameEnginePlan, createGameProjectSpec, assessGameBuildRequirements } = await import("../src/studios/GameCreationArchitecture.js");
 const adapter = GAME_ENGINE_ADAPTER_CATALOG.find(item => item.id === "nyx-2-5d-composition");
 assert.equal(adapter?.availability, "not-connected");
 assert.match(adapter?.readinessReason || "", /no connected scene renderer/i);
 const spec = createGameProjectSpec({ title: "Depth Test", brief: "Create a layered 2.5D adventure with parallax environments and a perspective camera.", targetPlatforms: ["browser"] });
 const assessment = assessGameBuildRequirements(spec);
 const plan = resolveGameEnginePlan(spec, assessment);
 const composition = plan.find(item => item.id === "nyx-2-5d-composition");
 assert.equal(composition?.ready, false);
 assert.equal(composition?.availability, "not-connected");
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace, /browser2DStarterAvailable&&!requiresLayered2D5D\?createGameHtml/);
 assert.match(workspace, /requiresLayered2D5D/);
});

test("2.5D hybrid briefs preserve both rendering dimensions and remain blocked from 2D fallback", async () => {
 const { createGameProjectSpec, assessGameBuildRequirements, resolveGameEnginePlan } = await import("../src/studios/GameCreationArchitecture.js");
 const brief = "Create Subway Escape: Night Shift as a 2.5D hybrid horror survival game for Android and desktop browsers, combining layered 2D characters with 3D-depth environments, parallax, perspective camera and cinematic lighting.";
 const spec = createGameProjectSpec({ title: "Subway Escape: Night Shift", brief, dimensions: ["2d", "2.5d"], targetPlatforms: ["browser"] });
 const assessment = assessGameBuildRequirements(spec);
 assert.deepEqual(assessment.dimensionPlan.requested, ["2d", "2.5d"]);
 assert.equal(assessment.dimensionPlan.hybrid, true);
 assert.equal(assessment.requiresEngineAdapter, true);
 assert.ok(assessment.dimensionWorkRequired.includes("2.5d"));
 const enginePlan = resolveGameEnginePlan(spec, assessment);
 assert.equal(enginePlan.find(item => item.id === "nyx-2-5d-composition")?.ready, false);
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace, /dimensions:p\.dimensions\|\|p\.dimension\|\|p\.renderingModes\|\|p\.renderingMode/);
 assert.match(workspace, /requiresLayered2D5D=\(buildAssessment\.dimensionPlan\?\.requested\|\|\[\]\)\.includes\("2\.5d"\)/);\n assert.match(workspace, /!requiresLayered2D5D/);
 assert.match(workspace, /browser2DStarterAvailable&&!requiresLayered2D5D\?createGameHtml/);
 const gameIntent = await readFile(new URL("../supabase/functions/nyx-core/game-creation-intent.js", import.meta.url), "utf8");
 assert.ok(gameIntent.includes(String.raw`const is25D = /\b2\.5d`));
 assert.ok(gameIntent.includes("const is3D = !is25D"));
});

test("NYX 2.5D canvas renderer draws generated depth-layered scene objects", async () => {
 const { createGame2_5DScene } = await import("../src/studios/Game2_5DSystems.js");
 const scene = createGame2_5DScene({
  width: 960, height: 540,
  objects: [{ id: "station-wall", x: 0, y: 0, z: 20, width: 300, height: 180, layer: "world", payload: { visual: { kind: "rect", color: "#263241" } } }]
 });
 const calls = [];
 const context = {
  canvas: { width: 960, height: 540 },
  save() { calls.push("save"); }, restore() { calls.push("restore"); },
  setTransform() { calls.push("transform"); }, fillRect() { calls.push("fillRect"); },
  drawImage() { calls.push("drawImage"); }, strokeRect() {}
 };
 const result = scene.renderToCanvas(context);
 assert.equal(result.ok, true);
 assert.equal(result.dimension, "2.5d");
 assert.equal(result.drawn, 1);
 assert.ok(calls.includes("fillRect"));
});

test("2.5D depth wording is not misclassified as a full 3D renderer request", async () => {
 const { createGameCapabilityPlan } = await import("../src/studios/GameCapabilityPlanner.js");
 const plan = createGameCapabilityPlan({
  brief: "Create a 2.5D hybrid game with layered 2D characters and 3D-depth environments, parallax and perspective camera.",
  dimensions: ["2d", "2.5d"]
 });
 assert.deepEqual(plan.dimensionPlan.requested, ["2d", "2.5d"]);
 assert.equal(plan.dimensionPlan.hybrid, true);
});
