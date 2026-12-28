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


test("Subway 3D runtime compilation and procedural generation are bundled reliably while the asset preview remains lazy", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace, /import\s+\{\s*compileGame3DRuntimeAssets\s*\}\s+from\s+"\.\/Game3DRuntimeAssetCompiler\.js"/);
 assert.match(workspace, /import\s+\{\s*exportProceduralGame3DAsset\s*\}\s+from\s+"\.\/Game3DProceduralAssetGenerator\.js"/);
 assert.doesNotMatch(workspace, /import\("\.\/Game3DRuntimeAssetCompiler\.js"\)/);
 assert.doesNotMatch(workspace, /await import\("\.\/Game3DProceduralAssetGenerator\.js"\)/);
 assert.doesNotMatch(workspace, /import\s+Game3DAssetPreview\s+from/);
 assert.match(workspace, /React\.lazy\(\(\) => import\("\.\/Game3DAssetPreview\.jsx"\)\)/);
});


test("Game Creation generates an unsaved candidate only when adapters exist and saves only after live QA and manual playthrough", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 const preflight = workspace.indexOf("const preflightAssessment=assessGameBuildPreflight(projectSpec)");
 const assets = workspace.indexOf("await createSubwayEscapeProceduralAssetPack()");
 const build = workspace.indexOf("const finishedGameHtml=applyGameMaturityGate");
 assert.ok(preflight>=0&&assets>preflight,"adapter preflight must run before expensive procedural asset generation");
 assert.ok(build>assets,"connected adapters may generate an in-memory candidate for executable QA");
 assert.doesNotMatch(workspace,/if\(!finalBuildAssessment\.professionalReady\|\|finalBuildAssessment\.templateFallbackAllowed!==false\)/,"release certification must not be required before the candidate can reach QA");
 assert.match(workspace,/phase:"engine_adapter_preflight"/);
 assert.match(workspace,/sideEffectsStarted:false/);
 assert.match(workspace,/setPendingGameBuild\(/);
 assert.match(workspace,/browserQaEvidence\?\.passed!==true/);
 assert.match(workspace,/creatorConfirmed:true/);
 assert.match(workspace,/completedFromStartToFinish:true/);
 assert.match(workspace,/finishedGame:true/);
 assert.match(workspace,/prototypeOnly:false/);
 assert.match(workspace,/await saveGameSupportFiles/);
 assert.doesNotMatch(workspace,/const prototypeSave=prototypeHtml/);
});
test("simple browser requests cannot bypass adapter preflight or the post-playtest release gate", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.doesNotMatch(workspace,/simpleBrowserPlatformer/);
 assert.doesNotMatch(workspace,/creatorDirected2DBrowser/);
 assert.match(workspace,/assessGameBuildPreflight\(projectSpec\)/);
 assert.match(workspace,/browserQaEvidence\?\.passed!==true/);
 assert.match(workspace,/completedFromStartToFinish:true/);
 assert.doesNotMatch(workspace,/browser2DStarterAvailable=true/);
 assert.doesNotMatch(workspace,/prototypeOnly:true/);
});
test("Game Studio playtests reopen only the playable artifact from the same production run", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 const start = workspace.indexOf('if(op.operation==="test_game")');
 const end = workspace.indexOf('const rawControls=', start);
 const branch = workspace.slice(start, end);
 assert.match(branch, /const productionRunId=String\(execution\.productionRunId\|\|"\"\)\s*;/);
 assert.match(branch, /String\(asset\.metadata\?\.productionRunId\|\|""\)===productionRunId/);
 assert.match(branch, /will not test a different game's file/);
});

test("chat-generated game artifacts pass integrity and live engine QA before being saved as finished", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace,/async function verifyGeneratedGame\(/);
  assert.match(workspace,/inspectStudioArtifactFile\(new File\(\[source\],name/);
  assert.match(workspace,/checked\.evidence\.status!=="verified"/);
  assert.match(workspace,/browserQaEvidence\?\.passed!==true/);
  assert.match(workspace,/qualityStatus:"verified"/);
  assert.match(workspace,/finishedGame:true/);
  assert.match(workspace,/prototypeOnly:false/);
  assert.match(workspace,/browserQa:browserQaEvidence/);
  const { createGameHtml } = await import("../src/studios/GameStudioEngine.js");
  const html = createGameHtml({title:"Coin Quest",mode:"platformer",instructions:"Move, jump, collect coins and reach the finish."});
  const file = new File([html],"Coin-Quest.html",{type:"text/html;charset=utf-8"});
  const { inspectStudioArtifactFile } = await import("../src/studios/StudioArtifactQuality.js");
  const checked = await inspectStudioArtifactFile(file,"games",{deliverableType:"playable-html5-game"});
  assert.equal(checked.valid,true,checked.errors?.join(", "));
  assert.equal(checked.evidence.gameType,"canvas");
});

test("Coin Quest may reach live QA through a connected runtime but cannot be saved before release checks", async () => {
  const { createGameProjectSpec, assessGameBuildRequirements, assessGameBuildPreflight } = await import("../src/studios/GameCreationArchitecture.js");
  const { readFile } = await import("node:fs/promises");
  const brief = "Create Coin Quest, a fully playable 2D platformer for desktop and Android browsers. Include movement, jumping, collectible coins, hazards, a finish flag, restart, touch controls, and save/resume progress.";
  const spec = createGameProjectSpec({ title:"Coin Quest", brief, targetPlatforms:["browser"], gameMode:"platformer" });
  const assessment = assessGameBuildRequirements(spec);
  const preflight = assessGameBuildPreflight(spec);
  assert.equal(spec.gameMode,"platformer");
  assert.equal(assessment.browser2DStarterAvailable,false);
  assert.equal(assessment.requiresEngineAdapter,true);
  assert.equal(assessment.professionalReady,false);
  assert.equal(assessment.templateFallbackAllowed,false);
  assert.equal(preflight.ready,true,"connected platformer adapters may build an unsaved candidate for live QA");
  const workspace=await readFile(new URL("../src/studios/GameProductionWorkspace.jsx",import.meta.url),"utf8");
  assert.match(workspace,/assessGameBuildPreflight\(projectSpec\)/);
  assert.match(workspace,/browserQaEvidence\?\.passed!==true/);
  assert.match(workspace,/completedFromStartToFinish:true/);
  assert.doesNotMatch(workspace,/prototypeOnly:true/);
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

test("explicit creator 2D browser brief still requires its dedicated production runtime", async () => {
 const { createGameProjectSpec, assessGameBuildRequirements } = await import("../src/studios/GameCreationArchitecture.js");
 const brief = "Create Subway Escape: Night Shift as a fully playable 2D horror game. Build Level 1 with an abandoned underground subway station, dark tunnels, flickering lights, a brass key, a hostile guard ordered to defend the emergency exit, a service baton, and a locked emergency exit. Make the guard aggressive and challenging. Include mobile controls, health, combat, objective tracking, and save/resume.";
 const spec = createGameProjectSpec({ title:"Subway Escape: Night Shift", brief, targetPlatforms:["browser"], requires3D:false });
 const assessment = assessGameBuildRequirements(spec);
 assert.deepEqual(spec.targetPlatforms, ["browser"]);
 assert.equal(assessment.browser3DStarterAvailable, false);
 assert.equal(assessment.requiresEngineAdapter, true, JSON.stringify({ genres:spec.genres, mode:spec.gameMode, assessment }));
 assert.equal(assessment.professionalReady, false);
 assert.equal(assessment.templateFallbackAllowed, false);
});

test("creator-directed browser games require connected adapters and pass browser QA plus manual playthrough before saving", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace,/assessGameBuildPreflight\(projectSpec\)/);
 assert.match(workspace,/phase:"engine_adapter_preflight"/);
 assert.match(workspace,/browserQaEvidence\?\.passed!==true/);
 assert.match(workspace,/completedFromStartToFinish:true/);
 assert.match(workspace,/No game or placeholder was created/);
 assert.doesNotMatch(workspace,/buildAssessment\.browser2DStarterAvailable=true/);
 assert.doesNotMatch(workspace,/buildAssessment\.requiresEngineAdapter=false/);
 assert.match(workspace,/gameEngineContractVersion/);
});
test("unsupported creator-defined genres remain adapter-required and cannot be mislabeled as playable 2D games", async () => {
 const { createGameProjectSpec, assessGameBuildRequirements } = await import("../src/studios/GameCreationArchitecture.js");
 const { createGameHtml } = await import("../src/studios/GameStudioEngine.js");
 const spec = createGameProjectSpec({ title: "Sky Kingdom", brief: "Create an original open-world sky kingdom RPG with flying mounts, quests and faction diplomacy." });
 const assessment = assessGameBuildRequirements(spec);
 assert.equal(spec.gameMode, "custom");
 assert.equal(assessment.browser2DStarterAvailable, false);
 assert.equal(assessment.requiresEngineAdapter, true);
 assert.equal(assessment.browser3DStarterAvailable, false);
 assert.equal(assessment.professionalReady, false);
});


test("explicit original 2D browser briefs still require a dedicated production engine", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace,/explicitBrowser2DRequest/);
 assert.match(workspace,/requires3D:\(explicitBrowser2DRequest\|\|crossDeviceBrowserRequest\)\?false/);
 assert.doesNotMatch(workspace,/creatorDirected2DBrowser/);
 const architecture = await readFile(new URL("../src/studios/GameCreationArchitecture.js", import.meta.url), "utf8");
 assert.match(architecture,/browser2DStarterAvailable: false/);
 assert.match(workspace,/assessGameBuildPreflight\(projectSpec\)/);
 assert.match(workspace,/browserQaEvidence\?\.passed!==true/);
 assert.doesNotMatch(workspace,/buildAssessment\.browser2DStarterAvailable=true/);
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

test("saved-game playtest lookup accepts only a certified finished game from the exact production run", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 const start = workspace.indexOf('if(op.operation==="test_game"){');
 const branch = start >= 0 ? workspace.slice(start, start + 5000) : "";
 assert.ok(start >= 0 && branch.includes("Saved game reopened."), "saved-game playtest branch must exist and reopen the selected artifact");
 assert.ok(branch.includes('asset.metadata?.deliverableType==="playable-html5-game"'), "only the finished game artifact is eligible for retesting");
  assert.ok(branch.includes('asset.metadata?.finishedGame===true'), "the saved game must carry finished-game certification");
  assert.ok(branch.includes('asset.metadata?.prototypeOnly!==true'), "prototypes must never be eligible for retesting");
 assert.ok(branch.includes('String(asset.metadata?.productionRunId||"")===productionRunId'), "playtest must remain scoped to the same production run");
 assert.ok(branch.includes("will not test a different game's file"), "must reject another game's saved file");
});


test("recovered Game Studio execution uses the durable brief and restores its requested title", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace, /resolveCreatorGameBrief\(execution,p,next\.instructions\)/);
 assert.match(workspace, /resolveCreatorGameBrief/);
 assert.match(workspace, /const creatorBrief=resolveCreatorGameBrief/);
 assert.match(workspace, /const explicitBriefTitle=creatorBrief\.match/);
 assert.match(workspace, /if\(explicitBriefTitle\)next\.title=explicitBriefTitle/);
 assert.match(workspace, /rather than inventing a default title/);
  assert.doesNotMatch(workspace, /My NYX Game/);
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
 assert.match(game, /const creatorBrief=resolveCreatorGameBrief\(execution,p,next\.instructions\)/);
 assert.match(game, /creatorDirected:true/);
 assert.match(game, /createGameHtml\(\{\.\.\.next,brief:creatorBrief,gameDesign:next\.gameDesign,levelCampaign,creatorDirected:true/);
 assert.match(engine, /if \(creatorDirected\)/);
 assert.match(engine, /attachGenreEngineRuntime/);
 assert.match(game, /verifyGeneratedGame\(finishedGameHtml/);
 assert.match(game, /productionRunId:execution\.productionRunId/);
 assert.match(game, /await confirmStudioAssetHandoff\(onProjectSaved,asset,manualTestSession\.executionId\)/);
 assert.match(game, /setPreviewHtml\(finishedGameHtml\)/);
 assert.match(game, /setPendingGameBuild\(/);
 assert.match(game, /creator-attested-manual-playthrough/);
 assert.match(game, /onOperationCompleted\?\.\(\{studioId:"games",operation:manualTestSession\.completionOperation/);
 assert.match(game, /onOperationFailed\?\.\(\{studioId:"games",operation:manualTestSession\.completionOperation/);
 assert.match(game, /will not test a different game's file/);
});

test("phone-and-computer requests preserve browser targets and still require post-build QA before saving", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace,/crossDeviceBrowserRequest=\/\\b\(phone\|mobile\|android\|iphone\|ipad\|computer\|desktop\)\\b\/i\.test\(creatorBrief\)/);
 assert.match(workspace,/requestedTargetPlatforms=\(browserPlatformerRequest\|\|explicitBrowser2DRequest\|\|crossDeviceBrowserRequest\)\?\["browser"\]/);
 assert.match(workspace,/requires3D:\(explicitBrowser2DRequest\|\|crossDeviceBrowserRequest\)\?false/);
 assert.doesNotMatch(workspace,/creatorDirected2DBrowser/);
 assert.match(workspace,/assessGameBuildPreflight\(projectSpec\)/);
 assert.match(workspace,/browserQaEvidence\?\.passed!==true/);
 assert.match(workspace,/completedFromStartToFinish:true/);
});
test("3D player uses a supplied human character model and blocks instead of showing a fake box person", async () => {
 const { createGame3DHtml } = await import("../src/studios/Game3DEngine.js");
 const html = createGame3DHtml({
  title: "Human character verification",
  runtimeAssets: { version: 1, assets: [{ id: "subway-survivor-human.glb", filename: "subway-survivor-human.glb", meshes: [] }] }
 });
 assert.match(html, /playerModelAssetId/);
 assert.match(html, /subway-survivor-human\.glb/);
 assert.match(html, /drawRuntimeModel\(pv,\{assetId,x,y,z,scaleX:\.78,scaleY:1\.7,scaleZ:\.78,animationClip:moving\?'walk':'idle'\}\)/);
 assert.match(html, /Human character model required/);
 assert.doesNotMatch(html, /drawBox\(pv,x,y\+1\.57\+bob/);
});

test("3D creator brief can explicitly identify the human protagonist model asset", async () => {
 const { createGame3DHtml } = await import("../src/studios/Game3DEngine.js");
 const html = createGame3DHtml({
  playerModelAssetId: "protagonist-human",
  runtimeAssets: { version: 1, assets: [{ id: "protagonist-human", filename: "hero.glb", meshes: [] }] }
 });
 assert.match(html, /playerModelAssetId/);
 assert.match(html, /protagonist-human/);
});

test("generated GLB assets are stored with a bucket-approved binary MIME type without changing their bytes or filenames", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.ok(workspace.includes('item.file.type==="model/gltf-binary"||item.file.name.toLowerCase().endsWith(".glb")?new File([item.file],item.file.name,{type:"application/octet-stream"})'));
 assert.ok(workspace.includes('originalMimeType:item.file.type||"model/gltf-binary"'));
});

test("3D finished-game assets are saved only after engine QA and creator playthrough pass", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 const button = workspace.indexOf("disabled={busy||!pendingGameBuild||browserQaEvidence?.passed!==true}");
 const supportSave = workspace.indexOf("await saveGameSupportFiles", button);
 const playableSave = workspace.indexOf("const asset=await saveProjectAsset", supportSave);
 assert.ok(button>=0&&supportSave>button&&playableSave>supportSave,"finished assets must be saved after both QA and playthrough confirmation");
 assert.match(workspace,/browserQa:browserQaEvidence/);
 assert.match(workspace,/finishedGame:true/);
 assert.match(workspace,/prototypeOnly:false/);
});
test("Subway survival gameplay requires the service baton, preserves key and baton state, and provides collision and atmospheric audio", async () => {
 const { readFile } = await import("node:fs/promises");
 const engine = await readFile(new URL("../src/studios/Game3DEngine.js", import.meta.url), "utf8");
 assert.match(engine, /subwayBaton=\{x:Number\(subwayInteractables\.baton\?\.x\?\?-3\),z:Number\(subwayInteractables\.baton\?\.z\?\?-4\),collected:false\}/);
 assert.match(engine, /if\(attack&&subwayBaton\.collected/);
 assert.match(engine, /batonCollected:subwayBaton\.collected/);
 assert.match(engine, /subwayBaton\.collected=p\.subway\.batonCollected===true/);
 assert.match(engine, /x>-2\.2&&x<2\.2&&z<-2&&z>-23/);
 assert.match(engine, /function ensureSubwayAudio\(\)/);
 assert.match(engine, /playSubwaySfx\('whisper'\)/);
 assert.match(engine, /playSubwaySfx\('guardStep'\)/);
});

test("the 3D runtime asset compiler is bundled statically so Cloudflare previews do not depend on a missing lazy chunk", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace, /import \{ compileGame3DRuntimeAssets \} from "\.\/Game3DRuntimeAssetCompiler\.js"/);
 assert.doesNotMatch(workspace, /import\("\.\/Game3DRuntimeAssetCompiler\.js"\)/);
 assert.match(workspace, /compileGame3DRuntimeAssets\(assets,\{rigs:\[\]\}\)/);
});

test("generated subway scene objects are preserved in the saved project specification and scene graph", async () => {
 const { readFile } = await import("node:fs/promises");
 const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspace, /buildSpec=createGameProjectSpec\(\{\.\.\.projectSpec,sceneBlueprint:buildScene,assetManifest:createGame3DAssetManifest\(buildAssets\)/);
 assert.match(workspace, /buildOptions=\{\.\.\.next,instructions:creatorBrief,playerModelAssetId:survivor\.id,scene:buildScene/);
});

test("production builds preserve identifiers used by the self-serialized standalone game runtime", async () => {
 const { readFile } = await import("node:fs/promises");
 const config = await readFile(new URL("../vite.config.js", import.meta.url), "utf8");
 assert.match(config, /minifyIdentifiers:\s*false/);
 const { buildGameRuntimeScript } = await import("../src/studios/GameRuntimeSystems.js");
 const runtime = buildGameRuntimeScript();
 assert.match(runtime, /function createGameRuntime/);
});
