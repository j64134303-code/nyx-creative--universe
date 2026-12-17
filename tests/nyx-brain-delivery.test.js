import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-delivery-test-"));
const bundle=join(temp,"delivery.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/deliverables.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {saveVerifiedAsset}=await import(pathToFileURL(bundle).href);
const bytes=new Uint8Array([82,73,70,70,4,0,0,0,87,65,86,69]);
const baseInput={
 userId:"11111111-1111-4111-8111-111111111111",
 projectId:"22222222-2222-4222-8222-222222222222",
 runId:"33333333-3333-4333-8333-333333333333",
 operationId:"audio-mix",studioId:"audio",kind:"audio",
 title:"Test mix",fileName:"test.wav",mimeType:"audio/wav",bytes,
 provenance:{sourceOperationId:"audio-mix",studioId:"audio",sourceType:"generated",checks:["generated_by_test"]},
 verificationChecks:[{name:"wav_container",passed:true,detail:"Container inspected."}]
};
function mockClient({manifestFails=false,readbackCorrupt=false}={}){
 const calls={uploaded:false,removed:false,assetDeleted:false,manifestInserted:false};
 return {calls,
  storage:{from:()=>({
   upload:async()=>{calls.uploaded=true;return {error:null};},
   download:async()=>({data:new Blob([readbackCorrupt?new Uint8Array([...bytes.slice(0,-1),bytes[bytes.length-1]^0xff]):bytes]),error:null}),
   createSignedUrl:async(_path,_ttl,options)=>({data:{signedUrl:options?.download?"https://signed.test/download":"https://signed.test/preview"},error:null}),
   remove:async()=>{calls.removed=true;return {error:null};}
  })},
  from:table=>{
   if(table==="nyx_brain_operations"){
    const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{id:"44444444-4444-4444-8444-444444444444"},error:null})};
    return q;
   }
   return {
    insert:value=>{
     if(table==="nyx_project_assets") return {select:()=>({single:async()=>({data:{id:value.id},error:null})})};
     calls.manifestInserted=true;
     return Promise.resolve({error:manifestFails?{message:"manifest insert failed"}:null});
    },
    delete:()=>({eq:()=>({eq:async()=>{calls.assetDeleted=true;return {error:null};}})})
   };
  }
 };
}

test("save verifies bytes, stores project asset and returns preview/import/download access",async()=>{
 const client=mockClient();
 const result=await saveVerifiedAsset(client,baseInput);
 assert.equal(client.calls.uploaded,true);
 assert.equal(result.asset.byteSize,bytes.byteLength);
 assert.equal(result.previewUrl,"https://signed.test/preview");
 assert.equal(result.downloadUrl,"https://signed.test/download");
 assert.equal(result.import.storageBucket,"nyx-project-assets");
 assert.equal(result.asset.verification.passed,true);
});

test("unverified outputs are rejected before storage upload",async()=>{
 const client=mockClient();
 await assert.rejects(()=>saveVerifiedAsset(client,{...baseInput,verificationChecks:[{name:"decode",passed:false,detail:"failed"}]}),/cannot mark an asset complete/);
 assert.equal(client.calls.uploaded,false);
});

test("same-size storage corruption is rejected by the SHA-256 readback check",async()=>{
 const client=mockClient({readbackCorrupt:true});
 await assert.rejects(()=>saveVerifiedAsset(client,baseInput),/content does not match the original output hash/);
 assert.equal(client.calls.assetDeleted,true);
 assert.equal(client.calls.removed,true);
});

test("failed deliverable manifest rolls back the project asset and stored bytes",async()=>{
 const client=mockClient({manifestFails:true});
 await assert.rejects(()=>saveVerifiedAsset(client,baseInput),/manifest could not be saved/);
 assert.equal(client.calls.assetDeleted,true);
 assert.equal(client.calls.removed,true);
});

rmSync(temp,{recursive:true,force:true});
