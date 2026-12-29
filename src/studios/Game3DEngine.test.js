import test from "node:test";
import assert from "node:assert/strict";
import { createGame3DHtml, getGame3DSkinningPaletteCapacity } from "./Game3DEngine.js";

test("3D browser prototype renders deterministic biome tiles from the world generator", () => {
  const html = createGame3DHtml({ title: "Procedural Frontier", instructions: "Explore a changing world." });
  assert.match(html, /runtime\.generateWorldCell\(\{x,z\}\)/);
  assert.match(html, /terrainPalette/);
  assert.match(html, /cell\.pointOfInterest/);
  assert.match(html, /cell\.resource/);
  assert.match(html, /for\(let z=cz-3;z<=cz\+3;z\+\+\)/);
});

test("3D runtime recovers from graphics-context resets using saved game progress",()=>{
 const html=createGame3DHtml({title:"Context Recovery Test",gameInstanceId:"context-recovery"});
 assert.match(html,/webglcontextlost/);
 assert.match(html,/webglcontextrestored/);
 assert.match(html,/window\.location\.reload\(\)/);
 assert.match(html,/NYX_GAME_LAST_PROGRESS/);
 assert.match(html,/NYX_GAME_RENDER_DIAGNOSTICS/);
 const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match=>match[1]);
 for(const script of scripts)assert.doesNotThrow(()=>new Function(script));
});

test("3D runtime suspends active simulation while hidden and reports render diagnostics",()=>{
 const html=createGame3DHtml({title:"Background Lifecycle Test"});
 assert.match(html,/document\.addEventListener\('visibilitychange'/);
 assert.match(html,/document\.hidden\|\|window\.__NYX_GAME_RENDER_DIAGNOSTICS\.contextLost/);
 assert.match(html,/lastFrameMs=performance\.now\(\)-frameStarted/);
 assert.match(html,/drawCalls=frameDrawCalls/);
});

test("3D touch movement controls use explicit accessible button labels",()=>{
 const html=createGame3DHtml();
 assert.match(html,/<button data-key="TouchUp" aria-label="Move up">UP<\/button>/);
 assert.match(html,/<button data-key="TouchLeft" aria-label="Move left">LEFT<\/button>/);
 assert.match(html,/<button data-key="TouchDown" aria-label="Move down">DOWN<\/button>/);
 assert.match(html,/<button data-key="TouchRight" aria-label="Move right">RIGHT<\/button>/);
});

test("3D standalone export keeps mobile controls and a clear WebGL fallback", () => {
  const html = createGame3DHtml();
  assert.match(html, /data-key="TouchUp"/);
  assert.match(html, /pointerdown/);
  assert.match(html, /WebGL is not available/);
  assert.match(html, /aria-label="Playable 3D game world"/);
});

test("imported 3D scene objects preserve creator-authored rotation in standalone runtime transforms", () => {
  const html = createGame3DHtml({
    scene: { objects: [{
      id: "rotated-ship", type: "model", assetId: "ship",
      x: 1, y: 2, z: 3, scaleX: 1, scaleY: 1, scaleZ: 1,
      rotationX: 15, rotationY: 35, rotationZ: 5
    }] },
    runtimeAssets: { version: 1, assets: [{ id: "ship", meshes: [] }] }
  });
  assert.match(html, /function model\(x,y,z,sx,sy,sz,rx=0,ry=0,rz=0\)/);
  assert.match(html, /model\(o\.x,o\.y,o\.z,o\.scaleX,o\.scaleY,o\.scaleZ,o\.rotationX\|\|0,o\.rotationY\|\|0,o\.rotationZ\|\|0\)/);
});

test("generated 3D inline runtime is syntactically valid JavaScript", () => {
  const html = createGame3DHtml({ title: "Syntax Check" });
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, "standalone game should contain an inline runtime script");
  assert.doesNotThrow(() => new Function(script));
});

test("3D renderer enforces triangle budgets and reports per-frame triangle diagnostics",()=>{
 const html=createGame3DHtml();
 assert.match(html,/frameTriangles\+12>C\.renderBudget\.triangles/);
 assert.match(html,/frameTriangles\+mesh\.vertexCount\/3>C\.renderBudget\.triangles/);
 assert.match(html,/frameTriangles\+=mesh\.vertexCount\/3/);
 assert.match(html,/window\.__NYX_GAME_RENDER_DIAGNOSTICS\.triangles=frameTriangles/);
});

test("3D scene primitives enable alpha blending without writing transparent depth",()=>{
 const html=createGame3DHtml();
 assert.match(html,/const transparent=Number\(color\[3\]\?\?1\)<\.999/);
 assert.match(html,/gl\.blendFunc\(gl\.SRC_ALPHA,gl\.ONE_MINUS_SRC_ALPHA\)/);
 assert.match(html,/gl\.depthMask\(false\)/);
 assert.match(html,/gl\.depthMask\(true\);gl\.disable\(gl\.BLEND\)/);
 const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
 assert.ok(script);
 assert.doesNotThrow(()=>new Function(script));
});

test("3D renderer sizes its GPU skeletal palette from actual device uniform limits and falls back only when needed", () => {
  const html = createGame3DHtml({
    runtimeAssets: { version: 1, assets: [{ id: "skinned", meshes: [{
      vertexCount: 3, vertices: "AAAAAA==",
      skinning: { boneCount: 2, vertices: "AAAAAA==", normals: "AAAAAA==", indices: "AAAAAA==", weights: "AAAAAA==", boneMatrices: "AAAAAA==" },
      animations: [{ name: "walk", fps: 15, frames: ["AAAAAA==","AAAAAA=="], boneFrames: ["AAAAAA==","AAAAAA=="] }]
    }] }] }
  });
  assert.match(html, /attribute vec4 aSkinIndex/);
  assert.match(html, /attribute vec4 aSkinWeight/);
  assert.match(html, /uniform mat4 uBones\[24\]/);
  assert.match(html, /mat4 getBone\(float i\)/);
  assert.match(html, /gl\.uniformMatrix4fv\(bonesLoc,false,palette\)/);
  assert.ok(html.includes("gpuSkinning=Boolean(mesh.skinning&&(mesh.skinning.boneCount<=bonePaletteCapacity||(mesh.boneTextureReady&&mesh.skinning.boneCount<=boneTextureMaxHeight))&&"));
  assert.match(html, /uBoneTexture/);
  assert.match(html, /gl\.texSubImage2D/);
  assert.match(html, /sampleGame3DRuntimeAnimationLayers/);
  assert.match(html, /blendGame3DRuntimeFloatArrays/);
  assert.match(html, /NYX_GAME_SET_ANIMATION_BLEND/);
  assert.match(html, /animationBlendUploads/);
  assert.match(html, /clip\.boneFrames/);
  assert.match(html, /skinVertexBuffer/);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  assert.doesNotThrow(() => new Function(script));
});

test("3D renderer computes face normals and applies directional lighting to boxes and imported meshes", () => {
  const html = createGame3DHtml({
    runtimeAssets: { version: 1, assets: [{ id: "lit-model", meshes: [{ vertices: "AAAAAA==", vertexCount: 3, color: "#ffffff" }] }] }
  });
  assert.match(html, /attribute vec3 aNormal/);
  assert.match(html, /uniform mat4 uModel/);
  assert.match(html, /function buildFlatNormals\(vertices\)/);
  assert.match(html, /mat3 normalMatrix=mat3\(c0,c1,c2\)/);
  assert.match(html, /float distributionGGX\(vec3 N,vec3 H,float roughness\)/);
  assert.match(html, /float geometrySmith\(vec3 N,vec3 V,vec3 L,float roughness\)/);
  assert.match(html, /vec3 fresnelSchlick\(float cosTheta,vec3 F0\)/);
  assert.match(html, /float roughness=clamp\(uRoughness\*\(uUseRoughnessTexture\?roughnessSample\.g:1\.0\),0\.05,1\.0\)/);
  assert.match(html, /modelNormalBuffer/);
  assert.match(html, /buildFlatNormals\(vertices\),gl\.DYNAMIC_DRAW/);
});

test("3D first-person camera is placed at the player and looks along camera yaw",()=>{
 const html=createGame3DHtml({threeDProfile:{camera:"first-person"}});
 assert.match(html,/eye=firstPerson\?\[player\.x,1\.58,player\.z\]/);
 assert.match(html,/cameraTarget=firstPerson\?\[player\.x\+Math\.sin\(cameraYaw\)\*Math\.cos\(cameraPitch\),1\.58-Math\.sin\(cameraPitch\),player\.z\+Math\.cos\(cameraYaw\)\*Math\.cos\(cameraPitch\)\]/);
 const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
 assert.ok(script);
 assert.doesNotThrow(()=>new Function(script));
});

test("3D renderer applies configurable distance fog for atmospheric scene depth",()=>{
 const html=createGame3DHtml({scene:{fogColor:"#101820",fogNear:18,fogFar:90}});
 assert.match(html,/uniform vec3 uFogColor/);
 assert.match(html,/uniform float uFogNear/);
 assert.match(html,/uniform float uFogFar/);
 assert.match(html,/fogAmount=clamp\(\(length\(uCameraPosition-vWorldPosition\)-uFogNear\)/);
 assert.match(html,/gl\.uniform3f\(fogColorLoc,fog\[0\],fog\[1\],fog\[2\]\)/);
 assert.match(html,/"fogColor":"#101820"/);
 const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
 assert.ok(script);
 assert.doesNotThrow(()=>new Function(script));
});

test("3D physically based specular lighting follows the live camera instead of a fixed viewer",()=>{
 const html=createGame3DHtml({title:"Dynamic PBR Camera"});
 assert.match(html,/uniform vec3 uCameraPosition/);
 assert.match(html,/uniform vec3 uLightDirection/);
 assert.match(html,/V=normalize\(uCameraPosition-vWorldPosition\)/);
 assert.match(html,/gl\.uniform3f\(cameraPositionLoc,eye\[0\],eye\[1\],eye\[2\]\)/);
 assert.match(html,/gl\.uniform3f\(lightDirectionLoc,-\.42,\.86,\.31\)/);
 const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
 assert.ok(script);
 assert.doesNotThrow(()=>new Function(script));
});

test("3D horror and survival controls dispatch genre actions from keyboard and touch buttons", () => {
  const html=createGame3DHtml({genres:["horror","survival"],instructions:"Escape the abandoned subway, hide from the guard, collect the brass key and use the service baton."});
  assert.match(html,/window\.NYX_GAME_ENGINE/);
  assert.match(html,/nyx:game-action/);
  assert.match(html,/case "horror"/);
  assert.match(html,/button\.addEventListener\("pointerdown"/);
  assert.match(html,/send\("move",\{dx:0,dz:-1\}\)/);
  assert.match(html,/send\("move",\{dx:0,dz:1\}\)/);
  assert.match(html,/dispatchKey\("f"\)/);
  assert.match(html,/wiredTouchKeys=new Set\(\)/);
  assert.match(html,/touchControls:\["TouchUp","TouchDown","TouchLeft","TouchRight"\]\.every\(key=>wiredTouchKeys\.has\(key\)\)/);
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match=>match[1]);
  for(const script of scripts)assert.doesNotThrow(()=>new Function(script));
});

test("3D player transform consumes rigid-body collision resolution",()=>{
 const html=createGame3DHtml({title:"Physics Collision Player"});
 assert.match(html,/const playerBody=physics3D\.getBody\('player'\)/);
 assert.match(html,/runtime\.movePlayer\(physicsDx,physicsDz\)/);
 assert.match(html,/player\.x=playerBody\.x;player\.z=playerBody\.z/);
});

test("3D subway interactions are driven by physics trigger volumes rather than proximity-only checks",()=>{
 const html=createGame3DHtml({title:"Subway Escape: Night Shift",genres:["horror"]});
 assert.match(html,/physics3D\.addZone\(\{id:'subway:baton'/);
 assert.match(html,/physics3D\.addZone\(\{id:'subway:key'/);
 assert.match(html,/physics3D\.addZone\(\{id:'subway:exit'/);
 assert.match(html,/activePhysicsTriggers=new Set\(physicsStep\.triggers\.filter\(trigger=>trigger\.bodyId==='player'\)/);
 assert.match(html,/activePhysicsTriggers\.has\('subway:key'\)/);
 assert.match(html,/activePhysicsTriggers\.has\('subway:baton'\)/);
 assert.match(html,/activePhysicsTriggers\.has\('subway:exit'\)/);
 const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match=>match[1]);
 for(const script of scripts)assert.doesNotThrow(()=>new Function(script));
});

test("3D horror keyboard and touch controls expose key, baton, attack and exit actions", () => {
  const html = createGame3DHtml({ genres: ["horror"], title: "Subway Escape: Night Shift" });
  assert.match(html, /data-key="k">Collect key/);
  assert.match(html, /data-key="b">Collect baton/);
  assert.match(html, /data-key="f">Attack/);
  assert.match(html, /data-key="u">Unlock exit/);
  assert.match(html, /"k":"collect-key"/);
  assert.match(html, /"b":"collect-baton"/);
  assert.match(html, /"f":"attack"/);
  assert.match(html, /"u":"unlock-exit"/);
  assert.match(html, /collectBaton=keys\.has\('b'\)/);
  assert.match(html, /collectKey=keys\.has\('k'\)/);
  assert.match(html, /unlockExit=keys\.has\('u'\)/);
  assert.match(html, /interact\|\|collectBaton/);
  assert.match(html, /interact\|\|collectKey/);
  assert.match(html, /interact\|\|unlockExit/);
  assert.match(html, /else if\(actionFor\(key\)\)dispatchKey\(key\)/);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
  for (const script of scripts) assert.doesNotThrow(() => new Function(script));
});

test("3D online player one can relay gamepad movement and jump while keeping local player keymaps isolated", () => {
  const html = createGame3DHtml({ localPlayers: 4 });
  assert.match(html, /const gamepadNetworkKeys=new Set\(\)/);
  assert.match(html, /emitNetworkKey\(key,true,'gamepad'\)/);
  assert.match(html, /emitNetworkKey\(key,false,'gamepad'\)/);
  assert.match(html, /source==='keyboard'&&C\.localPlayers>1/);
  assert.match(html, /emitNetworkKey\(k,true,'touch'\)/);
});

test("3D online movement uses the same six-unit server speed and world axes as authoritative simulation", () => {
  const html = createGame3DHtml();
  assert.match(html, /const speed=\(localPlayerId\?0\.1:0\.17\)\*factor/);
  assert.match(html, /localPlayerId\?dx:dx\*Math\.cos\(cameraYaw\)-dz\*Math\.sin\(cameraYaw\)/);
  assert.match(html, /localPlayerId\?dz:dx\*Math\.sin\(cameraYaw\)\+dz\*Math\.cos\(cameraYaw\)/);
  assert.match(html, /NYX_GAME_REMOTE_STATE/);
});

test("3D streamed terrain supplies normal buffers and an identity model transform to the lit shader", () => {
  const html = createGame3DHtml();
  assert.match(html, /terrainNormalBuffer=gl\.createBuffer\(\)/);
  assert.match(html, /normalBuffer:terrainNormalBuffer/);
  assert.match(html, /gl\.vertexAttribPointer\(normal,3,gl\.FLOAT,false,0,0\)/);
  assert.match(html, /modelLoc,false,new Float32Array\(\[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1\]\)/);
  assert.match(html, /gl\.deleteBuffer\(mesh\.normalBuffer\)/);
});

test("3D remote player snapshots interpolate toward authoritative server positions", () => {
  const html = createGame3DHtml();
  assert.match(html, /existing\.targetX=x;existing\.targetZ=z/);
  assert.match(html, /p\.x\+\=\(p\.targetX-p\.x\)\*\.28/);
  assert.match(html, /p\.z\+\=\(p\.targetZ-p\.z\)\*\.28/);
});

test("3D generated worlds use spatial chunk streaming with bounded resident terrain",()=>{
  const html=createGame3DHtml({title:"Expansive Frontier"});
  assert.match(html,/window\.__NYX_WORLD_STREAMER=\(\(\)=>/);
  assert.match(html,/const streamedWorld=window\.__NYX_WORLD_STREAMER\.update\(player\.x,player\.z\)/);
  assert.match(html,/for\(const chunk of streamedWorld\.activeChunks\)drawTerrainChunk\(pv,chunk\.x,chunk\.z,chunk\.lodStep\)/);
  assert.match(html,/unloadRadius=5,maxChunks=49/);
});

test("creator-described worlds include living people and wildlife with a separate controllable main character", () => {
  const html = createGame3DHtml({
    title: "Green Valley Village",
    instructions: "A lively village with farmers working, people shopping, dogs, horses and birds in the forest.",
    scene: { worldPopulation: { people: { count: 18, activities: ["working", "shopping", "talking"] }, animals: { count: 9, species: ["dog", "horse", "bird"] } } }
  });
  assert.match(html, /__NYX_CREATE_WORLD_POPULATION/);
  assert.match(html, /__NYX_MAIN_CHARACTER_ID/);
  assert.match(html, /population\.update\(player\.x,player\.z,!paused&&!ended\)/);
  assert.match(html, /function drawAmbientActor\(pv,a\)/);
  assert.match(html, /a\.kind==='animal'/);
  assert.match(html, /drawPlayerCharacter\(pv,player\.x,player\.y,player\.z\)/);
  assert.match(html, /"count":18/);
  assert.match(html, /"count":9/);
});

test("creator can request an abandoned unpopulated world without forced civilian crowds", () => {
  const html = createGame3DHtml({ title: "Abandoned Deserted Outpost", instructions: "Explore an empty, uninhabited place with no people and no animals." });
  assert.match(html, /"people":\{"enabled":false,"count":0/);
  assert.match(html, /"animals":\{"enabled":false,"count":0/);
});

test("generated ambient population script remains valid JavaScript", () => {
  const html = createGame3DHtml({ title: "Living City", instructions: "A busy city full of people and animals." });
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  assert.doesNotThrow(() => new Function(script));
});

test("creator-selected hero, resident and animal models stay distinct in a populated 3D world", () => {
  const html = createGame3DHtml({
    title: "Living Safari Reserve",
    instructions: "A reserve with rangers, visitors, dogs and wildlife.",
    scene: { worldPopulation: {
      mainCharacter: { assetId: "hero-human.glb" },
      people: { count: 2, assetId: "resident-human.glb" },
      animals: { count: 1, species: ["dog"], assetIds: { dog: "dog.glb" } }
    } },
    runtimeAssets: { version: 1, assets: [
      { id: "hero-human.glb", meshes: [] },
      { id: "resident-human.glb", meshes: [] },
      { id: "dog.glb", meshes: [] }
    ] }
  });
  assert.match(html, /"playerModelAssetId":"hero-human\.glb"/);
  assert.match(html, /"assetId":"resident-human\.glb"/);
  assert.match(html, /"assetId":"dog\.glb"/);
  assert.match(html, /runtimeAssets\.has\(a\.assetId\)/);
});


test("3D runtime reports actual population asset readiness to the workspace QA gate", () => {
  const html = createGame3DHtml({
    title: "Populated Dinosaur Reserve",
    instructions: "A living world with rangers, dinosaurs and wildlife.",
    scene: { worldPopulation: {
      mainCharacter: { assetId: "hero.glb" },
      people: { count: 2, assetId: "ranger.glb" },
      animals: { count: 1, species: ["t-rex"], assetIds: { "t-rex": "rex.glb" } }
    } },
    runtimeAssets: { version: 1, assets: [
      { id: "hero.glb", meshes: [] },
      { id: "ranger.glb", meshes: [] },
      { id: "rex.glb", meshes: [] }
    ] }
  });
  assert.match(html, /NYX_GAME_POPULATION_ASSET_READINESS_REQUEST/);
  assert.match(html, /NYX_GAME_POPULATION_ASSET_READINESS/);
  assert.match(html, /window\.__NYX_GAME_POPULATION_ASSET_READINESS/);
});


test("3D game progress uses an isolated stable game identity and requests, saves and restores versioned browser storage", () => {
  const html = createGame3DHtml({ title: "Subway Escape", gameInstanceId: "game-instance-42" });
  assert.match(html, /"gameInstanceId":"game-instance-42"/);
  assert.match(html, /const storageKey='nyx.game.progress.'\+C.gameInstanceId/);
  assert.match(html, /NYX_GAME_STORAGE_LOAD/);
  assert.match(html, /NYX_GAME_STORAGE_LOADED/);
  assert.match(html, /NYX_GAME_STORAGE_SAVE/);
  assert.match(html, /saved\?\.gameInstanceId===C.gameInstanceId/);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
  for (const script of scripts) assert.doesNotThrow(() => new Function(script));
});

test("3D PBR renderer binds roughness and metalness texture maps on dedicated WebGL units",()=>{
 const html=createGame3DHtml({runtimeAssets:{version:1,assets:[{id:"pbr-material",meshes:[{vertexCount:3,vertices:"AAAAAA==",uv:"AAAAAA==",roughnessTexture:"data:image/png;base64,AAAA",metalnessTexture:"data:image/png;base64,AAAA",surface:{roughness:.7,metalness:.2}}]}]}});
 assert.match(html,/uniform sampler2D uRoughnessTexture/);
 assert.match(html,/uniform sampler2D uMetalnessTexture/);
 assert.match(html,/roughnessSample\.g/);
 assert.match(html,/metalnessSample\.b/);
 assert.match(html,/gl\.activeTexture\(gl\.TEXTURE1\)/);
 assert.match(html,/gl\.activeTexture\(gl\.TEXTURE2\)/);
 assert.match(html,/updateTextureReadiness/);
 const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match=>match[1]);
 for(const script of scripts)assert.doesNotThrow(()=>new Function(script));
});

test("GPU skinning palette capacity follows available vertex uniform vectors without a fixed 24-bone ceiling",()=>{
 assert.equal(getGame3DSkinningPaletteCapacity(128),24);
 assert.equal(getGame3DSkinningPaletteCapacity(256),56);
 assert.equal(getGame3DSkinningPaletteCapacity(1024),56);
 assert.equal(getGame3DSkinningPaletteCapacity(2048),56);
 assert.equal(getGame3DSkinningPaletteCapacity(4096),56);
 assert.equal(getGame3DSkinningPaletteCapacity(0),1);
 assert.equal(getGame3DSkinningPaletteCapacity(256,64),48);
 const html=createGame3DHtml();
 assert.match(html,/gl\.getParameter\(gl\.MAX_VERTEX_UNIFORM_VECTORS\)/);
 assert.match(html,/Math\.min\(56,Math\.floor/);
 assert.match(html,/window\.__NYX_GAME_SKINNING_DIAGNOSTICS\.paletteCapacity=bonePaletteCapacity/);
 assert.match(html,/vertexSource=vertex\.replace\('uBones\[24\]'/);
 const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
 assert.ok(script);
 assert.doesNotThrow(()=>new Function(script));
});
