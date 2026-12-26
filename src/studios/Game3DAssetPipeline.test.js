import test from "node:test";
import assert from "node:assert/strict";
import { inspectGame3DAsset, createGame3DAssetManifest, validateGame3DAssetReferences } from "./Game3DAssetPipeline.js";
import { validateGame3DSkeleton } from "./Game3DSkeletonSystem.js";

test("inspects glTF 2.0 geometry materials skins and animation metadata",()=>{
 const result=inspectGame3DAsset({filename:"hero.gltf",text:JSON.stringify({asset:{version:"2.0"},nodes:[{}],meshes:[{}],materials:[{}],skins:[{}],animations:[{}],textures:[{}]})});
 assert.equal(result.ok,true);assert.equal(result.format,"gltf2");assert.equal(result.features.skeletal,true);assert.equal(result.features.animated,true);assert.equal(result.needsRendererAdapter,true);
});
test("validates GLB v2 header and embedded JSON chunk",()=>{
 const json=new TextEncoder().encode(JSON.stringify({asset:{version:"2.0"},meshes:[{}]}));
 const paddedLength=Math.ceil(json.length/4)*4,bytes=new Uint8Array(20+paddedLength),view=new DataView(bytes.buffer);
 view.setUint32(0,0x46546c67,true);view.setUint32(4,2,true);view.setUint32(8,bytes.length,true);view.setUint32(12,paddedLength,true);view.setUint32(16,0x4e4f534a,true);bytes.fill(0x20,20);bytes.set(json,20);
 const result=inspectGame3DAsset({filename:"world.glb",bytes});assert.equal(result.ok,true);assert.equal(result.container,"glb");
});
test("rejects malformed glTF and unsupported asset formats",()=>{
 assert.equal(inspectGame3DAsset({filename:"broken.gltf",text:"{"}).reason,"GLTF_JSON_INVALID");
 assert.equal(inspectGame3DAsset({filename:"map.zip",text:"data"}).reason,"UNSUPPORTED_3D_ASSET_FORMAT");
});
test("inspects OBJ mesh geometry and reports missing geometry",()=>{
 const good=inspectGame3DAsset({filename:"mesh.obj",text:"v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3"});
 assert.equal(good.ok,true);assert.equal(good.counts.faces,1);
 assert.equal(inspectGame3DAsset({filename:"empty.obj",text:"# empty"}).ok,false);
});
test("asset manifests track renderer adapter needs and missing scene references",()=>{
 const inspection={ok:true,format:"gltf2",sizeBytes:100,counts:{meshes:1},features:{skeletal:true},skeletons:[{skinIndex:0,name:"HeroRig",boneCount:24}],needsRendererAdapter:true};
 const manifest=createGame3DAssetManifest([{id:"hero",filename:"hero.glb",inspection,license:"creator-owned"}]);
 assert.equal(manifest.assetCount,1);assert.equal(manifest.unlicensedAssets.length,0);assert.equal(manifest.assets[0].skeletons[0].boneCount,24);
 assert.equal(validateGame3DAssetReferences({nodes:[{id:"player",components:{mesh:{assetId:"hero"}}}]},manifest).valid,true);
 assert.equal(validateGame3DAssetReferences({nodes:[{id:"missing",components:{mesh:{assetId:"unknown"}}}]},manifest).valid,false);
});

test("asset manifest normalization preserves prior inspection metadata",()=>{
 const first=createGame3DAssetManifest([{id:"model",filename:"model.glb",inspection:{ok:true,format:"gltf2",sizeBytes:4096,counts:{meshes:3},features:{skeletal:true},skeletons:[{skinIndex:0,boneCount:18}],needsRendererAdapter:true},license:"licensed"}]);
 const second=createGame3DAssetManifest(first.assets);
 assert.equal(second.assets[0].status,"inspected");assert.equal(second.assets[0].sizeBytes,4096);assert.equal(second.assets[0].counts.meshes,3);assert.equal(second.assets[0].rendererAdapterRequired,true);assert.equal(second.assets[0].skeletons[0].boneCount,18);
});

test("glTF skin inspection extracts joint hierarchy and animation channel bindings",()=>{
 const result=inspectGame3DAsset({filename:"rigged.gltf",text:JSON.stringify({asset:{version:"2.0"},nodes:[{name:"Root",children:[1]},{name:"Spine",children:[2],translation:[0,1,0]},{name:"Head"}],skins:[{name:"HeroRig",joints:[0,1,2],skeleton:0,inverseBindMatrices:4}],animations:[{channels:[{target:{node:1,path:"rotation"}},{target:{node:2,path:"translation"}}]}]})});
 assert.equal(result.ok,true);assert.equal(result.skeletons.length,1);assert.equal(result.skeletons[0].boneCount,3);
 assert.equal(result.skeletons[0].bones[1].parentId,"node-0");assert.equal(result.skeletons[0].animatedBoneCount,2);
 assert.equal(result.skeletons[0].inverseBindMatricesAccessor,4);assert.equal(result.skeletons[0].rendererBindingRequired,true);const rig=validateGame3DSkeleton({id:"imported-hero",bones:result.skeletons[0].bones});assert.equal(rig.valid,true);assert.equal(rig.boneCount,3);assert.deepEqual(rig.skeleton.bones[1].rest.translation,{x:0,y:1,z:0});
});
test("glTF skin inspection reports joint node references outside the node array",()=>{
 const result=inspectGame3DAsset({filename:"bad-rig.gltf",text:JSON.stringify({asset:{version:"2.0"},nodes:[{}],skins:[{joints:[0,8]}]})});
 assert.equal(result.ok,false);assert.ok(result.errors.some(error=>error.reason==="SKIN_JOINT_NODE_INDEX_INVALID"));
});


import { decodeGame3DGLTFMeshes } from "./Game3DAssetPipeline.js";

test("decodes glTF position and normal accessors into indexed PBR mesh data",()=>{
 const bytes=new ArrayBuffer(3*3*4+3*3*4+3*2),view=new DataView(bytes);
 const positions=[0,0,0,1,0,0,0,1,0],normals=[0,0,1,0,0,1,0,0,1],indices=[0,1,2];
 positions.forEach((v,i)=>view.setFloat32(i*4,v,true));
 normals.forEach((v,i)=>view.setFloat32(36+i*4,v,true));
 indices.forEach((v,i)=>view.setUint16(72+i*2,v,true));
 const json={asset:{version:"2.0"},buffers:[{byteLength:78}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:36},{buffer:0,byteOffset:72,byteLength:6}],accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5126,count:3,type:"VEC3"},{bufferView:2,componentType:5123,count:3,type:"SCALAR"}],materials:[{name:"Paint",pbrMetallicRoughness:{baseColorFactor:[.2,.4,.6,1],metallicFactor:.3,roughnessFactor:.7}}],meshes:[{name:"Triangle",primitives:[{attributes:{POSITION:0,NORMAL:1},indices:2,material:0}]}]};
 const result=decodeGame3DGLTFMeshes(json,[bytes]);
 assert.equal(result.ok,true);assert.equal(result.meshCount,1);assert.deepEqual(result.meshes[0].indices,[0,1,2]);assert.deepEqual(result.meshes[0].positions[1],[1,0,0]);assert.equal(result.meshes[0].material.metallicFactor,.3);assert.equal(result.meshes[0].material.roughnessFactor,.7);
});

test("decodes glTF triangle strips and fans and rejects out-of-bounds accessors",()=>{
 const bytes=new ArrayBuffer(4*3*4),view=new DataView(bytes);
 [0,0,0,1,0,0,1,1,0,0,1,0].forEach((v,i)=>view.setFloat32(i*4,v,true));
 const base={asset:{version:"2.0"},bufferViews:[{buffer:0,byteLength:48}],accessors:[{bufferView:0,componentType:5126,count:4,type:"VEC3"}]};
 const strip=decodeGame3DGLTFMeshes({...base,meshes:[{primitives:[{attributes:{POSITION:0},mode:5}]}]},[bytes]);
 assert.equal(strip.ok,true);assert.deepEqual(strip.meshes[0].indices,[0,1,2,2,1,3]);
 const fan=decodeGame3DGLTFMeshes({...base,meshes:[{primitives:[{attributes:{POSITION:0},mode:6}]}]},[bytes]);
 assert.deepEqual(fan.meshes[0].indices,[0,1,2,0,2,3]);
 const invalid=decodeGame3DGLTFMeshes({...base,accessors:[{bufferView:0,componentType:5126,count:8,type:"VEC3"}],meshes:[{primitives:[{attributes:{POSITION:0}}]}]},[bytes]);
 assert.equal(invalid.ok,false);assert.match(invalid.errors[0].reason,/BOUNDS/);
});
