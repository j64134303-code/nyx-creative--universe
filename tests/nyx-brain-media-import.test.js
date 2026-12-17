import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-media-import-"));
const bundle=join(temp,"deliverables.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/deliverables.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {fetchVerifiedMediaBytes,importDiscoveredMedia}=await import(pathToFileURL(bundle).href);

function mp4(){
 const b=new Uint8Array(20);
 b.set([0,0,0,20],0);b.set([...Buffer.from("ftyp")],4);b.set([...Buffer.from("isom")],8);
 b.set([...Buffer.from("0000")],12);return b;
}
function makeClient(){
 let uploaded=null;const tables=[];
 const storage={
  upload:async(_path,body)=>{uploaded=body;return {data:{path:_path},error:null};},
  download:async()=>({data:new Blob([uploaded]),error:null}),
  createSignedUrl:async(path,_ttl,options)=>({data:{signedUrl:"https://signed.example/"+encodeURIComponent(path)+(options?.download?"?download=1":"")},error:null}),
  remove:async()=>({error:null})
 };
 return {
  tables,
  storage:{from:()=>storage},
  from:(table)=>{
   const q={
    insert:(row)=>{tables.push({table,row});return q;},
    select:()=>q,eq:()=>q,
    maybeSingle:async()=>({data:{id:"db-operation-1"},error:null}),
    single:async()=>({data:{id:"db-asset-1"},error:null}),
    then:(resolve,reject)=>Promise.resolve({error:null}).then(resolve,reject),
    delete:()=>q
   };
   return q;
  }
 };
}
const source={
 id:"commons-media-44",title:"Waterfall scenery.mp4",url:"https://commons.wikimedia.org/wiki/File:Waterfall",
 domain:"commons.wikimedia.org",publisher:"Wikimedia Commons",sourceType:"platform",mediaType:"video",
 candidateRelevance:0.9,inspected:true,inspectedText:"Waterfall video metadata inspected.",
 contentSummary:"Waterfall in a forest.",claims:[],
 mediaMetadata:{durationSeconds:58,width:1920,height:1080,mimeType:"video/mp4",playable:true},
 mediaFileUrl:"https://upload.wikimedia.org/example/waterfall.mp4",
 rights:{status:"verified",license:"CC BY 4.0",licenseUrl:"https://creativecommons.org/licenses/by/4.0/",attribution:"Creator",notes:"Open licence metadata identified."},
 inspectionChecks:[{name:"catalogue_file_metadata",passed:true,detail:"Inspected."}]
};

test("media downloader accepts a real MP4 only from approved catalogue file hosts",async()=>{
 const result=await fetchVerifiedMediaBytes(source.mediaFileUrl,"video",async(url,options)=>{
  assert.equal(options.redirect,"manual");
  return new Response(mp4(),{status:200,headers:{"content-type":"video/mp4","content-length":"20"}});
 });
 assert.equal(result.mimeType,"video/mp4");
 assert.equal(result.extension,"mp4");
 assert.equal(result.bytes.byteLength,20);
});

test("media downloader rejects unapproved hosts and redirects",async()=>{
 await assert.rejects(()=>fetchVerifiedMediaBytes("https://evil.example/video.mp4","video"),/verified Wikimedia Commons or Internet Archive/);
 let calls=0;
 await assert.rejects(()=>fetchVerifiedMediaBytes(source.mediaFileUrl,"video",async()=>{
  calls++;return new Response(null,{status:302,headers:{location:"https://evil.example/steal.mp4"}});
 }),/redirect left NYX's approved media hosts/);
 assert.equal(calls,1);
});

test("media downloader rejects MIME/signature mismatch and oversized files",async()=>{
 await assert.rejects(()=>fetchVerifiedMediaBytes(source.mediaFileUrl,"video",async()=>new Response(new Uint8Array([1,2,3,4]),{status:200,headers:{"content-type":"video/mp4"}})),/signature/);
 await assert.rejects(()=>fetchVerifiedMediaBytes(source.mediaFileUrl,"video",async()=>new Response(null,{status:200,headers:{"content-length":String(60*1024*1024)}})),/50 MB/);
});

test("import saves actual bytes privately and records playback as pending until browser decode",async()=>{
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async()=>new Response(mp4(),{status:200,headers:{"content-type":"video/mp4","content-length":"20"}});
 try{
  const client=makeClient();
  const result=await importDiscoveredMedia(client,{
   userId:"user-1",projectId:"project-1",runId:"run-1",operationId:"film-1",studioId:"film",kind:"video",source
  });
  assert.equal(result.asset.verification.passed,true);
  assert.equal(result.asset.mimeType,"video/mp4");
  assert.equal(result.import.storageBucket,"nyx-project-assets");
  assert.ok(result.previewUrl);
  assert.ok(result.downloadUrl);
  const row=client.tables.find(item=>item.table==="nyx_project_assets").row;
  assert.equal(row.metadata.playbackVerificationStatus,"pending_browser_decode");
  assert.equal(row.metadata.playbackVerified,false);
  assert.equal(row.metadata.reuseStatus,"catalogue-licence-identified");
  const manifest=client.tables.find(item=>item.table==="nyx_brain_deliverables").row;
  assert.equal(manifest.operation_id,"db-operation-1");
  assert.equal(manifest.verification.complete,false);
  assert.equal(manifest.verification.pendingChecks[0].name,"browser_playback");
 }finally{globalThis.fetch=originalFetch;}
});

rmSync(temp,{recursive:true,force:true});
