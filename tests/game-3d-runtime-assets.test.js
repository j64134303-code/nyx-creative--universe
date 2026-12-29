import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { compileGame3DRuntimeAssets, applyGame3DRigWeightsToMesh, validateCompiledGame3DRuntimeAssets } from "../src/studios/Game3DRuntimeAssetCompiler.js";
import { readFile } from "node:fs/promises";
import { createGameSceneBlueprint, validateGameSceneBlueprint } from "../src/studios/GameSceneBuilder.js";
import { createGame3DHtml } from "../src/studios/Game3DEngine.js";

function makeNamedBlob(name, source, type = "text/plain") {
  const blob = new Blob([source], { type });
  Object.defineProperty(blob, "name", { value: name });
  return blob;
}

function decodeFloat32(encoded) {
  const raw = atob(encoded);
  const bytes = Uint8Array.from(raw, character => character.charCodeAt(0));
  return new Float32Array(bytes.buffer);
}

test("OBJ uploads compile into embedded triangle meshes for standalone 3D games", async () => {
  const file = makeNamedBlob("triangle.obj", [
    "o Triangle",
    "v 0 0 0",
    "v 1 0 0",
    "v 0 1 0",
    "f 1 2 3"
  ].join("\n"));
  const bundle = await compileGame3DRuntimeAssets([{ id: "triangle.obj", filename: "triangle.obj", file }]);
  assert.equal(bundle.ready, true);
  assert.equal(bundle.assetCount, 1);
  assert.equal(bundle.assets[0].id, "triangle.obj");
  assert.equal(bundle.assets[0].meshCount, 1);
  assert.equal(bundle.assets[0].vertexCount, 3);
  assert.equal(decodeFloat32(bundle.assets[0].meshes[0].vertices).length, 9);
  // OBJLoader supplies a white MeshPhongMaterial by default. The compiler
  // preserves that imported material instead of replacing it with NYX styling.
  assert.deepEqual(bundle.assets[0].meshes[0].surface, {
    baseColor: "#ffffff", roughness: 0.82, metalness: 0, emissive: "#000000", emissiveIntensity: 1
  });
  assert.deepEqual(bundle.errors, []);
  assert.equal(bundle.validation.valid, true);
  assert.equal(bundle.ready, true);
});

test("scene blueprints preserve imported model references and reject missing asset IDs", () => {
  const scene = createGameSceneBlueprint({ objects: [{ id: "hero-model", type: "model", assetId: "hero.glb", x: 2, z: -4, rotationY: 90, animationLayers: [{ clipName: "idle", weight: 0.25 }, { clipName: "run", weight: 0.75, timeScale: 1.2 }], ikTargets: [{ id: "look-at-player", chain: ["Hips", "Spine", "Head"], targetPlayer: true, tolerance: 0.02, iterations: 20 }] }] });
  assert.equal(scene.objects[0].type, "model");
  assert.equal(scene.objects[0].assetId, "hero.glb");
  assert.equal(scene.objects[0].rotationY, 90);
  assert.deepEqual(scene.objects[0].animationLayers.map(layer => [layer.clipName, layer.weight]), [["idle", 0.25], ["run", 0.75]]);
  assert.equal(scene.objects[0].animationLayers[1].timeScale, 1.2);
  assert.deepEqual(scene.objects[0].ikTargets[0].chain, ["Hips", "Spine", "Head"]);
  assert.equal(scene.objects[0].ikTargets[0].targetPlayer, true);
  assert.equal(scene.objects[0].ikTargets[0].iterations, 20);
  assert.equal(validateGameSceneBlueprint(scene).valid, true);
  const invalid = createGameSceneBlueprint({ objects: [{ id: "missing-model", type: "model" }] });
  assert.equal(validateGameSceneBlueprint(invalid).valid, false);
});

test("standalone 3D HTML embeds runtime model data and dispatches model scene objects", async () => {
  const runtimeAssets = {
    version: 1,
    assets: [{
      id: "hero.glb",
      filename: "hero.glb",
      meshes: [{ name: "HeroMesh", vertexCount: 3, color: "#ffffff", vertices: "AAAAAA==", animations: [] }]
    }]
  };
  const html = createGame3DHtml({
    title: "Imported Hero",
    scene: { objects: [{ id: "hero", type: "model", assetId: "hero.glb", x: 0, y: 0, z: -4, scaleX: 1, scaleY: 1, scaleZ: 1, rotationY: 90, ikTargets: [{ id: "track-player", chain: ["Hips", "Spine", "Head"], targetPlayer: true }] }] },
    runtimeAssets
  });
  assert.match(html, /"id":"hero\.glb"/);
  assert.match(html, /function drawRuntimeModel/);
  assert.match(html, /solveGame3DRuntimePaletteIK/);
  assert.match(html, /runtimeIKSolves/);
  assert.match(html, /o\.ikTargets/);
  assert.match(html, /uniform float uRoughness/);
  assert.match(html, /attribute vec2 aUv/);
  assert.match(html, /uniform sampler2D uBaseColorTexture/);
  assert.match(html, /texture2D\(uBaseColorTexture,vUv\)/);
  assert.match(html, /mesh\.baseColorTexture/);
  assert.match(html, /uniform float uMetalness/);
  assert.match(html, /uEmissiveIntensity/);
  assert.match(html, /setSurface\(mesh\.surface\|\|\{\}\)/);
  assert.match(html, /o\.rotationY\|\|0/);
  assert.match(html, /"rotationY":90/);
  const engineSource=await readFile(new URL("../src/studios/Game3DEngine.js",import.meta.url),"utf8");
  assert.ok(engineSource.includes("rotation: { x: object.rotationX*Math.PI/180"));
  assert.match(html, /o\.type==='model'/);
  assert.match(html, /prepareRuntimeAssets/);
  assert.match(html, /function drawTerrainChunk/);
  assert.match(html, /const streamedWorld=window\.__NYX_WORLD_STREAMER\.update\(player\.x,player\.z\)/);
  assert.match(html, /for\(const chunk of streamedWorld\.activeChunks\)drawTerrainChunk\(pv,chunk\.x,chunk\.z,chunk\.lodStep\)/);
});


test("creator-authored rig weights bind to the imported skinned mesh before animation baking",()=>{
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3));
  geometry.setAttribute("skinIndex",new THREE.Uint16BufferAttribute([0,0,0,0,0,0,0,0,0,0,0,0],4));
  geometry.setAttribute("skinWeight",new THREE.Float32BufferAttribute([1,0,0,0,1,0,0,0,1,0,0,0],4));
  const bone=new THREE.Bone();bone.name="Root";
  const mesh=new THREE.SkinnedMesh(geometry,new THREE.MeshStandardMaterial());mesh.name="HeroMesh";mesh.add(bone);mesh.bind(new THREE.Skeleton([bone]));
  const warnings=[];
  const rig={meshBinding:{assetId:"hero.glb",meshName:"HeroMesh",meshIndex:0},bones:[{id:"root",name:"Root"}],skinWeights:[[{boneId:"root",weight:1}],[{boneId:"root",weight:.7}],[{boneId:"root",weight:.4}]]};
  const result=applyGame3DRigWeightsToMesh(mesh,"hero.glb",[rig],warnings,0);
  assert.equal(result.applied,true);
  assert.equal(result.mappedVertices,3);
  assert.equal(mesh.geometry.getAttribute("skinWeight").getX(1),1);
  assert.ok(warnings.some(message=>message.includes("custom rig weights applied")));
});

test("preview and rig editor connect shift-clicked mesh vertices to saved skin weights",async()=>{
  const preview=await readFile(new URL("../src/studios/Game3DAssetPreview.jsx",import.meta.url),"utf8");
  const rig=await readFile(new URL("../src/studios/Game3DRigEditor.jsx",import.meta.url),"utf8");
  const workspace=await readFile(new URL("../src/studios/GameProductionWorkspace.jsx",import.meta.url),"utf8");
  assert.ok(preview.includes("if(!event.shiftKey)return"));
  assert.ok(preview.includes("onVertexPick(selected)"));
  assert.match(rig,/selectedMeshVertex/);
  assert.ok(rig.includes("meshBinding:meshBinding"));
  assert.ok(workspace.includes("onVertexPick={setSelectedMeshVertex}"));
  assert.ok(workspace.includes("compileGame3DRuntimeAssets(threeDAssets,{rigs:characterRigs})"));
});


test("GLB animation clips are baked into offline vertex frames",async()=>{
  const values=new Float32Array([
    0,0,0, 1,0,0, 0,1,0,
    0,1,
    0,0,0, 0,1,0
  ]);
  const binBytes=new Uint8Array(values.buffer);
  const gltf={
    asset:{version:"2.0"},
    scene:0,
    scenes:[{nodes:[0]}],
    nodes:[{name:"AnimatedRoot",mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0},material:0}]}],
    materials:[{name:"Brushed steel",pbrMetallicRoughness:{baseColorFactor:[0.72,0.74,0.78,1],metallicFactor:0.7,roughnessFactor:0.28},emissiveFactor:[0.02,0.01,0]}],
    buffers:[{byteLength:binBytes.length}],
    bufferViews:[
      {buffer:0,byteOffset:0,byteLength:36,target:34962},
      {buffer:0,byteOffset:36,byteLength:8},
      {buffer:0,byteOffset:44,byteLength:24}
    ],
    accessors:[
      {bufferView:0,componentType:5126,count:3,type:"VEC3",min:[0,0,0],max:[1,1,0]},
      {bufferView:1,componentType:5126,count:2,type:"SCALAR",min:[0],max:[1]},
      {bufferView:2,componentType:5126,count:2,type:"VEC3"}
    ],
    animations:[{name:"Lift",samplers:[{input:1,output:2,interpolation:"LINEAR"}],channels:[{sampler:0,target:{node:0,path:"translation"}}]}]
  };
  const jsonBytes=new TextEncoder().encode(JSON.stringify(gltf));
  const jsonLength=Math.ceil(jsonBytes.length/4)*4,binLength=Math.ceil(binBytes.length/4)*4;
  const totalLength=12+8+jsonLength+8+binLength,glb=new ArrayBuffer(totalLength),view=new DataView(glb),bytes=new Uint8Array(glb);
  view.setUint32(0,0x46546c67,true);view.setUint32(4,2,true);view.setUint32(8,totalLength,true);
  view.setUint32(12,jsonLength,true);view.setUint32(16,0x4e4f534a,true);bytes.fill(0x20,20,20+jsonLength);bytes.set(jsonBytes,20);
  const binHeader=20+jsonLength;view.setUint32(binHeader,binLength,true);view.setUint32(binHeader+4,0x004e4942,true);bytes.set(binBytes,binHeader+8);
  const file=makeNamedBlob("animated.glb",glb,"model/gltf-binary");
  const bundle=await compileGame3DRuntimeAssets([{id:"animated.glb",filename:"animated.glb",file}]);
  assert.equal(bundle.errors.length,0);
  assert.equal(bundle.assets[0].animated,true);
  assert.equal(bundle.assets[0].meshes[0].surface.roughness,0.28);
  assert.equal(bundle.assets[0].meshes[0].surface.metalness,0.7);
  assert.equal(bundle.assets[0].meshes[0].surface.emissiveIntensity,1);
  assert.equal(bundle.assets[0].meshes[0].animations[0].name,"Lift");
  const frames=bundle.assets[0].meshes[0].animations[0].frames;
  assert.ok(frames.length>=2);
  const first=decodeFloat32(frames[0]),last=decodeFloat32(frames.at(-1));
  assert.notDeepEqual(Array.from(first),Array.from(last));
});


test("human player assets are selected by either stable asset ID or human-readable filename and rendered as the player model", () => {
  const runtimeAssets = {
    version: 1,
    assets: [{
      id: "asset-001",
      filename: "human-survivor.glb",
      meshes: [{ name: "SurvivorBody", vertexCount: 3, color: "#8b6b55", vertices: "AAAAAA==", animations: [] }]
    }]
  };
  const html = createGame3DHtml({ title: "Human Survivor", runtimeAssets });
  assert.match(html, /"playerModelAssetId":"asset-001"/);
  assert.match(html, /if\(assetId&&runtimeAssets\.has\(assetId\)\)\{drawRuntimeModel\(pv,\{assetId,x,y,z,scaleX:\.78,scaleY:1\.7,scaleZ:\.78,animationClip:moving\?'walk':'idle'\}\);return;\}/);
  assert.match(html, /Human character model required/);
});


test("compiled 3D runtime bundles fail closed for malformed mesh buffers and missing required assets", () => {
  const validMesh = { name: "Hero", vertexCount: 3, vertices: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", animations: [] };
  const base = { ready: true, estimatedBytes: 36, assets: [{ id: "hero", meshes: [validMesh] }] };
  assert.equal(validateCompiledGame3DRuntimeAssets(base).valid, true);
  const missing = validateCompiledGame3DRuntimeAssets(base, { requiredAssetIds: ["hero", "guard"] });
  assert.equal(missing.valid, false);
  assert.ok(missing.errors.includes("RUNTIME_REQUIRED_ASSET_MISSING:guard"));
  const malformed = validateCompiledGame3DRuntimeAssets({ ...base, assets: [{ id: "hero", meshes: [{ ...validMesh, vertices: "AAAA" }] }] });
  assert.ok(malformed.errors.includes("RUNTIME_MESH_VERTEX_BUFFER_INVALID:hero:0"));
});

test("required human or creature runtime assets must contain baked animation frames", () => {
  const mesh = { name: "Creature", vertexCount: 3, vertices: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", animations: [] };
  const bundle = { ready: true, estimatedBytes: 36, assets: [{ id: "dinosaur", meshes: [mesh] }] };
  const result = validateCompiledGame3DRuntimeAssets(bundle, { requiredAssetIds: ["dinosaur"], requireAnimatedAssetIds: ["dinosaur"] });
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("RUNTIME_ANIMATION_REQUIRED_BUT_MISSING:dinosaur"));
});

test("base-colour texture imports preserve triangle UVs and reject unsupported texture channels", async () => {
  const compiler = await readFile(new URL("../src/studios/Game3DRuntimeAssetCompiler.js", import.meta.url), "utf8");
  const engine = await readFile(new URL("../src/studios/Game3DEngine.js", import.meta.url), "utf8");
  assert.match(compiler, /function extractMeshUVs/);
  assert.match(compiler, /function textureToDataURL/);
  assert.match(compiler, /TEXTURE_UV_MISSING/);
  assert.match(compiler, /UNSUPPORTED_TEXTURE_CHANNEL/);
  assert.match(engine, /attribute vec2 aUv/);
  assert.match(engine, /uniform sampler2D uBaseColorTexture/);
  assert.match(engine, /texture2D\(uBaseColorTexture,vUv\)/);
  assert.match(engine, /gl\.texImage2D\(gl\.TEXTURE_2D,0,gl\.RGBA,gl\.RGBA,gl\.UNSIGNED_BYTE,image\)/);
  const encode = values => {
    const bytes = new Uint8Array(new Float32Array(values).buffer);
    return btoa(String.fromCharCode(...bytes));
  };
  const validMesh = {
    name: "Textured hero", vertexCount: 3,
    vertices: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    uv: encode([0,0,1,0,0,1]),
    baseColorTexture: "data:image/png;base64,aGVsbG8=",
    animations: []
  };
  const valid = validateCompiledGame3DRuntimeAssets({
    ready: true, estimatedBytes: 128, assets: [{ id: "hero", meshes: [validMesh] }]
  });
  assert.equal(valid.valid, true);
  const missingUv = validateCompiledGame3DRuntimeAssets({
    ready: true, estimatedBytes: 128, assets: [{ id: "hero", meshes: [{ ...validMesh, uv: null }] }]
  });
  assert.ok(missingUv.errors.includes("RUNTIME_MESH_TEXTURE_UV_BUFFER_INVALID:hero:0"));
  const invalidTexture = validateCompiledGame3DRuntimeAssets({
    ready: true, estimatedBytes: 128, assets: [{ id: "hero", meshes: [{ ...validMesh, baseColorTexture: "https://example.com/texture.png" }] }]
  });
  assert.ok(invalidTexture.errors.includes("RUNTIME_MESH_PBR_TEXTURE_INVALID:hero:0:baseColorTexture"));
});
