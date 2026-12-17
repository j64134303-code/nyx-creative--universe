import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-3d-model-"));
const bundle=join(temp,"model.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/3d-model-adapter.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {inspectWavefrontObj,create3DModelAdapter}=await import(pathToFileURL(bundle).href);

const cube=`# editable cube
o TestCube
v -1 -1 -1
v 1 -1 -1
v 1 1 -1
v -1 1 -1
v -1 -1 1
v 1 -1 1
v 1 1 1
v -1 1 1
f 1 2 3 4
f 5 8 7 6
f 1 5 6 2
f 2 6 7 3
f 3 7 8 4
f 5 1 4 8
`;

test("Animation exposes a dedicated editable 3D model capability",()=>{
 const adapter=create3DModelAdapter();
 assert.equal(adapter.studioId,"animation");
 assert.deepEqual(adapter.capabilities[0].operationKinds,["create_3d_model","export_3d_scene"]);
 assert.deepEqual(adapter.capabilities[0].outputKinds,["animation"]);
});

test("3D adapter refuses to claim rigging or animation it cannot export",()=>{
 const adapter=create3DModelAdapter();
 const base={studioId:"animation",capabilityId:"animation.create",outputContract:{kind:"animation"}};
 assert.equal(adapter.validate({...base,action:"create_3d_model"}).valid,true);
 assert.equal(adapter.validate({...base,action:"rig_3d"}).valid,false);
 assert.equal(adapter.validate({...base,action:"animate_3d"}).valid,false);
});

test("Wavefront OBJ parser accepts a real 3D mesh and reports geometry",()=>{
 const result=inspectWavefrontObj(cube);
 assert.equal(result.valid,true);
 assert.equal(result.vertexCount,8);
 assert.equal(result.faceCount,6);
 assert.deepEqual(result.bounds,{min:[-1,-1,-1],max:[1,1,1]});
});

test("Wavefront OBJ parser rejects a flat mesh that is not genuinely 3D",()=>{
 const flat=cube.replace("v -1 -1 -1","v -1 -1 0").replace("v 1 -1 -1","v 1 -1 0").replace("v 1 1 -1","v 1 1 0").replace("v -1 1 -1","v -1 1 0").replace("v -1 -1 1","v -1 -1 0").replace("v 1 -1 1","v 1 -1 0").replace("v 1 1 1","v 1 1 0").replace("v -1 1 1","v -1 1 0");
 assert.equal(inspectWavefrontObj(flat).valid,false);
});

test("Wavefront OBJ parser rejects an oblique but coplanar surface",()=>{
 const plane=`v 0 0 0
v 1 0 1
v 1 1 2
v 0 1 1
v 2 0 2
v 2 1 3
v 3 1 4
v 3 0 3
f 1 2 3 4
f 5 6 7 8
f 1 5 8 2
f 2 8 7 3
f 3 7 6 4
f 4 6 5 1
`;
 assert.equal(inspectWavefrontObj(plane).valid,false);
});

test("Wavefront OBJ parser rejects missing vertex references",()=>{
 const invalid=cube.replace("f 1 2 3 4","f 1 2 3 99");
 assert.equal(inspectWavefrontObj(invalid).valid,false);
});

test("Wavefront OBJ parser rejects external material dependencies",()=>{
 assert.equal(inspectWavefrontObj("mtllib external.mtl\n"+cube).valid,false);
});

rmSync(temp,{recursive:true,force:true});
