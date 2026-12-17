import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-film-retrieval-"));
const bundle=join(temp,"film-adapter.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/film-retrieval-adapter.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {createFilmRetrievalAdapter}=await import(pathToFileURL(bundle).href);

function bytes(kind){
 if(kind==="video"){const b=new Uint8Array(20);b.set([0,0,0,20],0);b.set([...Buffer.from("ftyp")],4);b.set([...Buffer.from("isom")],8);b.set([...Buffer.from("0000")],12);return b;}
 return new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0]);
}
function client(){
 let uploaded;
 const storage={upload:async(_p,b)=>{uploaded=b;return {error:null};},download:async()=>({data:new Blob([uploaded]),error:null}),createSignedUrl:async(p,_t,o)=>({data:{signedUrl:"https://signed.example/"+p+(o?.download?"?download=1":"")},error:null}),remove:async()=>({error:null})};
 return {storage:{from:()=>storage},from:()=>{const q={insert:row=>q,select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{id:"db-operation-1"},error:null}),single:async()=>({data:{id:"db-asset-1"},error:null}),then:(resolve,reject)=>Promise.resolve({error:null}).then(resolve,reject)};return q;}};
}
function source(kind){
 return {id:"commons-1",title:kind==="video"?"Scenic mountain.mp4":"Mountain scenery.png",url:"https://commons.wikimedia.org/wiki/File:Mountain",
  domain:"commons.wikimedia.org",publisher:"Wikimedia Commons",sourceType:"platform",mediaType:kind,candidateRelevance:0.9,
  inspected:true,inspectedText:"Inspected catalogue entry.",contentSummary:"Mountain scenery.",claims:[],
  mediaFileUrl:kind==="video"?"https://upload.wikimedia.org/example/mountain.mp4":"https://upload.wikimedia.org/example/mountain.png",
  mediaMetadata:kind==="video"?{durationSeconds:60,width:1920,height:1080,mimeType:"video/mp4",playable:true}:{width:1600,height:900,mimeType:"image/png"},
  rights:{status:"restricted",license:"",licenseUrl:"",attribution:"Wikimedia Commons",notes:"Reference only."},
  inspectionChecks:[{name:"catalogue_file_metadata",passed:true,detail:"Inspected."}]};
}
function context(kind,research){
 const operation={id:"film-media-1",studioId:"film",capabilityId:"film.retrieve",action:kind==="video"?"search_video":"search_image",
  objective:"Find and import existing media.",inputs:{media:{kind,durationSeconds:kind==="video"?60:undefined}},dependsOn:[],optionalDependencyIds:[],
  outputContract:{kind,description:"Imported media",requiredMetadata:[],requiredVerification:[]},approvalRequired:false,idempotencyKey:"film-media-1",timeoutMs:300000,retry:{maxAttempts:1,retryableErrors:[]}};
 return {userId:"user-1",projectId:"project-1",runId:"run-1",operation,
  intent:{goal:"Find scenic mountain media.",intent:"find_existing",requestedDeliverables:[{kind,description:"Scenic mountain media"}],constraints:[],acceptanceCriteria:[],ambiguity:[],confidence:0.99,preserveVerbatim:"Find scenic mountain media."},
  inputs:{},signal:new AbortController().signal,services:{research,client:client()}};
}

test("Film independently finds and imports an existing video without assigning Research as a collaborator",async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response(bytes("video"),{status:200,headers:{"content-type":"video/mp4","content-length":"20"}});
 try{
  let request;const adapter=createFilmRetrievalAdapter();
  const ctx=context("video",{discoverMedia:async value=>{request=value;return [source("video")];}});
  assert.equal(adapter.validate(ctx.operation).valid,true);
  const result=await adapter.execute(ctx);
  assert.equal(request.studioId,"film");assert.equal(request.domain,"existing_video");
  assert.equal(result.assets[0].mimeType,"video/mp4");
  assert.equal(result.structuredData.import_reference.storageBucket,"nyx-project-assets");
  assert.equal(result.quality.passed,false);
  const verified=await adapter.verify(result,[]);
  assert.equal(verified.quality.passed,false);
 }finally{globalThis.fetch=original;}
});

test("Film independently imports scenic and attraction images into Project Files",async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response(bytes("image"),{status:200,headers:{"content-type":"image/png","content-length":"12"}});
 try{
  let request;const adapter=createFilmRetrievalAdapter();
  const result=await adapter.execute(context("image",{discoverMedia:async value=>{request=value;return [source("image")];}}));
  assert.equal(request.domain,"existing_image");
  assert.equal(result.assets[0].mimeType,"image/png");
  assert.equal(result.quality.passed,true);
  assert.ok(result.deliveries[0].previewUrl);
  assert.ok(result.deliveries[0].downloadUrl);
  assert.equal((await adapter.verify(result,[])).quality.passed,true);
 }finally{globalThis.fetch=original;}
});

test("Film imports the requested number of distinct editing clips instead of returning one and hiding the rest",async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response(bytes("video"),{status:200,headers:{"content-type":"video/mp4","content-length":"20"}});
 try{
  const adapter=createFilmRetrievalAdapter(),ctx=context("video",{discoverMedia:async()=>[
   source("video"),{...source("video"),id:"commons-2",title:"Second mountain clip.mp4",mediaFileUrl:"https://upload.wikimedia.org/example/mountain-2.mp4"}
  ]});
  ctx.operation.inputs.media.quantity=2;
  const result=await adapter.execute(ctx);
  assert.equal(result.assets.length,2);
  assert.equal(result.deliveries.length,2);
  assert.equal(result.structuredData.sources.length,2);
  assert.equal(result.quality.checks.find(check=>check.name==="requested_quantity").passed,true);
 }finally{globalThis.fetch=original;}
});

test("Film blocks a requested multi-clip collection when discovery finds too few usable files",async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response(bytes("video"),{status:200,headers:{"content-type":"video/mp4","content-length":"20"}});
 try{
  const adapter=createFilmRetrievalAdapter(),ctx=context("video",{discoverMedia:async()=>[source("video")]});
  ctx.operation.inputs.media.quantity=2;
  const result=await adapter.execute(ctx);
  assert.equal(result.assets.length,1);
  assert.equal(result.status,"blocked");
  assert.equal(result.quality.checks.find(check=>check.name==="requested_quantity").passed,false);
  assert.equal(result.error.code,"INSUFFICIENT_MEDIA_RESULTS");
 }finally{globalThis.fetch=original;}
});

rmSync(temp,{recursive:true,force:true});
