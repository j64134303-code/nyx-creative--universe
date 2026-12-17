import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-deep-research-"));
const bundle=join(temp,"research.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/research-discovery.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {createResearchDiscoveryService,studioResearchGuidance}=await import(pathToFileURL(bundle).href);
const source=(id,domain)=>({id,title:"Evidence "+id,url:"https://"+domain+"/evidence",domain,publisher:domain,sourceType:"academic",candidateRelevance:0.9});
const inspected=(item)=>({...item,inspected:true,inspectedText:"Inspected primary evidence text ".repeat(20),contentSummary:"Evidence",claims:[],rights:{status:"restricted",notes:"Reference only"},inspectionChecks:[{name:"page_inspected",passed:true,detail:"Inspected"}]});

test("deep research follows evidence gaps and seeks independent counterevidence for the owning studio",async()=>{
 let round=0;const purposes=[];
 const provider={
  async discover(request){round++;purposes.push({task:request.task,purpose:request.purpose});return round===1?[source("a","alpha.example"),source("b","beta.example")]:[source("c","gamma.example"),source("d","delta.example")];},
  async inspect(item){return inspected(item);},
  async synthesize(_request,sources){return sources.length<4
   ?{findings:[{claim:"Initial supported finding",sourceIds:["a","b"],confidence:"medium"}],disagreements:[],gaps:["Find an independent counterexample and inspect an additional primary source."]}
   :{findings:[{claim:"Finding supported by inspected evidence",sourceIds:["a","b","c","d"],confidence:"high"}],disagreements:["The sources differ on the scope of the result."],gaps:[]};}
 };
 const service=createResearchDiscoveryService(provider);
 const result=await service.investigate({task:"Research game-player retention mechanics",domain:"technical",studioId:"games",purpose:"Support game design",depth:"deep"});
 assert.equal(result.investigation.rounds,2);
 assert.equal(result.investigation.independentDomains,4);
 assert.equal(result.investigation.adversarialReview,true);
 assert.equal(result.gaps.length,0);
 assert.equal(result.findings[0].sourceIds.length,4);
 assert.ok(purposes[0].purpose.includes("Game creation"));
 assert.ok(purposes[1].task.includes("counterevidence")||purposes[1].task.includes("unresolved"));
});

test("deep research stops when follow-up searches cannot find new evidence and records the gap",async()=>{
 let searches=0;
 const one=source("one","only.example");
 const provider={
  async discover(){searches++;return searches===1?[one]:[one];},
  async inspect(item){return inspected(item);},
  async synthesize(){return {findings:[{claim:"Limited finding",sourceIds:["one"],confidence:"low"}],disagreements:[],gaps:["No independent corroboration yet."]};}
 };
 const result=await createResearchDiscoveryService(provider).investigate({task:"Research a specialist topic",domain:"facts",studioId:"research",purpose:"Deep evidence",depth:"deep"});
 assert.equal(result.investigation.rounds,2);
 assert.equal(result.sources.length,1);
 assert.ok(result.gaps.some(gap=>gap.includes("independent source domains")));
 assert.ok(result.investigation.stopReason.includes("No new independent sources"));
});

test("each studio receives a distinct research lens",()=>{
 for(const id of ["games","film","audio","music","marketing","animation","characters","books","voice","comedy","audiobooks","research"]){
  assert.ok(studioResearchGuidance(id).length>80,id+" has a research lens");
 }
 assert.match(studioResearchGuidance("games"),/game genres.*mechanics.*engines/i);
 assert.match(studioResearchGuidance("film"),/shot composition.*editing grammar/i);
});

rmSync(temp,{recursive:true,force:true});
