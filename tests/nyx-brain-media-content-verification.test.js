import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-media-vision-"));
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/media-content-verification.ts","--bundle","--format=esm","--platform=node","--outfile="+join(temp,"vision.mjs")],{stdio:"pipe"});
const {assessMediaContent}=await import(pathToFileURL(join(temp,"vision.mjs")).href);

test("visual assessment checks sampled frame evidence and returns a verified match",async()=>{
 const originalFetch=globalThis.fetch,originalDeno=globalThis.Deno;
 globalThis.Deno={env:{get:name=>name==="GROQ_API_KEY"?"test-key":undefined}};
 let requestBody;
 globalThis.fetch=async(_url,options)=>{
  requestBody=JSON.parse(options.body);
  return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({
   match:"match",observedContent:"A person is ice skating on an indoor rink.",
   matchedRequirements:["person","ice skating"],missingRequirements:[],caveats:[]
  })}}]}),{status:200});
 };
 try{
  const frames=[1,2,3].map(timestampSeconds=>({timestampSeconds,imageDataUrl:"data:image/jpeg;base64,"+"A".repeat(80)}));
  const result=await assessMediaContent({expectedContent:"Find a video of a person ice skating.",frames,mediaKind:"video"});
  assert.equal(result.verified,true);
  assert.equal(result.match,"match");
  assert.equal(requestBody.model,"qwen/qwen3.8-27b");
  assert.equal(requestBody.messages[0].content.filter(part=>part.type==="image_url").length,3);
 }finally{globalThis.fetch=originalFetch;globalThis.Deno=originalDeno;}
});

test("visual assessment does not verify an uncertain or mismatched subject",async()=>{
 const originalFetch=globalThis.fetch,originalDeno=globalThis.Deno;
 globalThis.Deno={env:{get:name=>name==="GROQ_API_KEY"?"test-key":undefined}};
 globalThis.fetch=async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({
  match:"uncertain",observedContent:"A frozen lake is visible.",matchedRequirements:[],missingRequirements:["person ice skating"],caveats:["No skater is visible in sampled frames."]
 })}}]}),{status:200});
 try{
  const frames=[0,5].map(timestampSeconds=>({timestampSeconds,imageDataUrl:"data:image/jpeg;base64,"+"A".repeat(80)}));
  const result=await assessMediaContent({expectedContent:"A person ice skating",frames});
  assert.equal(result.verified,false);
  assert.equal(result.match,"uncertain");
 }finally{globalThis.fetch=originalFetch;globalThis.Deno=originalDeno;}
});

test("visual assessment rejects malformed frame evidence before calling the provider",async()=>{
 const originalDeno=globalThis.Deno;
 globalThis.Deno={env:{get:()=> "test-key"}};
 try{
  await assert.rejects(()=>assessMediaContent({expectedContent:"ice skating",frames:[{timestampSeconds:0,imageDataUrl:"https://example.com/frame.jpg"}]}),error=>error.code==="MEDIA_VISION_FRAME_COUNT");
 }finally{globalThis.Deno=originalDeno;}
});

rmSync(temp,{recursive:true,force:true});
