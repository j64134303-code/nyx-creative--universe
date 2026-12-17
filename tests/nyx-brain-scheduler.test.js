import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-scheduler-test-"));
const bundle=join(temp,"scheduler.mjs");
execFileSync("npx",["esbuild","tests/fixtures/nyx-brain-scheduler-entry.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {executeWorkPlan,registerStudioAdapter,listCapabilities}=await import(pathToFileURL(bundle).href);
const all=listCapabilities();
const capability=id=>({...all.find(item=>item.id===id),availability:"implemented"});
const calls={books:0,audiobooks:0,audio:0};
let retryAttempts=0;
const adapter=(studioId,capabilities,execute)=>({
  studioId,version:"test-1",capabilities,
  validate:()=>({valid:true,errors:[]}),
  plan:async()=>[],
  execute,
  verify:async result=>({...result,status:"completed",quality:{passed:true,checks:[{name:"verified",passed:true,detail:"Test verification passed."}]}}),
  classifyFailure:()=>({code:"TRANSIENT_TEST",retryable:true})
});
const success=(op,studioId)=>({
  operationId:op.id,studioId,status:"completed",summary:"Test output",assets:[],
  quality:{passed:true,checks:[{name:"test",passed:true,detail:"ok"}]},
  startedAt:new Date().toISOString(),finishedAt:new Date().toISOString()
});
registerStudioAdapter(adapter("books",[capability("books.manuscript")],async ctx=>{
  calls.books++;
  if(ctx.operation.id==="optional-book") return {...success(ctx.operation,"books"),status:"failed",quality:{passed:false,checks:[]}};
  return success(ctx.operation,"books");
}));
registerStudioAdapter(adapter("audiobooks",[capability("audiobooks.produce")],async ctx=>{
  calls.audiobooks++;return success(ctx.operation,"audiobooks");
}));
registerStudioAdapter(adapter("audio",[capability("audio.design_mix")],async ctx=>{
  calls.audio++;
  if(ctx.operation.id==="timeout-audio") return new Promise(()=>{});
  if(ctx.operation.id==="retry-audio"&&retryAttempts++===0) throw new Error("temporary network error");
  return success(ctx.operation,"audio");
}));

const intent={goal:"Produce requested output",intent:"create_new",requestedDeliverables:[{kind:"document",description:"output"}],constraints:[],acceptanceCriteria:[],ambiguity:[],confidence:1,preserveVerbatim:"produce output"};
function op(id,studioId,capabilityId,action,dependsOn=[],optionalDependencyIds=[],approvalRequired=false){
 return {id,studioId,capabilityId,action,objective:"Test objective",inputs:{},dependsOn,optionalDependencyIds,
 outputContract:{kind:"document",description:"Output",requiredMetadata:[],requiredVerification:[]},
 approvalRequired,idempotencyKey:"test-"+id,timeoutMs:5000,retry:{maxAttempts:2,retryableErrors:[]}};
}
function work(operations,collaborationRequired=false){
 const assignments=[...new Set(operations.map(item=>item.studioId))].map(studioId=>({
 studioId,purpose:"Own specialist output",ownedOutputs:operations.filter(op=>op.studioId===studioId).map(op=>op.id),
 operationIds:operations.filter(op=>op.studioId===studioId).map(op=>op.id),requiredInputs:[],optionalInputs:[],reason:"Concrete work owned by this studio."
 }));
 return {runId:crypto.randomUUID(),intent,assignments,operations,executionWaves:[],collaborationRequired,collaborationReason:collaborationRequired?"Required cross-studio handoff.":null,unresolvedCapabilityGaps:[],planVersion:1};
}
let events=[];
const hooks=(extra={})=>({
 emit:async event=>{events.push(event);},persistResult:async()=>{},
 resolveInputs:async()=>({}),...extra
});

test("one studio completes its work independently without collaboration",async()=>{
 events=[];
 const plan=work([op("book-alone","books","books.manuscript","draft")]);
 plan.executionWaves=[["book-alone"]];
 const result=await executeWorkPlan(plan,{userId:"user",intent,signal:new AbortController().signal},hooks());
 assert.equal(result.status,"completed");
 assert.equal(calls.books,1);
 assert.equal(events.some(event=>event.type==="handoff_created"),false);
});

test("a completed status without a real saved downloadable asset fails the delivery gate",async()=>{
 events=[];
 const item=op("fake-download","books","books.manuscript","draft");
 item.outputContract.requiredMetadata=["saved_asset","asset_id","download_reference"];
 item.outputContract.requiredVerification=["storage_readback","file_integrity","download"];
 const plan=work([item]);plan.executionWaves=[["fake-download"]];
 const result=await executeWorkPlan(plan,{userId:"user",intent,signal:new AbortController().signal},hooks());
 assert.equal(result.status,"failed");
 assert.equal(result.operations[0].error.code,"DOWNLOADABLE_DELIVERABLE_MISSING");
 assert.ok(result.operations[0].quality.checks.some(check=>check.name==="downloadable_deliverable_gate"&&!check.passed));
});

test("collaborating studios exchange an explicit completed handoff",async()=>{
 events=[];
 const a=op("book-source","books","books.manuscript","draft");
 const b=op("audio-book","audiobooks","audiobooks.produce","validate_manuscript",["book-source"]);
 const plan=work([a,b],true);plan.executionWaves=[["book-source"],["audio-book"]];
 const result=await executeWorkPlan(plan,{userId:"user",intent,signal:new AbortController().signal},hooks());
 assert.equal(result.status,"completed");
 assert.ok(events.some(event=>event.type==="handoff_created"&&event.payload.fromStudio==="books"&&event.payload.toStudio==="audiobooks"));
});

test("optional handoff failure does not block independent audio work",async()=>{
 events=[];
 const a=op("optional-book","books","books.manuscript","draft");
 const b=op("audio-independent","audio","audio.design_mix","mix_audio",[],["optional-book"]);
 const plan=work([a,b],true);plan.executionWaves=[["optional-book","audio-independent"]];
 const result=await executeWorkPlan(plan,{userId:"user",intent,signal:new AbortController().signal},hooks());
 assert.equal(result.status,"partially_completed");
 assert.equal(calls.audio,1);
 assert.deepEqual(result.failedOperationIds,["optional-book"]);
});

test("retryable provider failures are retried within the operation budget",async()=>{
 events=[];retryAttempts=0;
 const item=op("retry-audio","audio","audio.design_mix","mix_audio");
 const plan=work([item]);plan.executionWaves=[["retry-audio"]];
 const before=calls.audio;
 const result=await executeWorkPlan(plan,{userId:"user",intent,signal:new AbortController().signal},hooks());
 assert.equal(result.status,"completed");
 assert.equal(calls.audio-before,2);
 assert.ok(events.some(event=>event.type==="operation_retrying"));
});

test("operation timeouts terminate adapters that ignore cancellation",async()=>{
 events=[];
 const item=op("timeout-audio","audio","audio.design_mix","mix_audio");
 item.timeoutMs=5;
 const plan=work([item]);plan.executionWaves=[["timeout-audio"]];
 const before=calls.audio;
 const result=await executeWorkPlan(plan,{userId:"user",intent,signal:new AbortController().signal},hooks());
 assert.equal(result.status,"failed");
 assert.equal(calls.audio-before,2);
 assert.deepEqual(result.failedOperationIds,["timeout-audio"]);
});

test("external approval gates stop work until the creator explicitly approves",async()=>{
 events=[];
 const b=op("publish-gate","audio","audio.design_mix","mix_audio",[],[],true);
 const plan=work([b]);plan.executionWaves=[["publish-gate"]];
 const before=calls.audio;
 const result=await executeWorkPlan(plan,{userId:"user",intent,signal:new AbortController().signal},hooks({requestApproval:async()=>undefined}));
 assert.equal(result.status,"waiting_approval");
 assert.deepEqual(result.waitingApprovalOperationIds,["publish-gate"]);
 assert.equal(calls.audio,before);
});

rmSync(temp,{recursive:true,force:true});
