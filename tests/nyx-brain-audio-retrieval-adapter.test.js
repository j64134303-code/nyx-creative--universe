import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-audio-retrieval-"));
const bundle=join(temp,"audio-adapter.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/audio-retrieval-adapter.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {createAudioRetrievalAdapter}=await import(pathToFileURL(bundle).href);
const audioBytes=new Uint8Array([0x49,0x44,0x33,4,0,0,0,0,0,0,0,0,0]);
function client(){
 let uploaded;
 const storage={upload:async(_p,b)=>{uploaded=b;return {error:null};},download:async()=>({data:new Blob([uploaded]),error:null}),createSignedUrl:async(p,_t,o)=>({data:{signedUrl:"https://signed.example/"+p+(o?.download?"?download=1":"")},error:null}),remove:async()=>({error:null})};
 return {storage:{from:()=>storage},from:()=>{const q={insert:row=>q,select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{id:"db-operation-audio"},error:null}),single:async()=>({data:{id:"db-asset-audio"},error:null}),then:(resolve,reject)=>Promise.resolve({error:null}).then(resolve,reject)};return q;}};
}
const source={id:"openverse-audio-1",title:"Forest ambience",url:"https://commons.wikimedia.org/wiki/File:Forest_ambience.mp3",domain:"commons.wikimedia.org",publisher:"Wikimedia Commons",author:"Field Recorder",sourceType:"platform",mediaType:"audio",candidateRelevance:0.9,inspected:true,inspectedText:"Audio source catalogue metadata inspected.",contentSummary:"Forest ambience",claims:[],mediaFileUrl:"https://upload.wikimedia.org/example/forest.mp3",mediaMetadata:{durationSeconds:5,mimeType:"audio/mpeg",playable:true},rights:{status:"verified",license:"CC BY 4.0",licenseUrl:"https://creativecommons.org/licenses/by/4.0/",attribution:"Field Recorder",notes:"Attribution required."},inspectionChecks:[{name:"catalogue_metadata",passed:true,detail:"Inspected"}]};
function context(research){
 const operation={id:"audio-recording-1",studioId:"audio",capabilityId:"audio.discover_recordings",action:"search_recordings",objective:"Find a forest ambience sound.",inputs:{media:{kind:"audio",durationSeconds:5}},dependsOn:[],optionalDependencyIds:[],outputContract:{kind:"audio",description:"Imported recording",requiredMetadata:[],requiredVerification:[]},approvalRequired:false,idempotencyKey:"audio-recording-1",timeoutMs:300000,retry:{maxAttempts:1,retryableErrors:[]}};
 return {userId:"user-1",projectId:"project-1",runId:"run-1",operation,intent:{goal:"Find a forest ambience sound",intent:"find_existing",requestedDeliverables:[{kind:"audio",description:"Forest ambience"}],constraints:[],acceptanceCriteria:[],ambiguity:[],confidence:0.99,preserveVerbatim:"Find a forest ambience sound"},inputs:{},signal:new AbortController().signal,services:{research,client:client()}};
}
test("Audio independently discovers and imports a real source recording with provenance",async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response(audioBytes,{status:200,headers:{"content-type":"audio/mpeg","content-length":String(audioBytes.length)}});
 try{
  let request;const adapter=createAudioRetrievalAdapter();const ctx=context({discoverMedia:async value=>{request=value;return [source];}});
  assert.equal(adapter.validate(ctx.operation).valid,true);
  const result=await adapter.execute(ctx);
  assert.equal(request.studioId,"audio");assert.equal(request.domain,"existing_audio");
  assert.equal(result.assets[0].mimeType,"audio/mpeg");
  assert.equal(result.structuredData.audio_master.id,result.assets[0].id);
  assert.equal(result.structuredData.source.license,"CC BY 4.0");
  assert.ok(result.deliveries[0].previewUrl);assert.ok(result.deliveries[0].downloadUrl);
  assert.equal(result.quality.passed,true);
  const playbackRequired=await adapter.verify(result,[{id:"playback",required:true,verification:"playback",description:"Audio playback"}]);
  assert.equal(playbackRequired.quality.passed,false);
 }finally{globalThis.fetch=original;}
});
rmSync(temp,{recursive:true,force:true});
