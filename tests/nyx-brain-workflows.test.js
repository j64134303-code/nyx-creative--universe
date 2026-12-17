import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-workflows-test-"));
const bundle=join(temp,"workflows.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/studio-workflows.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {STUDIO_WORKFLOWS,validateAllStudioWorkflows,validateStudioWorkflow}=await import(pathToFileURL(bundle).href);
const expected=["film","music","books","voice","games","marketing","characters","audio","animation","comedy","audiobooks","research"];

test("all twelve studios have a specialist workflow",()=>{
 assert.deepEqual(Object.keys(STUDIO_WORKFLOWS).sort(),[...expected].sort());
 validateAllStudioWorkflows();
});

test("every studio workflow contains review, verification, save, import and delivery stages",()=>{
 for(const studioId of expected){
  const stages=STUDIO_WORKFLOWS[studioId].stages;
  const kinds=new Set(stages.map(stage=>stage.kind));
  assert.ok(kinds.has("review"),studioId+" review");
  assert.ok(kinds.has("verify"),studioId+" verification");
  assert.ok(kinds.has("save"),studioId+" save");
  assert.ok(kinds.has("import"),studioId+" import");
  assert.ok(kinds.has("export")||kinds.has("publish"),studioId+" export/delivery");
 }
});

test("all twelve studio workflows can run their own function-specific research stage",()=>{
 const expectedLenses={
  film:/film scenes.*visual language/i,music:/music theory.*instrument references/i,books:/factual grounding/i,
  voice:/pronunciation.*cultural context/i,games:/game genres/i,marketing:/market, audience/i,
  characters:/visual references/i,audio:/sound libraries/i,
  animation:/motion references/i,comedy:/real-world context/i,audiobooks:/distribution platform requirements/i,
  research:/shared Research & Discovery/i
 };
 for(const [studioId,pattern] of Object.entries(expectedLenses)){
  const stage=STUDIO_WORKFLOWS[studioId].stages.find(item=>item.kind==="research");
  assert.ok(stage,studioId+" owns a research stage");
  if(studioId==="research") assert.equal(stage.required,true,"standalone Research remains required"); else { assert.equal(stage.conditional,"if_research_needed",studioId+" research is adaptive"); assert.equal(stage.required,true,studioId+" research must pass when enabled"); }
  assert.match(stage.purpose,pattern,studioId+" research is specialised");
 }
});

test("Research workflow inspects sources before evidence comparison and synthesis",()=>{
 const stages=STUDIO_WORKFLOWS.research.stages;
 const inspection=stages.find(stage=>stage.id==="inspection");
 const verification=stages.find(stage=>stage.id==="verification");
 const synthesis=stages.find(stage=>stage.id==="synthesis");
 assert.ok(inspection&&verification&&synthesis);
 assert.ok(verification.dependsOn.includes("inspection"));
 assert.ok(synthesis.dependsOn.includes("verification"));
});

test("a standalone studio can skip optional research without skipping its actual work",()=>{
 const stages=STUDIO_WORKFLOWS.books.stages;
 const research=stages.find(stage=>stage.id==="research");
 const draft=stages.find(stage=>stage.id==="draft");
 assert.equal(research.conditional,"if_research_needed");
 assert.ok(draft.dependsOn.includes("outline"));
 assert.ok(!draft.dependsOn.includes("research"));
});

test("all stage dependencies point to a real stage and graph has no cycles",()=>{
 for(const workflow of Object.values(STUDIO_WORKFLOWS)) assert.doesNotThrow(()=>validateStudioWorkflow(workflow));
});

test("a standalone Books workflow executes save and delivery without unnecessary research and retries transient failures",async()=>{
 const engineBundle=join(temp,"workflow-engine.mjs");
 execFileSync("npx",["esbuild","supabase/functions/nyx-brain/workflow-engine.ts","--bundle","--format=esm","--platform=node","--outfile="+engineBundle],{stdio:"pipe"});
 const {executeStudioWorkflow}=await import(pathToFileURL(engineBundle).href);
 let briefAttempts=0;
 const workflowEvents=[];
 const result=await executeStudioWorkflow("books",{
  researchNeeded:false,existingMaterialRequested:false,editingExisting:false,
  externalDeliveryRequested:true,publishingRequested:false
 },{brief:"Write a short guide"},new AbortController().signal,{
  executeStage:async stage=>{
   if(stage.id==="brief"&&briefAttempts++===0) return {status:"failed",outputs:{},quality:{passed:false,checks:[]},error:{code:"TEMPORARY",message:"temporary",retryable:true}};
   return {status:"completed",outputs:Object.fromEntries(stage.outputs.map(key=>[key,{stage:stage.id}])),quality:{passed:true,checks:[{name:"test",passed:true,detail:"ok"}]}};
  },
  persistStage:async()=>{},
  emit:async event=>workflowEvents.push(event)
 });
 assert.equal(result.status,"completed");
 assert.deepEqual(result.missingRequiredOutputs,[]);
 assert.ok(result.stages.some(item=>item.stageId==="research"&&item.result.status==="skipped"));
 assert.ok(workflowEvents.some(event=>event.type==="stage_retrying"));
});


test("the owning Music studio cannot skip its required shared-research stage when the task needs evidence",async()=>{
 const engineBundle=join(temp,"workflow-engine-research.mjs");
 execFileSync("npx",["esbuild","supabase/functions/nyx-brain/workflow-engine.ts","--bundle","--format=esm","--platform=node","--outfile="+engineBundle],{stdio:"pipe"});
 const {executeStudioWorkflow}=await import(pathToFileURL(engineBundle).href);
 const result=await executeStudioWorkflow("music",{
  researchNeeded:true,existingMaterialRequested:false,editingExisting:false,
  externalDeliveryRequested:true,publishingRequested:false
 },{brief:"Compose a track using verified historical instruments"},new AbortController().signal,{
  executeStage:async stage=>{
   if(stage.kind==="research") return {status:"failed",outputs:{},quality:{passed:false,checks:[]},error:{code:"RESEARCH_UNAVAILABLE",message:"No research provider",retryable:false}};
   return {status:"completed",outputs:Object.fromEntries(stage.outputs.map(key=>[key,{stage:stage.id}])),quality:{passed:true,checks:[{name:"test",passed:true,detail:"ok"}]}};
  },
  persistStage:async()=>{},
  emit:async()=>{}
 });
 assert.ok(result.stages.some(item=>item.stageId==="music_research"&&item.result.status==="failed"));
 assert.equal(result.status,"partially_completed");
});

rmSync(temp,{recursive:true,force:true});
