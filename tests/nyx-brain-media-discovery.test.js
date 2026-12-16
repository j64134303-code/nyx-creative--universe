import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-media-provider-"));
const bundle=join(temp,"media.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/media-discovery-provider.ts","supabase/functions/nyx-brain/research-discovery.ts","--bundle","--format=esm","--platform=node","--outdir="+temp],{stdio:"pipe"});
const {createCommonsArchiveMediaProvider}=await import(pathToFileURL(join(temp,"media-discovery-provider.js")).href);
const {createResearchDiscoveryService}=await import(pathToFileURL(join(temp,"research-discovery.js")).href);

const fallback={
 discover:async()=>[],
 inspect:async source=>({...source,inspected:false,inspectedText:"",contentSummary:"",claims:[],rights:{status:"restricted",notes:"reference only"},inspectionChecks:[]}),
 synthesize:async()=>({findings:[],disagreements:[],gaps:[]})
};

test("media discovery returns inspected direct video files and accepts near-target duration",async()=>{
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async(url)=>{
  const value=String(url);
  if(value.includes("commons.wikimedia.org")){
   return new Response(JSON.stringify({query:{pages:{"1":{
    pageid:1,title:"File:Scenic waterfall.mp4",
    imageinfo:[{url:"https://upload.wikimedia.org/example/waterfall.mp4",mime:"video/mp4",size:1200000,width:1920,height:1080,
     extmetadata:{ImageDescription:{value:"A waterfall in a forest."},LicenseShortName:{value:"CC BY 4.0"},LicenseUrl:{value:"https://creativecommons.org/licenses/by/4.0/"},Duration:{value:"58"}}}]
   }}}}),{status:200});
  }
  if(value.includes("archive.org/advancedsearch.php")) return new Response(JSON.stringify({response:{docs:[]}}),{status:200});
  throw new Error("Unexpected request: "+value);
 };
 try{
  const provider=createCommonsArchiveMediaProvider(fallback);
  const service=createResearchDiscoveryService(provider);
  const found=await service.discoverMedia({task:"Find a scenic waterfall video",domain:"existing_video",studioId:"film",purpose:"Footage",media:{kind:"video",durationSeconds:60}});
  assert.equal(found.length,1);
  assert.equal(found[0].mediaMetadata.durationSeconds,58);
  assert.equal(found[0].mediaMetadata.playable,true);
  assert.equal(found[0].mediaFileUrl,"https://upload.wikimedia.org/example/waterfall.mp4");
  assert.equal(found[0].rights.license,"CC BY 4.0");
 }finally{globalThis.fetch=originalFetch;}
});

test("media discovery rejects videos without duration when duration was requested",async()=>{
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async(url)=>String(url).includes("commons.wikimedia.org")
  ?new Response(JSON.stringify({query:{pages:{"2":{pageid:2,title:"File:Unknown length.mp4",imageinfo:[{url:"https://upload.wikimedia.org/example/unknown.mp4",mime:"video/mp4",size:1000,extmetadata:{ImageDescription:{value:"Unknown duration."}}}]}}}}),{status:200})
  :new Response(JSON.stringify({response:{docs:[]}}),{status:200});
 try{
  const service=createResearchDiscoveryService(createCommonsArchiveMediaProvider(fallback));
  const found=await service.discoverMedia({task:"Find a 1 minute video",domain:"existing_video",studioId:"film",purpose:"Footage",media:{kind:"video",durationSeconds:60}});
  assert.equal(found.length,0);
 }finally{globalThis.fetch=originalFetch;}
});

rmSync(temp,{recursive:true,force:true});
