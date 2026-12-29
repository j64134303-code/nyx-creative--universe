import { readFile } from "node:fs/promises";
import { createGame3DHtml } from "../src/studios/Game3DEngine.js";
import { createGameSceneBlueprint, createSubwayEscapeWorldBlueprint, addGameSceneObject, updateGameSceneObject, removeGameSceneObject, validateGameSceneBlueprint } from "../src/studios/GameSceneBuilder.js";
import { createGameProjectSpec, buildGamePublishingPlan } from "../src/studios/GameCreationArchitecture.js";
import { planGameStreamTopology } from "../src/studios/GameLiveStreaming.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createGameHtml, buildGameFile, GAME_MODES, resolveGameEngineMode } from "../src/studios/GameStudioEngine.js";
import { createSolvablePuzzleTiles } from "../src/studios/GameGenrePlayableEngines.js";
import { createGameSimulation } from "../src/studios/GameAdvancedSystems.js";
import { createGameRuntime, buildGameRuntimeScript } from "../src/studios/GameRuntimeSystems.js";
import { generateWorldChunk } from "../src/studios/GameWorldGeneration.js";

test("Subway Escape brass key is reachable and not embedded inside the service-corridor wall", () => {
  const scene = createSubwayEscapeWorldBlueprint();
  const key = scene.worldLayout.interactables.key;
  const blocked = scene.objects.filter(object => object.solid &&
    Math.abs(key.x - object.x) < object.scaleX + 0.32 &&
    Math.abs(key.z - object.z) < object.scaleZ + 0.32);
  assert.deepEqual(blocked.map(object => object.id), [], "the brass key must not spawn inside a solid scene object");
  assert.ok(key.x > -14.8, "the brass key must remain on the player-accessible east side of the solid service-corridor wall");
  assert.ok(Math.hypot(key.x - (-14), key.z - (-30)) >= 7, "the brass key must be separated from the baton pickup so objectives cannot trigger together");
  assert.ok(Math.hypot(key.x - (-13), key.z - (-39)) <= 0.1, "the brass key must sit at the verified open service-corridor pickup point");
});

test("sliding puzzle shuffles only through legal moves, so every generated board is solvable", () => {
  const samples = [0, 0.17, 0.33, 0.51, 0.72, 0.94];
  for (const sample of samples) {
    const tiles = createSolvablePuzzleTiles(() => sample, 160);
    assert.equal(tiles.length, 16);
    assert.deepEqual(tiles.map(tile => tile.v).sort((a, b) => a - b), Array.from({ length: 16 }, (_, index) => index));
    const positions = new Map(tiles.map((tile, index) => [tile.v, index]));
    let inversions = 0;
    const numbered = tiles.filter(tile => tile.v !== 0).map(tile => tile.v);
    for (let i = 0; i < numbered.length; i += 1) {
      for (let j = i + 1; j < numbered.length; j += 1) if (numbered[i] > numbered[j]) inversions += 1;
    }
    const blankRowFromBottom = 4 - Math.floor(positions.get(0) / 4);
    assert.equal((inversions + blankRowFromBottom) % 2, 1, "4x4 puzzle parity must match the solved board");
  }
  const html = createGameHtml({ mode: "puzzle" });
  assert.match(html, /objects=shufflePuzzleTiles\(\)/);
  assert.match(html, /const shufflePuzzleTiles=function createSolvablePuzzleTiles/);
});

test("game engine exports a playable standalone HTML5 canvas game", async () => {
  const html=createGameHtml({title:"NYX Adventure",mode:"topdown",instructions:"Explore the world"});
  assert.match(html,/<!doctype html>/i);
  assert.match(html,/<canvas id="game"/);
  assert.match(html,/requestAnimationFrame\(loop\)/);
  assert.match(html,/data-key="TouchUp"/);
  assert.match(html,/id="restart"/);
  const file=buildGameFile({title:"NYX Adventure"});
  assert.equal(file.type,"text/html;charset=utf-8");
  assert.match(await file.text(),/NYX Adventure/);
});

test("game engine includes core and specialist playable browser modes", () => {
  for(const id of ["collect","runner","topdown","platformer","shooter","survival","racing","puzzle","tower-defense","stealth","tactical","rhythm","management","board","fighting"]) assert.ok(GAME_MODES.some(item=>item.id===id));
  for(const mode of GAME_MODES){
    if(mode.id==="custom"){
      assert.throws(()=>createGameHtml({mode:mode.id}),/must declare their dedicated genre engine/);
      continue;
    }
    const html=createGameHtml({mode:mode.id});
    assert.match(html,/<!doctype html>/i,mode.id+" must export standalone HTML");
    assert.match(html,/<script>/,mode.id+" must include playable game logic");
    assert.match(html,/<button\b/,mode.id+" must expose player controls");
    assert.match(html,/NYX_GAME_ENGINES/,mode.id+" must attach its dedicated genre engine");
  }
});

test("game export escapes title and instructions and validates colours", () => {
  const html=createGameHtml({title:'<script>alert("x")</script>',instructions:'<img src=x onerror=alert(1)>',playerColor:"red"});
  assert.ok(!html.includes('<script>alert("x")</script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes("#a78bfa"));
});

test("unsupported game modes are blocked instead of silently becoming a different game", () => {
  const resolved = resolveGameEngineMode("open-world-rpg");
  assert.equal(resolved.supported, false);
  assert.match(resolved.reason, /matching engine adapter/i);
  assert.throws(() => createGameHtml({ mode: "open-world-rpg" }), /No built-in 2D gameplay engine is connected/);
  assert.throws(() => createGameHtml({ mode: "custom" }), /must declare their dedicated genre engine/);
  assert.match(createGameHtml(), /"mode":"collect"/);
});


test("runner and platformer use grounded jump physics and mobile touch jump controls",()=>{
 const runner=createGameHtml({mode:"runner"});
 assert.match(runner,/jumpQueued=false/);
 assert.match(runner,/if\(jumpQueued&&player\.grounded\)/);
 assert.match(runner,/player\.vy=Math\.min\(14,player\.vy\+\.42\)/);
 assert.match(runner,/TouchUp/);
 assert.doesNotMatch(runner,/frame%70===0/);
 const platformer=createGameHtml({mode:"platformer"});
 assert.match(platformer,/function jump\(\)\{if\(player\.onGround&&!ended\)/);
 assert.match(platformer,/gravity=\.62/);
 assert.match(platformer,/data-jump/);
 assert.match(platformer,/keydown/);
});

test("2D platformer collects every coin and gates the finish flag until the level is complete", () => {
  const html = createGameHtml({ mode: "platformer", instructions: "Move, jump, collect coins and reach the finish." });
  assert.match(html, /const coinsStart=\[/);
  assert.match(html, /coin\.taken=true/);
  assert.match(html, /coins\.every\(c=>c\.taken\)/);
  assert.match(html, /LEVEL COMPLETE!/);
  assert.match(html, /Collect all 7 coins to unlock the finish flag/);
  const start = html.indexOf("<script>") + 8;
  const end = html.indexOf("</script>", start);
  assert.doesNotThrow(() => new Function(html.slice(start, end)), "platformer game script must parse");
});

test("2D platformer restores saved coins, lives, player position and completed state",()=>{
 const html=createGameHtml({mode:"platformer"});
 assert.match(html,/function saveProgress\(force=false\)/);
 assert.match(html,/function restoreProgress\(payload\)/);
 assert.match(html,/NYX_GAME_RESTORE_PROGRESS/);
 assert.match(html,/coins=coinsStart\.map/);
 assert.match(html,/won=payload\.won===true/);
 assert.match(html,/saveProgress\(true\)/);
 const start=html.indexOf("<script>")+8,end=html.indexOf("</script>",start);
 assert.doesNotThrow(()=>new Function(html.slice(start,end)),"resumable platformer script must parse");
});

test("2D shooter is a playable browser mode with firing and enemy waves", () => {
  const html = createGameHtml({ mode: "shooter" });
  assert.match(html, /shootQueued/);
  assert.match(html, /bullets\.push/);
  assert.match(html, /Enemies stopped/);
  assert.match(html, /Fire \/ Action/);
});

test("2D survival is a playable browser mode with pursuing enemies and health", () => {
  const html = createGameHtml({ mode: "survival" });
  assert.match(html, /distance=Math\.max/);
  assert.match(html, /Health: /);
  assert.match(html, /Survival ended/);
});

test("3D browser engine exports a standalone WebGL prototype with mobile controls", () => {
  const html = createGame3DHtml({ title: "NYX 3D Quest" });
  assert.match(html, /getContext\('webgl'/);
  assert.match(html, /Playable 3D game world/);
  assert.match(html, /perspective\(/);
  assert.match(html, /requestAnimationFrame\(tick\)/);
  assert.match(html, /data-key="TouchUp"/);
  assert.match(html, /id="restart"/);
  assert.match(html, /new Float32Array\(\[/);
  const cube = html.match(/const cube=new Float32Array\(\[([^\]]+)\]\)/);
  assert.equal(cube?.[1].split(",").length, 108, "3D cube must contain 36 triangle vertices");
  assert.match(html, /drawArrays\(gl\.TRIANGLES,0,36\)/);
  assert.match(html, /function drawPlayerCharacter/);
  assert.match(html, /runtime\.createCharacter/);
  assert.match(html, /runtime\.sampleCharacterAnimation/);
  assert.match(html, /terrainCache\.size>64/);
  assert.match(html, /cameraYaw/);
  assert.match(html, /cameraPitch/);
  assert.match(html, /cameraDistance/);
  assert.match(html, /canvas\.addEventListener\('pointermove'/);
  assert.match(html, /createPhysicsWorld3D/);
  assert.match(html, /physics3D\.setBodyState/);
  assert.match(html, /physics3D\.applyImpulse/);
  assert.match(html, /physics3D\.step\(1\/60\)/);
  assert.match(html, /NYX_GAME_LOCAL_INPUT/);
  assert.match(html, /NYX_GAME_REMOTE_INPUT/);
  assert.match(html, /NYX_GAME_REMOTE_LEAVE/);
  assert.match(html, /Drag the world to orbit the camera/);

  const scriptStart = html.indexOf("<script>") + 8;
  const scriptEnd = html.indexOf("</script>", scriptStart);
  const script = html.slice(scriptStart, scriptEnd);
  assert.ok(scriptStart >= 8 && scriptEnd > scriptStart, "standalone 3D HTML must contain its game script");
  assert.doesNotThrow(() => new Function(script), "generated WebGL game script must parse");
});

test("3D prototype embeds the reusable runtime for quest progression, inventory, health and NPC behaviour", () => {
  const html = createGame3DHtml({ title: "NYX Living World", instructions: "Explore, defend the village and collect signals." });
  assert.match(html, /const createGameRuntime = function createGameRuntime/);
  assert.match(html, /runtime\.movePlayer/);
  assert.match(html, /runtime\.collect\('signal-shard'/);
  assert.match(html, /runtime\.completeQuest\('collect-signals'/);
  assert.match(html, /runtime\.spawnNpc/);
  assert.match(html, /runtime\.damagePlayer/);
  assert.match(html, /Quest: /);
});

test("2D game prototype exposes safe local controls and remote multiplayer avatars", () => {
  const html = createGameHtml({ mode: "topdown" });
  assert.match(html, /NYX_GAME_LOCAL_INPUT/);
  assert.match(html, /NYX_GAME_REMOTE_INPUT/);
  assert.match(html, /NYX_GAME_REMOTE_LEAVE/);
  assert.match(html, /moveRemotePlayers/);
  assert.match(html, /remotePlayers\.set/);
  const start = html.indexOf("<script>") + 8;
  const end = html.indexOf("</script>", start);
  assert.doesNotThrow(() => new Function(html.slice(start, end)), "2D multiplayer game script must parse");
});

test("Game Studio infers 3D from the creator brief and routes finished builds through WebGL", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  const engine3d = await readFile(new URL("../src/studios/Game3DEngine.js", import.meta.url), "utf8");
  const genreRuntime = await readFile(new URL("../src/studios/GameGenreEngineRuntime.js", import.meta.url), "utf8");
  assert.doesNotMatch(workspace, /nyx-game-dimension/);
  assert.match(workspace, /const is3D=Boolean\(projectSpec\.requires3D/);
  assert.match(workspace, /createGame3DHtml\(buildOptions\)/);
  assert.match(workspace, /creatorDirected:true/);
  assert.match(engine3d, /buildGameGenreRuntimeScript/);
  assert.match(genreRuntime, /NYX_GAME_ENGINE_QA_RESULT/);
});

test("3D scene builder validates and edits reusable world objects", () => {
  const initial = createGameSceneBlueprint({ biome: "volcanic", lighting: "night", objects: [{ id: "tree-a", type: "tree", x: 2, z: -4 }] });
  assert.equal(initial.biome, "volcanic");
  assert.equal(initial.lighting, "night");
  const added = addGameSceneObject(initial, "crystal");
  assert.equal(added.objects.length, 2);
  assert.equal(added.objects[1].interactive, true);
  const crystal = added.objects[1];
  const moved = updateGameSceneObject(added, crystal.id, { x: 12, scaleY: 3 });
  assert.equal(moved.objects[1].x, 12);
  assert.equal(moved.objects[1].scaleY, 3);
  const removed = removeGameSceneObject(moved, "tree-a");
  assert.equal(removed.objects.length, 1);
  const readded = addGameSceneObject(removed, "crystal");
  assert.notEqual(readded.objects[0].id, readded.objects[1].id);
  assert.equal(validateGameSceneBlueprint(removed).valid, true);
});

test("3D standalone build embeds biome, lighting, gravity and editable scene objects", () => {
  const html = createGame3DHtml({
    title: "Scene Builder Test",
    scene: { biome: "alien", lighting: "sunset", gravity: 12, objects: [
      { id: "tree", type: "tree", x: 4, y: 0, z: -8, color: "#4b9b62" },
      { id: "tower", type: "building", x: -5, y: 0, z: -12, scaleX: 2, scaleY: 3, scaleZ: 2 }
    ] }
  });
  assert.match(html, /"biome":"alien"/);
  assert.match(html, /"lighting":"sunset"/);
  assert.match(html, /"gravity":12/);
  assert.match(html, /drawSceneObject/);
  assert.match(html, /C\.scene\.objects/);
  assert.match(html, /C\.scene\.gravity/);
  const start = html.indexOf("<script>") + 8;
  const end = html.indexOf("</script>", start);
  assert.doesNotThrow(() => new Function(html.slice(start, end)));
});

test("Game Studio exposes editable scene builder controls in 3D mode", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /3D scene builder/);
  assert.match(workspace, /nyx-scene-biome/);
  assert.match(workspace, /nyx-scene-lighting/);
  assert.match(workspace, /Object library/);
  assert.match(workspace, /updateGameSceneObject/);
  assert.match(workspace, /buildGame3DFile/);
});

test("3D game project specification preserves its editable scene blueprint", () => {
  const scene = createGameSceneBlueprint({ biome: "desert", lighting: "night", objects: [{ id: "lamp-a", type: "lamp", x: 3, z: -7 }] });
  const spec = createGameProjectSpec({ title: "Dune Quest", brief: "A 3D exploration game", requires3D: true, sceneBlueprint: scene });
  assert.equal(spec.sceneBlueprint.biome, "desert");
  assert.equal(spec.sceneBlueprint.lighting, "night");
  assert.equal(spec.sceneBlueprint.objects[0].id, "lamp-a");
});

test("3D prototype includes scene collision and collectible interaction logic", () => {
  const html = createGame3DHtml({ scene: { objects: [{ id: "wall", type: "building", x: 0, z: -4, solid: true }, { id: "gem", type: "crystal", x: 2, z: -8 }] } });
  assert.match(html, /function collidesAt/);
  assert.match(html, /collectedSceneObjects/);
  assert.match(html, /object\.type==='crystal'\?'crystal-shard'/);
  assert.match(html, /runtime\.collect\(/);
});


test("integrated game simulation coordinates physics, destructible worlds, NPC perception and bounded AI", () => {
  const simulation=createGameSimulation({seed:"level-five-test",gravityY:0,fixedStep:1/60});
  assert.equal(simulation.addBody({id:"player",x:0,y:1,z:0}).ok,true);
  assert.equal(simulation.addBody({id:"wall",x:0,y:0,z:0,static:true}).ok,true);
  assert.equal(simulation.addDestructible({id:"gate",maxHealth:20,fragments:2}).ok,true);
  assert.equal(simulation.addAgent({id:"guard",position:{x:0,y:0,z:0},faction:"enemy"}).ok,true);
  assert.equal(simulation.registerBehaviour("guard-brain",{root:"root",nodes:{root:{type:"condition",key:"hasTarget"}}}).ok,true);
  const ai=simulation.runBehaviour("guard-brain",{target:true},{hasTarget:context=>context.target});
  assert.equal(ai.status,"success");
  const damage=simulation.damageObject("gate",25,"player");
  assert.equal(damage.destroyed,true);
  const frame=simulation.step(1/60,{guard:[{id:"player",position:{x:0,y:0,z:4},hostile:true}]});
  assert.equal(frame.ok,true);
  assert.equal(frame.tick,1);
  assert.equal(frame.observations[0].state,"alert");
  const snapshot=simulation.snapshot();
  assert.equal(snapshot.schemaVersion,1);
  assert.equal(snapshot.destructibleWorld.objects[0].state,"destroyed");
  assert.ok(snapshot.physics.bodies.some(body=>body.id==="player"));
  assert.ok(simulation.getEvents().some(event=>event.type==="world-object-destroyed"));
});

test("the core game runtime exposes the integrated simulation and standalone script", () => {
  const runtime=createGameRuntime({seed:"runtime-simulation"});
  const simulation=runtime.createSimulation({gravityY:0});
  assert.equal(simulation.addBody({id:"runtime-player"}).ok,true);
  assert.match(buildGameRuntimeScript(),/const createGameSimulation=/);
});

test("2D and 3D games respond to Play Station pause, resume and restart controls",()=>{
 const twoD=createGameHtml({mode:"topdown"});
 const threeD=createGame3DHtml({title:"Play Station 3D"});
 for(const html of [twoD,threeD]){
  assert.match(html,/NYX_GAME_PAUSE/);
  assert.match(html,/NYX_GAME_RESUME/);
  assert.match(html,/NYX_GAME_RESTART/);
 }
});


test("3D standalone runtime streams deterministic terrain in bounded 16-cell chunks", () => {
  const html = createGame3DHtml({ title: "Chunk Stream Test" });
  assert.match(html, /runtime\.generateWorldChunk\(\{chunkX,chunkZ,size:chunkSize\}\)/);
  assert.match(html, /chunkSize=16/);
  assert.match(html, /terrainCache\.size>64/);
  assert.match(html, /localZ\*chunk\.size\+localX/);
  const start = html.indexOf("<script>") + 8;
  const end = html.indexOf("</script>", start);
  assert.doesNotThrow(() => new Function(html.slice(start, end)), "chunk-streaming 3D runtime must parse");
});


test("3D rig editor exposes quaternion, scale and normalized vertex influence authoring", async () => {
  const editor = await readFile(new URL("../src/studios/Game3DRigEditor.jsx", import.meta.url), "utf8");
  const skeleton = await readFile(new URL("../src/studios/Game3DSkeletonSystem.js", import.meta.url), "utf8");
  assert.match(editor, /Quaternion/);
  assert.match(editor, /Rest scale/);
  assert.match(editor, /Vertex skin-weight authoring/);
  assert.match(editor, /normalizeGame3DSkinWeights/);
  assert.match(skeleton, /skinWeights/);
});


test("2D and 3D standalone games emit resumable progress and accept restored snapshots", () => {
  const twoD = createGameHtml({ mode: "topdown" });
  const threeD = createGame3DHtml({ title: "Resume World" });
  for (const html of [twoD, threeD]) {
    assert.match(html, /NYX_GAME_PROGRESS/);
    assert.match(html, /NYX_GAME_RESTORE_PROGRESS/);
    const start = html.indexOf("<script>") + 8;
    const end = html.indexOf("</script>", start);
    assert.doesNotThrow(() => new Function(html.slice(start, end)));
  }
  assert.match(twoD, /dimension:"2d"/);
  assert.match(threeD, /dimension:'3d'/);
  assert.match(threeD, /runtime\.load\(\{schemaVersion:1,state:\{\.\.\.restoredState,player:\{\.\.\.restoredState\.player,x,z\}\}\}\)/,
    "3D save restoration must teleport to the exact saved coordinates, not use movement capped at 10 units");
});

test("Play Station saves progress to the private project asset and restores it on launch", async () => {
  const station = await readFile(new URL("../src/studios/PlayStation.jsx", import.meta.url), "utf8");
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  const progress = await readFile(new URL("../src/studios/GameProgress.js", import.meta.url), "utf8");
  assert.match(station, /updateProjectAssetMetadata\(\{ assetId: game.id, metadata: \{ gameProgress: record \} \}\)/);
  assert.match(station, /NYX_GAME_PROGRESS/);
  assert.match(station, /NYX_GAME_RESTORE_PROGRESS/);
  assert.match(station, /pagehide/);
  assert.match(station, /Continue/);
  assert.match(station, /refreshProjectAssetUrl/);
  assert.match(station, /window\.localStorage\.setItem/);
  assert.match(station, /pendingSync: true/);
  assert.match(station, /Local progress found/);
  assert.match(station, /window\.indexedDB/);
  assert.match(station, /cacheGameHtml/);
  assert.match(station, /readCachedGameHtml/);
  assert.match(station, /navigator\.onLine === false/);
  assert.match(station, /window\.addEventListener\("online", syncWhenOnline\)/);
  assert.match(station, /fetch\(launchGame\.signedUrl\)/);
  assert.match(station, /onLoad=\{restoreGameProgress\}/);
  assert.match(station, /void persistGameProgress\(selected\)/);
  assert.match(progress, /MAX_PROGRESS_BYTES/);
  assert.match(progress, /normalizeGameProgress/);
});


test("2D and 3D standalone engines support configurable offline local co-op seats and gamepads", () => {
  const twoD = createGameHtml({ mode: "topdown", localPlayers: 4 });
  const threeD = createGame3DHtml({ title: "Local Party World", localPlayers: 4 });
  for (const html of [twoD, threeD]) {
    assert.match(html, /Offline local party: 4 player\(s\)/);
    assert.match(html, /navigator\.getGamepads/);
    assert.match(html, /localParty/);
    const start = html.indexOf("<script>") + 8;
    const end = html.indexOf("</script>", start);
    assert.doesNotThrow(() => new Function(html.slice(start, end)));
  }
  assert.match(twoD, /"localPlayers":4/);
  assert.match(threeD, /"localPlayers":4/);
  assert.match(twoD, /ArrowLeft/);
  assert.match(twoD, /"j","J"/);
  assert.match(threeD, /TouchUp/);
});

test("offline local co-op player positions are included in saved progress", () => {
  const twoD = createGameHtml({ mode: "topdown", localPlayers: 3 });
  const threeD = createGame3DHtml({ localPlayers: 3 });
  assert.match(twoD, /localPlayers:localParty\.map/);
  assert.match(threeD, /localPlayers:localParty\.map/);
  assert.match(threeD, /runtimeState:runtime\.save\(\)/);
  assert.match(threeD, /runtime\.load\(p\.runtimeState\)/);
  assert.match(twoD, /p\.localPlayers\.slice/);
  assert.match(threeD, /p\.localPlayers\.slice/);
});


test("specialist board games support two local human players instead of forcing an AI rival", () => {
  const html = createGameHtml({ mode: "board", localPlayers: 2 });
  assert.match(html, /Local seats: 2/);
  assert.match(html, /activeMark/);
  assert.match(html, /NYX_GAME_PROGRESS/);
  assert.match(html, /NYX_GAME_RESTORE_PROGRESS/);
  assert.match(html, /specialistState/);
  assert.match(html, /C\.localPlayers>=2/);
  assert.match(html, /Player \"\+\(activeMark===\"X\"\?1:2\)/);
  const start = html.indexOf("<script>") + 8;
  const end = html.indexOf("</script>", start);
  assert.doesNotThrow(() => new Function(html.slice(start, end)));
});

test("2D online player one relays gamepad input and preserves touch controls in local co-op", () => {
  const html = createGameHtml({ mode: "topdown", localPlayers: 4 });
  assert.match(html, /const gamepadNetworkKeys=new Set\(\)/);
  assert.match(html, /emitNetworkKey\(key,true,"gamepad"\)/);
  assert.match(html, /emitNetworkKey\(key,false,"gamepad"\)/);
  assert.match(html, /source==="keyboard"&&C\.localPlayers>1/);
  assert.match(html, /emitNetworkKey\(key,true,"touch"\)/);
});

test("Game Studio uses a host-authorized LiveKit admin endpoint for SFU participant removal", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  const admin = await readFile(new URL("../supabase/functions/nyx-livekit-admin/index.ts", import.meta.url), "utf8");
  assert.match(workspace, /supabase\.functions\.invoke\("nyx-livekit-admin"/);
  assert.match(workspace, /Viewer persistently banned from this room/);
  assert.match(admin, /HOST_ONLY_ACTION/);
  assert.match(admin, /makeRoomService\(\)\.removeParticipant\(roomCode, targetUserId\)/);
});

test("Game Studio publishing targets and monetization selections feed the saved distribution plan", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  const spec = createGameProjectSpec({ title: "Cross Platform Quest", targetPlatforms: ["browser", "android", "windows"], monetization: ["premium purchase", "optional purchases"] });
  const plan = buildGamePublishingPlan(spec);
  assert.match(workspace, /nyx-game-publish-platforms/);
  assert.match(workspace, /saveGameSupportFiles\(\{projectId,spec:pendingGameBuild\.spec/);
  assert.match(workspace, /buildGamePublishingPlan\(spec\)/);
  assert.match(plan, /itch\.io/);
  assert.match(plan, /Google Play/);
  assert.match(plan, /Steam/);
  assert.match(plan, /premium purchase/);
  assert.match(plan, /optional purchases/);
});

test("LiveKit client code is lazy-loaded only when a live stream is started", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(workspace, /import \{ createGameLiveKitAdapter \} from/);
  assert.match(workspace, /await import\("\.\/GameLiveKitAdapter\.js"\)/);
  assert.match(workspace, /liveStreamSetupRef/);
});

test("streaming audience targets select SFU infrastructure instead of imposing a four-viewer product cap", async () => {
  const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
  const twelveWithoutSfu = planGameStreamTopology({ audience: "private", requestedViewers: 12, sfuAvailable: false });
  const twelveWithSfu = planGameStreamTopology({ audience: "private", requestedViewers: 12, sfuAvailable: true });
  assert.equal(twelveWithoutSfu.mode, "infrastructure-required");
  assert.deepEqual(twelveWithoutSfu.required, ["SFU"]);
  assert.equal(twelveWithSfu.mode, "sfu");
  assert.match(workspace, /nyx-game-stream-viewers/);
  assert.match(workspace, /streamPlan\.requiresInfrastructure/);
  assert.match(workspace, /NYX has no fixed viewer ceiling/);
});

test("tower-defense placement uses the actual pointer event and management mode exposes its economy actions", () => {
  const tower = createGameHtml({ mode: "tower-defense" });
  const management = createGameHtml({ mode: "management" });
  assert.match(tower, /const rect=canvas\.getBoundingClientRect\(\),x=\(e\.clientX-rect\.left\)/);
  assert.doesNotMatch(tower, /\(event\.clientX-rect\.left\)/);
  assert.match(tower, /placed\.push\(\{x,y,cool:0\}\)/);
  assert.match(management, /button\("Plant crop",.*"plant"\)/);
  assert.match(management, /button\("Harvest",.*"harvest"\)/);
  assert.match(management, /b\.dataset\.cmd=cmd/);
  assert.match(management, /player\.coins-=2;player\.energy--;player\.crops\+\+/);
  assert.match(management, /player\.coins\+=player\.crops\*3/);
});

test("creator-directed supported genres use their dedicated engine while unknown genres fail closed",()=>{
 const scenarios=[
  {mode:"horror",title:"The Flooded Ward",brief:"Explore a flooded hospital ward, hide from the thing in the corridor, find the pump key and escape through the service hatch.",design:{world:"Flooded hospital ward",entities:[{id:"creature",name:"The corridor creature",kind:"enemy",x:610,y:180},{id:"key",name:"Pump room key",kind:"item",x:280,y:250},{id:"hatch",name:"Service hatch",kind:"goal",x:850,y:440}],objectives:["Find the pump room key","Escape through the service hatch"]}},
  {mode:"police-procedural",title:"Last Call",brief:"Investigate a missing-person case in a coastal town, question the ferry worker and inspect the abandoned pier.",design:{world:"Coastal police investigation",entities:[{id:"worker",name:"Ferry worker",kind:"npc",x:420,y:220},{id:"evidence",name:"Abandoned pier evidence",kind:"item",x:760,y:390}],objectives:["Question the ferry worker","Inspect the pier evidence"]}}
 ];
 for(const scenario of scenarios){
  const html=createGameHtml({...scenario,gameDesign:scenario.design,creatorDirected:true});
  assert.ok(html.includes(scenario.design.world),scenario.design.world+" must define the world");
  assert.match(html,/NYX_GAME_ENGINES/);
  assert.match(html,/nyx:game-action/);
  for(const entity of scenario.design.entities)assert.ok(html.includes(entity.name),entity.name+" must be present");
  for(const objective of scenario.design.objectives)assert.ok(html.includes(objective),objective+" must be present");
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match=>match[1]);
  for(const script of scripts)assert.doesNotThrow(()=>new Function(script),"creator-directed genre runtime must parse");
 }
 assert.throws(()=>createGameHtml({mode:"experimental-dream",title:"Glass Memory",brief:"Explore a shifting glass maze.",creatorDirected:true}),/No dedicated NYX genre engine/);
});

test("3D terrain renderer keeps GPU cache separate from immutable generated world chunks", () => {
  const chunk = generateWorldChunk({ chunkX: 0, chunkZ: 0, size: 16 });
  assert.equal(Object.isFrozen(chunk), true, "world-generation data remains immutable");
  assert.equal(chunk.cells.length, 256);
  const html = createGame3DHtml({ title: "Immutable Terrain Cache" });
  assert.match(html, /chunk=\{\.\.\.runtime\.generateWorldChunk\(\{chunkX,chunkZ,size:chunkSize\}\),renderMeshes:\{\}\}/,
    "renderer must wrap generated data before attaching mutable GPU mesh buffers");
  assert.match(html, /chunk\.renderMeshes\[key\]/);
});
