import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-adapter-kit-test-"));
const bundle=join(temp,"adapter.mjs");
execFileSync("npx",["esbuild","tests/fixtures/nyx-brain-adapter-entry.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {createStudioAdapter,registerStudioAdapter,getRuntimeCapability,findCapability}=await import(pathToFileURL(bundle).href);
const capability={...findCapability("books.manuscript"),availability:"implemented"};
const adapter=createStudioAdapter({
 studioId:"books",version:"test-adapter-1",capabilities:[capability],
 executeStage:async stage=>({
  status:"completed",
  outputs:Object.fromEntries(stage.outputs.map(key=>[key,{stage:stage.id}])),
  quality:{passed:true,checks:[{name:"complete",passed:true,detail:"Stage completed."}]}
 })
});

test("adapter SDK registers only capabilities owned by its studio",()=>{
 registerStudioAdapter(adapter);
 assert.equal(getRuntimeCapability("books.manuscript").availability,"implemented");
 assert.equal(getRuntimeCapability("music.compose").availability,"planned");
});

test("adapter SDK validates exact supported action and output kind",()=>{
 const base={id:"book-1",studioId:"books",capabilityId:"books.manuscript",action:"draft",objective:"Write",inputs:{brief:"Write a book"},dependsOn:[],optionalDependencyIds:[],outputContract:{kind:"document",description:"Manuscript",requiredMetadata:[],requiredVerification:[]},approvalRequired:false,idempotencyKey:"book-1",timeoutMs:30000,retry:{maxAttempts:1,retryableErrors:[]}};
 assert.equal(adapter.validate(base).valid,true,JSON.stringify(adapter.validate(base).errors));
 assert.equal(adapter.validate({...base,action:"publish_campaign"}).valid,false);
 assert.equal(adapter.validate({...base,outputContract:{...base.outputContract,kind:"audio"}}).valid,false);
});

test("adapter SDK runs the complete studio workflow before returning a result",async()=>{
 const op={id:"book-2",studioId:"books",capabilityId:"books.manuscript",action:"draft",objective:"Write",inputs:{brief:"Write"},dependsOn:[],optionalDependencyIds:[],outputContract:{kind:"document",description:"Manuscript",requiredMetadata:[],requiredVerification:[]},approvalRequired:false,idempotencyKey:"book-2",timeoutMs:30000,retry:{maxAttempts:1,retryableErrors:[]}};
 const context={userId:"user",runId:"run",operation:op,intent:{goal:"Write",intent:"create_new"},inputs:{},signal:new AbortController().signal};
 const result=await adapter.execute(context);
 assert.equal(result.status,"completed");
 assert.equal(result.structuredData.saved_asset.stage,"books_save");
 assert.equal(result.structuredData.import_reference.stage,"books_import");
 assert.equal(result.structuredData.download_reference.stage,"books_export");
 const verified=await adapter.verify(result,[{id:"complete",description:"Complete",verification:"content",required:true}]);
 assert.equal(verified.quality.passed,true,JSON.stringify({status:result.status,quality:result.quality,outputs:result.structuredData}));
 const rejected=await adapter.verify({...result,quality:{passed:true,checks:[]} },[{id:"complete",description:"Complete",verification:"content",required:true}]);
 assert.equal(rejected.quality.passed,false);
});

rmSync(temp,{recursive:true,force:true});
