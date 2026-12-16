import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-research-media-adapter-"));
const bundle=join(temp,"research-adapter.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/research-adapter.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {createResearchAdapter}=await import(pathToFileURL(bundle).href);

function videoBytes(){
 const b=new Uint8Array(20);b.set([0,0,0,20],0);b.set([...Buffer.from("ftyp")],4);b.set([...Buffer.from("isom")],8);b.set([...Buffer.from("0000")],12);return b;
}
function makeClient(){
 let uploaded=null;
 const storage={
  upload:async(_path,body)=>{uploaded=body;return {data:{path:_path},error:null};},
  download:async()=>({data:new Blob([uploaded]),error:null}),
  createSignedUrl:async(path,_ttl,options)=>({data:{signedUrl:"https://signed.example/"+encodeURIComponent(path)+(options?.download?"?download=1":"")},error:null}),
  remove:async()=>({error:null})
 };
 return {
  storage:{from:()=>storage},
  from:(table)=>{
   const q={insert:(row)=>{return q;},select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{id:"db-operation-1"},error:null}),single:async()=>({data:{id:"db-asset-1"},error:null}),then:(resolve,reject)=>Promise.resolve({error:null}).then(resolve,reject)};
   return q;
  }
 };
}

test("Research media workflow discovers, imports and refuses to certify unplayed video",async()=>{
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async()=>new Response(videoBytes(),{status:200,headers:{"content-type":"video/mp4","content-length":"20"}});
 try{
  let requested;
  const research={
   discoverMedia:async request=>{
    requested=request;
    return [{
     id:"commons-1",title:"Amboseli landscape.mp4",url:"https://commons.wikimedia.org/wiki/File:Amboseli",
     domain:"commons.wikimedia.org",publisher:"Wikimedia Commons",sourceType:"platform",mediaType:"video",
     candidateRelevance:0.9,inspected:true,inspectedText:"Inspected video catalogue metadata.",
     contentSummary:"Amboseli landscape.",claims:[],mediaFileUrl:"https://upload.wikimedia.org/example/amboseli.mp4",
     mediaMetadata:{durationSeconds:60,width:1920,height:1080,mimeType:"video/mp4",playable:true},
     rights:{status:"verified",license:"CC BY 4.0",licenseUrl:"https://creativecommons.org/licenses/by/4.0/",attribution:"Creator",notes:"Licence metadata identified."},
     inspectionChecks:[{name:"catalogue_file_metadata",passed:true,detail:"Inspected."}]
    }];
   }
  };
  const adapter=createResearchAdapter();
  const operation={
   id:"media-1",studioId:"research",capabilityId:"research.media_discovery",action:"search_media",
   objective:"Find and import a one-minute video of Amboseli scenery.",
   inputs:{media:{kind:"video",durationSeconds:60}},dependsOn:[],optionalDependencyIds:[],
   outputContract:{kind:"video",description:"Imported playable video",requiredMetadata:["durationSeconds"],requiredVerification:["playback"]},
   approvalRequired:false,idempotencyKey:"media-1",timeoutMs:300000,retry:{maxAttempts:1,retryableErrors:[]}
  };
  const context={
   userId:"user-1",projectId:"project-1",runId:"run-1",operation,
   intent:{goal:"Find a one-minute video of Amboseli scenery.",intent:"find_existing",requestedDeliverables:[{kind:"video",description:"One-minute scenery video"}],constraints:[],acceptanceCriteria:[],ambiguity:[],confidence:0.99,preserveVerbatim:"Find a one-minute video of Amboseli scenery."},
   inputs:{},signal:new AbortController().signal,services:{research,client:makeClient()}
  };
  assert.equal(adapter.validate(operation).valid,true);
  const result=await adapter.execute(context);
  assert.equal(requested.domain,"existing_video");
  assert.equal(requested.media.durationSeconds,60);
  assert.equal(result.structuredData.saved_asset.mimeType,"video/mp4");
  assert.ok(result.deliveries[0].previewUrl);
  assert.ok(result.deliveries[0].downloadUrl);
  const verified=await adapter.verify(result,[]);
  assert.equal(verified.quality.passed,false);
  assert.ok(verified.quality.checks.some(check=>check.name==="browser_playback"&&!check.passed));
 }finally{globalThis.fetch=originalFetch;}
});

rmSync(temp,{recursive:true,force:true});
