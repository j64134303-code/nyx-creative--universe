import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-intent-validation-"));
const bundle=join(temp,"intent-validation.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/intent-validation.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {inspectIntentFrame,assertValidIntentFrame}=await import(pathToFileURL(bundle).href);

const valid={
 goal:"Find five short videos showing people ice skating.",
 intent:"find_existing",
 requestedDeliverables:[{kind:"video",description:"Five relevant videos",quantity:5}],
 constraints:[{kind:"must",statement:"Each result must actually show ice skating.",source:"explicit"}],
 acceptanceCriteria:[{id:"relevance",description:"Each video visibly shows ice skating.",verification:"content",required:true},
  {id:"quantity",description:"Return five distinct videos.",verification:"metadata",required:true}],
 ambiguity:[],confidence:0.97,preserveVerbatim:"Find five short videos showing people ice skating."
};

test("valid semantic intent frames pass the deterministic boundary",()=>{
 assert.deepEqual(inspectIntentFrame(valid),[]);
 assert.doesNotThrow(()=>assertValidIntentFrame(valid));
});

test("malformed or invented intent categories are rejected",()=>{
 assert.ok(inspectIntentFrame({...valid,intent:"search_magic"}).some(issue=>issue.path==="intent"));
 assert.ok(inspectIntentFrame({...valid,requestedDeliverables:[{kind:"teleport",description:""}]}).some(issue=>issue.path.startsWith("requestedDeliverables")));
});

test("quantity, constraint provenance and verification methods are validated",()=>{
 assert.ok(inspectIntentFrame({...valid,requestedDeliverables:[{kind:"video",description:"Videos",quantity:0}]}).some(issue=>issue.path.endsWith(".quantity")));
 assert.ok(inspectIntentFrame({...valid,constraints:[{kind:"must",statement:"No unrelated footage",source:"guessed"}]}).some(issue=>issue.path==="constraints[0]"));
 assert.ok(inspectIntentFrame({...valid,acceptanceCriteria:[{id:"x",description:"Check",verification:"magic",required:true}]}).some(issue=>issue.path==="acceptanceCriteria[0]"));
});

test("duplicate acceptance IDs and invalid active studio IDs are rejected",()=>{
 assert.ok(inspectIntentFrame({...valid,acceptanceCriteria:[valid.acceptanceCriteria[0],valid.acceptanceCriteria[0]]}).some(issue=>issue.path==="acceptanceCriteria[1]"));
 assert.ok(inspectIntentFrame({...valid,entryStudioId:"researcher"}).some(issue=>issue.path==="entryStudioId"));
});

test("the original creator request cannot be silently dropped",()=>{
 assert.ok(inspectIntentFrame({...valid,preserveVerbatim:" "}).some(issue=>issue.path==="preserveVerbatim"));
});

rmSync(temp,{recursive:true,force:true});
