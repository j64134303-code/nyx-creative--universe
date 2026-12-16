import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-research-provider-"));
const bundle=join(temp,"provider.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/tavily-research-provider.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {createTavilyResearchProvider}=await import(pathToFileURL(bundle).href);

test("Tavily research separates search leads from inspected publisher evidence",async()=>{
 const originalFetch=globalThis.fetch;
 const calls=[];
 globalThis.fetch=async(url,init)=>{
  calls.push({url:String(url),body:JSON.parse(String(init.body))});
  if(String(url).endsWith("/search")) return new Response(JSON.stringify({results:[{
   title:"Research paper",url:"https://www.example.edu/paper",content:"Search snippet only",score:0.92,published_date:"2026-01-01"
  }]}),{status:200,headers:{"Content-Type":"application/json"}});
  return new Response(JSON.stringify({results:[{
   url:"https://www.example.edu/paper",
   raw_content:"This is the inspected publisher page text. It contains more than two hundred and forty characters of research evidence about the subject, with a Creative Commons CC BY 4.0 licence statement and additional methodological details to support careful synthesis. ".repeat(2)
  }]}),{status:200,headers:{"Content-Type":"application/json"}});
 };
 try{
  const provider=createTavilyResearchProvider({apiKey:"test-key",planQueries:async()=>["elephant family structure primary research","elephant matriarch leadership field observations"],synthesize:async(question,sources)=>({
   title:"Evidence review",executiveSummary:"A grounded summary.",findings:[{claim:"The inspected page supports this finding.",sourceIds:[sources[0].id],confidence:"high"}],methodology:"Publisher text inspection.",uncertainties:[],conclusion:"The source supports the limited finding."
  })});
  const request={task:"Investigate a scientific question",domain:"science",studioId:"research",purpose:"Verify evidence",requireIndependentSources:1};
  const candidates=await provider.discover(request);
  assert.equal(candidates.length,1);
  assert.equal(candidates[0].sourceType,"academic");
  assert.equal(candidates[0].snippet,"Search snippet only");
  const inspected=await provider.inspect(candidates[0],request);
  assert.equal(inspected.inspected,true);
  assert.ok(inspected.inspectedText.length>=240);
  assert.equal(inspected.rights.status,"verified");
  const synthesis=await provider.synthesize(request,[inspected]);
  assert.equal(synthesis.findings[0].sourceIds[0],inspected.id);
  assert.equal(calls.length,3);
  assert.equal(calls[0].url,"https://api.tavily.com/search");
  assert.equal(calls[1].url,"https://api.tavily.com/search");
  assert.equal(calls[2].url,"https://api.tavily.com/extract");
 }finally{
  globalThis.fetch=originalFetch;
 }
});

test("research provider never treats an uninspected snippet as evidence",async()=>{
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async(url)=>String(url).endsWith("/search")
  ?new Response(JSON.stringify({results:[{title:"Lead",url:"https://example.org/page",content:"snippet",score:0.8}]}),{status:200})
  :new Response(JSON.stringify({results:[]}),{status:200});
 try{
  const provider=createTavilyResearchProvider({apiKey:"test-key",synthesize:async()=>{throw new Error("Must not synthesize empty inspected evidence.");}});
  const [candidate]=await provider.discover({task:"Find evidence",domain:"facts",studioId:"books",purpose:"Fact check"});
  const inspected=await provider.inspect(candidate,{task:"Find evidence",domain:"facts",studioId:"books",purpose:"Fact check"});
  assert.equal(inspected.inspected,false);
  assert.equal(inspected.inspectedText,"");
 }finally{globalThis.fetch=originalFetch;}
});

rmSync(temp,{recursive:true,force:true});
