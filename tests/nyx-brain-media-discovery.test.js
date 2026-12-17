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

test("media discovery runs multiple Brain-planned queries and deduplicates the same scenery image",async()=>{
 const originalFetch=globalThis.fetch;let searchCount=0;let planned=0;
 globalThis.fetch=async(url)=>{
  const value=String(url);
  if(value.includes("commons.wikimedia.org")){
   searchCount++;
   const pageId=searchCount===1?41:42;
   const page={pageid:pageId,title:"File:Scenic landscape "+pageId+".jpg",imageinfo:[{url:"https://upload.wikimedia.org/example/landscape-"+pageId+".jpg",mime:"image/jpeg",size:12000,width:1600,height:900,extmetadata:{ImageDescription:{value:"A scenic landscape."},LicenseShortName:{value:"CC BY 4.0"},LicenseUrl:{value:"https://creativecommons.org/licenses/by/4.0/"}}}]};
   const pages=searchCount===2?{"41":{...page,pageid:41,title:"File:Scenic landscape 41.jpg",imageinfo:[{...page.imageinfo[0],url:"https://upload.wikimedia.org/example/landscape-41.jpg"}]},"42":page}:{[String(pageId)]:page};
   return new Response(JSON.stringify({query:{pages}}),{status:200});
  }
  if(value.includes("archive.org/advancedsearch.php"))return new Response(JSON.stringify({response:{docs:[]}}),{status:200});
  throw new Error("Unexpected request: "+value);
 };
 try{
  const provider=createCommonsArchiveMediaProvider(fallback,{planQueries:async request=>{planned++;assert.equal(request.domain,"existing_image");return ["Amboseli scenic views","Amboseli national park landscape photography"];}});
  const service=createResearchDiscoveryService(provider);
  const found=await service.discoverMedia({task:"Find scenery in Amboseli",domain:"existing_image",studioId:"film",purpose:"Find scenic images",media:{kind:"image"}});
  assert.equal(planned,1);assert.equal(searchCount,2);assert.equal(found.length,2);
  assert.equal(new Set(found.map(item=>item.id)).size,2);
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

test("audio discovery finds Openverse sound and music only when its direct file host and metadata are importable",async()=>{
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async(url)=>{
  const value=String(url);
  if(value.includes("api.openverse.org/v1/audio/"))return new Response(JSON.stringify({results:[{
   id:"audio-123",title:"Forest ambience",url:"https://upload.wikimedia.org/audio/forest.mp3",
   foreign_landing_url:"https://commons.wikimedia.org/wiki/File:Forest_ambience.mp3",
   creator:"Field Recorder",source:"Wikimedia Commons",license:"by",license_url:"https://creativecommons.org/licenses/by/4.0/",
   filetype:"mp3",filesize:120000,duration:32,attribution:"Forest ambience by Field Recorder"
  },{
   id:"audio-unsafe",title:"Unverified host",url:"https://unknown.example/audio.mp3",
   foreign_landing_url:"https://unknown.example/item",filetype:"mp3",filesize:1200,duration:32
  }]}),{status:200});
  if(value.includes("commons.wikimedia.org/w/api.php"))return new Response(JSON.stringify({query:{pages:{}}}),{status:200});
  if(value.includes("archive.org/advancedsearch.php"))return new Response(JSON.stringify({response:{docs:[]}}),{status:200});
  throw new Error("Unexpected request: "+value);
 };
 try{
  const service=createResearchDiscoveryService(createCommonsArchiveMediaProvider(fallback));
  const found=await service.discoverMedia({task:"Find a short forest ambience sound effect",domain:"existing_audio",studioId:"audio",purpose:"Audio reference",media:{kind:"audio",durationSeconds:30}});
  assert.equal(found.length,1);
  assert.equal(found[0].title,"Forest ambience");
  assert.equal(found[0].mediaMetadata.mimeType,"audio/mpeg");
  assert.equal(found[0].mediaMetadata.durationSeconds,32);
  assert.equal(found[0].rights.status,"verified");
  assert.equal(found[0].mediaFileUrl,"https://upload.wikimedia.org/audio/forest.mp3");
 }finally{globalThis.fetch=originalFetch;}
});

rmSync(temp,{recursive:true,force:true});
