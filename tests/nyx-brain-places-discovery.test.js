import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-places-provider-"));
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/places-discovery-provider.ts","supabase/functions/nyx-brain/research-discovery.ts","--bundle","--format=esm","--platform=node","--outdir="+temp],{stdio:"pipe"});
const {createOpenStreetMapPlacesProvider}=await import(pathToFileURL(join(temp,"places-discovery-provider.js")).href);
const {createResearchDiscoveryService}=await import(pathToFileURL(join(temp,"research-discovery.js")).href);

test("place discovery returns geolocated attraction records and combines independent sources",async()=>{
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async(url)=>{
  assert.match(String(url),/nominatim\.openstreetmap\.org\/search/);
  return new Response(JSON.stringify([{
   place_id:101,osm_type:"node",osm_id:101,lat:"-2.6527",lon:"37.2606",
   name:"Amboseli Observation Hill",display_name:"Observation Hill, Amboseli National Park, Kenya",
   class:"tourism",type:"viewpoint",extratags:{tourism:"viewpoint",website:"https://example.org/amboseli",wikidata:"Q123"},
   address:{national_park:"Amboseli National Park",country:"Kenya"}
  }]),{status:200});
 };
 const fallback={
  discover:async()=>[{id:"official-1",title:"Park visitor information",url:"https://example.org/visitor-info",domain:"example.org",publisher:"Park authority",sourceType:"institutional",candidateRelevance:0.8}],
  inspect:async source=>({...source,inspected:true,inspectedText:"Official visitor guidance.",contentSummary:"Official visitor guidance.",claims:[],rights:{status:"verified",license:"Copyrighted page",notes:"Reference only."},inspectionChecks:[]}),
  synthesize:async(_request,sources)=>({findings:sources.map(source=>({claim:source.title,sourceIds:[source.id],confidence:"high"})),disagreements:[],gaps:[]})
 };
 try{
  const provider=createOpenStreetMapPlacesProvider(fallback,{planQueries:async()=>["Observation Hill Amboseli National Park"]});
  const service=createResearchDiscoveryService(provider);
  const result=await service.investigate({task:"Find visitor attractions in Amboseli",domain:"attractions",studioId:"research",purpose:"Find places",requireIndependentSources:2});
  const place=result.sources.find(source=>source.domain==="openstreetmap.org");
  assert.ok(place);
  assert.equal(place.placeMetadata.latitude,-2.6527);
  assert.equal(place.placeMetadata.longitude,37.2606);
  assert.equal(place.placeMetadata.category,"tourism / viewpoint");
  assert.equal(place.placeMetadata.website,"https://example.org/amboseli");
  assert.ok(result.sources.some(source=>source.domain==="example.org"));
  assert.ok(result.findings.some(finding=>finding.sourceIds.includes(place.id)));
  assert.ok(result.gaps.some(gap=>gap.includes("opening status")));
 }finally{globalThis.fetch=originalFetch;}
});

test("place provider leaves unrelated research domains to the factual provider",async()=>{
 const fallback={discover:async()=>[],inspect:async source=>({...source,inspected:false,inspectedText:"",contentSummary:"",claims:[],rights:{status:"unknown",notes:""},inspectionChecks:[]}),synthesize:async()=>({findings:[],disagreements:[],gaps:[]})};
 const provider=createOpenStreetMapPlacesProvider(fallback);
 const found=await provider.discover({task:"Research elephant families",domain:"science",studioId:"research",purpose:"Science"});
 assert.deepEqual(found,[]);
});

rmSync(temp,{recursive:true,force:true});
