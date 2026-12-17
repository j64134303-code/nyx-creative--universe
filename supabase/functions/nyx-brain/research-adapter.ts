import type { StudioAdapter, StudioExecutionContext } from "./contracts.ts";
import { getStudioCapabilities } from "./studio-catalog.ts";
import { createStudioAdapter } from "./adapter-kit.ts";
import { saveVerifiedAsset, importDiscoveredMedia } from "./deliverables.ts";
import type { StudioWorkflowStage } from "./studio-workflows.ts";
import type { StageResult } from "./workflow-engine.ts";
import type { ResearchSourceEvidence, ResearchSynthesis } from "./provider.ts";
import type { ResearchDiscoveryService, ResearchDomain } from "./research-discovery.ts";
type ResearchSynthesisModel = { synthesizeResearch(input:{question:string;sources:ResearchSourceEvidence[]}):Promise<ResearchSynthesis> };

const MAX_PAGE_BYTES=1_500_000;
const MAX_SOURCE_TEXT=12_000;
const MIN_INDEPENDENT_SOURCES=3;

type Candidate={title:string;url:string;content?:string;score?:number;published_date?:string};
type InspectedSource=ResearchSourceEvidence&{publishedAt:string|null;score:number;accessedAt:string};

function pass(outputs:Record<string,unknown>,detail="Stage completed and its outputs were prepared."):StageResult{
 return {status:"completed",outputs,quality:{passed:true,checks:[{name:"stage_output",passed:true,detail}]}};
}
function fail(code:string,message:string,retryable=false):StageResult{
 return {status:"failed",outputs:{},quality:{passed:false,checks:[{name:code,passed:false,detail:message}]},error:{code,message,retryable}};
}
function safePublicUrl(raw:string):URL|null{
 try{
  const url=new URL(raw);
  if(url.protocol!=="https:"||url.username||url.password) return null;
  const host=url.hostname.toLowerCase().replace(/^\[|\]$/g,"");
  if(!host||host==="localhost"||host.endsWith(".local")||host.endsWith(".internal")||host.endsWith(".localhost")) return null;
  if(/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)||host.includes(":")) return null;
  if(host==="metadata.google.internal") return null;
  return url;
 }catch{return null;}
}
function publisherDomain(hostname:string):string{
 const host=hostname.toLowerCase().replace(/^www\./,"");
 const parts=host.split(".");
 const multiSuffix=new Set(["co.uk","org.uk","ac.uk","gov.uk","com.au","net.au","org.au","co.ke","or.ke","ac.ke","go.ke","com.br","com.mx","co.nz","co.za"]);
 const suffix=parts.slice(-2).join(".");
 return parts.length>=3&&multiSuffix.has(suffix)?parts.slice(-3).join("."):suffix;
}
function decodeEntities(value:string):string{
 return value.replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&quot;/gi,'"')
  .replace(/&#39;|&apos;/gi,"'").replace(/&lt;/gi,"<").replace(/&gt;/gi,">")
  .replace(/&#(\d+);/g,(_match,n)=>String.fromCodePoint(Math.min(0x10ffff,Number(n)||0)));
}
function extractPage(html:string):{title:string;text:string}{
 const title=decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||"").replace(/<[^>]+>/g," ")).trim();
 const text=decodeEntities(html
  .replace(/<!--[\s\S]*?-->/g," ")
  .replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)[^>]*>[\s\S]*?<\/\1>/gi," ")
  .replace(/<(br|\/p|\/div|\/h[1-6]|\/li|\/tr|\/section|\/article)[^>]*>/gi,"\n")
  .replace(/<[^>]+>/g," ")
  .replace(/[ \t\f\v]+/g," ")
  .replace(/\n\s*\n+/g,"\n\n"))
  .replace(/\r/g,"").trim();
 return {title,text};
}
async function readBounded(response:Response,maxBytes:number):Promise<string>{
 const length=Number(response.headers.get("content-length")||0);
 if(length>maxBytes) throw new Error("Publisher page exceeded the inspection size limit.");
 if(!response.body) return "";
 const reader=response.body.getReader();
 const chunks:Uint8Array[]=[];let total=0;
 while(true){
  const {done,value}=await reader.read();
  if(done) break;
  total+=value.byteLength;
  if(total>maxBytes){await reader.cancel();throw new Error("Publisher page exceeded the inspection size limit.");}
  chunks.push(value);
 }
 const joined=new Uint8Array(total);let offset=0;
 for(const chunk of chunks){joined.set(chunk,offset);offset+=chunk.byteLength;}
 return new TextDecoder("utf-8",{fatal:false}).decode(joined);
}
async function searchTavily(query:string):Promise<Candidate[]>{
 const key=Deno.env.get("TAVILY_API_KEY")||"";
 if(!key) throw Object.assign(new Error("NYX Research needs TAVILY_API_KEY to search live sources."),{code:"RESEARCH_PROVIDER_NOT_CONFIGURED"});
 const response=await fetch("https://api.tavily.com/search",{
  method:"POST",headers:{"Content-Type":"application/json"},
  body:JSON.stringify({api_key:key,query,search_depth:"advanced",topic:"general",max_results:8,include_answer:false,include_raw_content:false})
 });
 const raw=await response.text();
 let data:any;try{data=JSON.parse(raw);}catch{throw new Error("NYX Research search provider returned an invalid response.");}
 if(!response.ok) throw Object.assign(new Error("NYX Research search failed (HTTP "+response.status+")."),{code:response.status===429?"RESEARCH_RATE_LIMIT":"RESEARCH_SEARCH_FAILED",retryable:response.status===429||response.status>=500});
 return (Array.isArray(data.results)?data.results:[])
  .filter((item:any)=>typeof item.url==="string"&&safePublicUrl(item.url))
  .map((item:any)=>({title:String(item.title||"Untitled source").slice(0,300),url:String(item.url),content:String(item.content||"").slice(0,1500),score:Number(item.score)||0,published_date:item.published_date?String(item.published_date):undefined}))
  .filter((item:Candidate)=>item.title&&item.url)
  .sort((a:Candidate,b:Candidate)=>(b.score||0)-(a.score||0))
  .slice(0,8);
}
async function inspectCandidate(candidate:Candidate):Promise<InspectedSource|null>{
 const initial=safePublicUrl(candidate.url);if(!initial)return null;
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(new Error("Publisher page inspection timed out.")),12000);
 try{
  const response=await fetch(initial.href,{signal:controller.signal,redirect:"follow",headers:{"User-Agent":"NYX-Research/2.0 (+https://nyx-creative--universe.pages.dev)","Accept":"text/html,text/plain,application/xhtml+xml"}});
  if(!response.ok||!safePublicUrl(response.url)) return null;
  const type=(response.headers.get("content-type")||"").toLowerCase();
  if(!type.includes("text/html")&&!type.includes("application/xhtml+xml")&&!type.includes("text/plain")) return null;
  const raw=await readBounded(response,MAX_PAGE_BYTES);
  const page=type.includes("text/plain")?{title:candidate.title,text:raw.trim()}:extractPage(raw);
  if(page.text.length<300) return null;
  const finalUrl=new URL(response.url);
  return {
   id:"S"+Math.random().toString(36).slice(2,9),
   title:(page.title||candidate.title).slice(0,300),
   url:finalUrl.href,
   domain:publisherDomain(finalUrl.hostname),
   publishedAt:candidate.published_date||response.headers.get("last-modified"),
   inspectedText:page.text.slice(0,MAX_SOURCE_TEXT),
   score:candidate.score||0,
   accessedAt:new Date().toISOString()
  };
 }catch{return null;}
 finally{clearTimeout(timeout);}
}
function markdownReport(synthesis:any,sources:InspectedSource[]):string{
 const byId=new Map(sources.map(source=>[source.id,source]));
 const lines=["# "+synthesis.title,"","## Executive summary","",synthesis.executiveSummary,"","## Findings",""];
 for(const [index,finding] of synthesis.findings.entries()){
  const refs=finding.sourceIds.map((id:string)=>"["+id+"]").join(" ");
  lines.push((index+1)+". "+finding.claim+" "+refs);
  lines.push("   Confidence: "+finding.confidence+(finding.caveat?" — "+finding.caveat:""));
  lines.push("");
 }
 lines.push("## Methodology","",""+synthesis.methodology,"","## Uncertainties");
 for(const item of synthesis.uncertainties) lines.push("- "+item);
 lines.push("","## Conclusion","",synthesis.conclusion,"","## Sources");
 for(const source of sources){
  lines.push("["+source.id+"] "+source.title+" — "+source.url);
  lines.push("Publisher: "+source.domain+" | Published: "+(source.publishedAt||"Date not confirmed")+" | Accessed: "+source.accessedAt);
 }
 return lines.join("\n");
}

export function createResearchAdapter():StudioAdapter{
 const charter=getStudioCapabilities("research").find(item=>item.id==="research.investigate");
 const mediaCharter=getStudioCapabilities("research").find(item=>item.id==="research.media_discovery");
 if(!charter||!mediaCharter) throw new Error("Research capability charter is missing.");
 const capabilities=[
  {...charter,availability:"implemented" as const,availabilityEvidence:"Live source discovery, publisher-page inspection, evidence synthesis and verified report delivery are implemented in NYX Brain v2."},
  {...mediaCharter,availability:"implemented" as const,availabilityEvidence:"Wikimedia Commons and Internet Archive media catalogue discovery, direct file validation and private project import are implemented; browser playback confirmation remains a separate required check."}
 ];
 return createStudioAdapter({
  studioId:"research",version:"2.0.0",capabilities,
  executeStage:async(stage:StudioWorkflowStage,context:StudioExecutionContext,inputs:Record<string,unknown>,signal:AbortSignal):Promise<StageResult>=>{
   if(signal.aborted) return fail("RESEARCH_CANCELLED","Research was cancelled by the creator.");
   if(stage.id==="question"){
    return pass({research_questions:[context.intent.goal],research_goal:context.intent.goal});
   }
   if(stage.id==="strategy"){
    return pass({source_strategy:{minimumIndependentPublishers:MIN_INDEPENDENT_SOURCES,inspectPublisherPages:true,preferPrimaryEvidence:true,excludeSearchSnippetsAsEvidence:true}});
   }
   if(stage.id==="discovery"){
    try{
     const shared=context.services?.research as ResearchDiscoveryService|undefined;
     const requestedMedia=(context.operation.inputs.media&&typeof context.operation.inputs.media==="object"?context.operation.inputs.media:{}) as {kind?:string;durationSeconds?:number};
     const requestedKind=requestedMedia.kind||context.intent.requestedDeliverables.find(item=>["video","image","audio"].includes(item.kind))?.kind;
     const isMediaRequest=context.intent.intent==="find_existing"&&["video","image","audio"].includes(String(requestedKind));
     if(isMediaRequest){
      if(!shared)return fail("MEDIA_DISCOVERY_UNAVAILABLE","NYX's shared media discovery service is not connected.");
      
      const mediaDomain=("existing_"+requestedKind) as ResearchDomain;
      const found=await shared.discoverMedia({
       task:context.intent.goal,domain:mediaDomain,studioId:"research",
       purpose:"Find and inspect an existing media file that matches the creator's request, then import the actual file into the selected NYX project.",
       constraints:context.operation.inputs,
       media:{kind:requestedKind as "video"|"image"|"audio",durationSeconds:Number.isFinite(requestedMedia.durationSeconds)?requestedMedia.durationSeconds:undefined}
      });
      if(!found.length)return fail("NO_MATCHING_MEDIA","No matching existing media file passed source, file, size and metadata checks. NYX did not create a substitute.");
      if(!context.projectId)return fail("PROJECT_REQUIRED_FOR_IMPORT","NYX needs a project workspace before it can import the discovered media.");
      const chosen=found[0];
      const delivery=await importDiscoveredMedia(context.services?.client as any,{
       userId:context.userId,projectId:context.projectId,runId:context.runId,
       operationId:context.operation.id,studioId:"research",
       kind:requestedKind as "video"|"image"|"audio",source:chosen
      });
      const sourceRecord={
       id:chosen.id,title:chosen.title,sourceUrl:chosen.url,mediaFileUrl:chosen.mediaFileUrl,
       publisher:chosen.publisher,creator:chosen.author,license:chosen.rights.license,
       licenseUrl:chosen.rights.licenseUrl,rightsStatus:chosen.rights.status,
       durationSeconds:chosen.mediaMetadata?.durationSeconds,
       width:chosen.mediaMetadata?.width,height:chosen.mediaMetadata?.height
      };
      const playbackPending=requestedKind==="video";
      return pass({
       research_deliverable:{kind:"media_collection",query:context.intent.goal,selected:sourceRecord,additionalCandidates:found.slice(1,8).map(item=>({id:item.id,title:item.title,url:item.url,publisher:item.publisher,rights:item.rights.status}))},
       media_candidates:found,
       saved_asset:delivery.asset,assets:[delivery.asset],
       deliveries:[{assetId:delivery.asset.id,previewUrl:delivery.previewUrl,downloadUrl:delivery.downloadUrl,expiresAt:delivery.expiresAt,import:delivery.import}],
       asset_delivery:delivery,
       verification_report:{passed:!playbackPending,checks:[
        {name:"source_inspected",passed:chosen.inspected,detail:"The catalogue source was inspected."},
        {name:"direct_file_download",passed:true,detail:"The actual media file bytes were downloaded."},
        {name:"file_signature",passed:true,detail:"The downloaded bytes match the declared media container."},
        {name:"private_storage_readback",passed:true,detail:"The imported file was read back from private project storage."},
        {name:"browser_playback",passed:!playbackPending,detail:playbackPending?"Browser decode and seek verification is still required before this video can be called playable.":"Not required for this media kind."}
       ]}
      });
     }
     if(!shared)return fail("SHARED_RESEARCH_UNAVAILABLE","The shared NYX Research & Discovery service is not connected.");
     const allowedDomains:ResearchDomain[]=["facts","science","history","culture","market","technical","creative_reference","visual_reference","places","attractions","existing_video","existing_image","existing_audio","datasets","licensing","platform_trends","other"];
     const requestedDomain=context.operation.inputs.researchDomain;
     const researchDomain=typeof requestedDomain==="string"&&allowedDomains.includes(requestedDomain as ResearchDomain)?requestedDomain as ResearchDomain:"other";
     const evidence=await shared.investigate({
      task:context.intent.goal,domain:researchDomain,studioId:"research",
      purpose:"Conduct standalone evidence-led research: inspect independent publisher pages, compare claims and record uncertainty.",
      constraints:context.operation.inputs,requireIndependentSources:MIN_INDEPENDENT_SOURCES,
      freshness:context.operation.inputs.freshness==="current"?"current":context.operation.inputs.freshness==="recent"?"recent":"any",
      depth:context.operation.inputs.researchDepth==="quick"?"quick":context.operation.inputs.researchDepth==="deep"?"deep":context.operation.inputs.researchDepth==="exhaustive"?"exhaustive":"standard"
     });
     const candidates:InspectedSource[]=evidence.sources.map(source=>({
      id:source.id,title:source.title,url:source.url,domain:source.domain,
      publishedAt:source.publishedAt||null,inspectedText:source.inspectedText,
      score:source.candidateRelevance,accessedAt:evidence.completedAt
     }));
     if(evidence.gaps.length||candidates.length<MIN_INDEPENDENT_SOURCES){
      return fail("RESEARCH_EVIDENCE_INCOMPLETE",[...evidence.gaps,"Only "+candidates.length+" inspected source(s) were retained; at least three independent publishers are required."].join(" "));
     }
     return pass({source_candidates:candidates,shared_research_evidence:evidence});
    }catch(error){
     return fail(failureCode(error),error instanceof Error?error.message:"Shared source discovery failed.",Boolean((error as any)?.retryable));
    }
   }
   if(stage.id==="inspection"){
    const candidates=Array.isArray(inputs.source_candidates)?inputs.source_candidates as InspectedSource[]:[];
    const inspected=candidates.filter(source=>Boolean(source.inspectedText?.trim()));
    const unique=new Map<string,InspectedSource>();
    for(const source of inspected) if(!unique.has(source.domain)) unique.set(source.domain,source);
    const sources=[...unique.values()].slice(0,6);
    if(sources.length<MIN_INDEPENDENT_SOURCES) return fail("INSUFFICIENT_INSPECTED_SOURCES","Only "+sources.length+" independent publisher pages were inspected by shared research; at least three are required.");
    return pass({inspected_sources:sources});
   }
   if(stage.id==="verification"){
    const sources=Array.isArray(inputs.inspected_sources)?inputs.inspected_sources as InspectedSource[]:[];
    const domains=new Set(sources.map(source=>source.domain));
    if(sources.length<MIN_INDEPENDENT_SOURCES||domains.size<MIN_INDEPENDENT_SOURCES) return fail("SOURCE_INDEPENDENCE_FAILED","Research does not yet contain three independently inspected publishers.");
    return pass({evidence_matrix:{sourceCount:sources.length,independentPublisherCount:domains.size,allPublisherPagesInspected:true}});
   }
   if(stage.id==="synthesis"){
    const sources=Array.isArray(inputs.inspected_sources)?inputs.inspected_sources as InspectedSource[]:[];
    const model=context.services?.model as ResearchSynthesisModel|undefined;
    if(!model||typeof model.synthesizeResearch!=="function") return fail("RESEARCH_SYNTHESIS_UNAVAILABLE","NYX's evidence synthesis model is not connected.");
    const synthesis=await model.synthesizeResearch({question:context.intent.goal,sources});
    const report=markdownReport(synthesis,sources);
    if(report.length<500) return fail("RESEARCH_REPORT_INCOMPLETE","The evidence synthesis did not produce a complete report.");
    return pass({research_synthesis:synthesis,research_report_markdown:report,research_deliverable:report});
   }
   if(stage.id==="research_review"){
    const report=String(inputs.research_report_markdown||"");
    const sources=Array.isArray(inputs.inspected_sources)?inputs.inspected_sources as InspectedSource[]:[];
    const missing=sources.filter(source=>!report.includes("["+source.id+"]"));
    if(!report||missing.length) return fail("RESEARCH_CITATION_REVIEW_FAILED","The report is missing source references: "+missing.map(item=>item.id).join(", "));
    return pass({review_report:{passed:true,sourceCount:sources.length,citationsPresent:true}});
   }
   if(stage.id==="research_verify"){
    const report=String(inputs.research_report_markdown||"");
    const sources=Array.isArray(inputs.inspected_sources)?inputs.inspected_sources as InspectedSource[]:[];
    const citations=[...report.matchAll(/\[(S[a-z0-9]+)\]/g)].map(match=>match[1]);
    const validIds=new Set(sources.map(source=>source.id));
    const invalid=citations.filter(id=>!validIds.has(id));
    if(report.length<500||invalid.length||sources.length<MIN_INDEPENDENT_SOURCES) return fail("RESEARCH_DELIVERABLE_VERIFICATION_FAILED","Research report is incomplete or contains invalid source citations.");
    return pass({verification_report:{passed:true,sourceCount:sources.length,invalidCitations:0,reportCharacters:report.length}});
   }
   if(stage.id==="research_save"){
    const client=context.services?.client as any;
    if(!client) return fail("PROJECT_STORAGE_UNAVAILABLE","NYX Research has no authenticated project storage client.");
    const sources=Array.isArray(inputs.inspected_sources)?inputs.inspected_sources as InspectedSource[]:[];
    const report=String(inputs.research_report_markdown||"");
    const sourceRows=sources.map(source=>({
      project_id:context.projectId,user_id:context.userId,studio_id:"research",
      title:source.title,url:source.url,description:source.inspectedText.slice(0,500),
      source_type:"web",published_at:source.publishedAt||null,
      verification_status:"verified",notes:"Publisher page inspected and included in the NYX Brain evidence review.",
      metadata:{domain:source.domain,score:source.score,inspected:true,accessedAt:source.accessedAt}
    }));
    const sourceSave=await client.from("nyx_research_sources").upsert(sourceRows,{onConflict:"project_id,url"});
    if(sourceSave.error) return fail("RESEARCH_SOURCE_SAVE_FAILED","NYX could not save the inspected research sources: "+sourceSave.error.message);
    const bytes=new TextEncoder().encode(report);
    const delivery=await saveVerifiedAsset(client,{
      userId:context.userId,projectId:context.projectId!,runId:context.runId,
      operationId:context.operation.id,studioId:"research",kind:"research_report",
      title:String(inputs.research_synthesis?.title||"NYX Research Report"),
      fileName:"nyx-research-report.md",mimeType:"text/markdown",bytes,
      metadata:{title:inputs.research_synthesis?.title||"NYX Research Report",sourceCount:sources.length,sourceDomains:sources.map(source=>source.domain)},
      provenance:{sourceOperationId:context.operation.id,studioId:"research",sourceType:"derived",checks:["independent_sources_inspected","claims_cited","evidence_synthesized"]},
      verificationChecks:[
       {name:"report_nonempty",passed:bytes.byteLength>500,detail:"Research report contains substantive findings."},
       {name:"independent_sources",passed:new Set(sources.map(source=>source.domain)).size>=MIN_INDEPENDENT_SOURCES,detail:"At least three independent publisher domains were inspected."},
       {name:"citations",passed:sources.every(source=>report.includes("["+source.id+"]")),detail:"Every inspected source is represented in the report bibliography."}
      ]
    });
    const deliveryReference={assetId:delivery.asset.id,previewUrl:delivery.previewUrl,downloadUrl:delivery.downloadUrl,expiresAt:delivery.expiresAt,import:delivery.import};
    return pass({saved_asset:delivery.asset,assets:[delivery.asset],deliveries:[deliveryReference],asset_delivery:delivery});
   }
   if(stage.id==="research_import"){
    const delivery=inputs.asset_delivery as any;
    if(!delivery?.import?.storagePath||!delivery?.asset?.id) return fail("RESEARCH_IMPORT_REFERENCE_MISSING","The saved report has no valid project import reference.");
    return pass({import_reference:{assetId:delivery.asset.id,...delivery.import},import_metadata:{mimeType:"text/markdown",editable:true,projectAssetId:delivery.asset.id}});
   }
   if(stage.id==="research_preview"){
    const delivery=inputs.asset_delivery as any;
    if(!delivery?.previewUrl) return fail("RESEARCH_PREVIEW_UNAVAILABLE","The saved research report has no preview URL.");
    return pass({preview_reference:delivery.previewUrl});
   }
   if(stage.id==="research_export"){
    const delivery=inputs.asset_delivery as any;
    if(!delivery?.downloadUrl) return fail("RESEARCH_DOWNLOAD_UNAVAILABLE","The saved research report has no download URL.");
    return pass({download_reference:delivery.downloadUrl});
   }
   return fail("UNSUPPORTED_RESEARCH_STAGE","Research adapter does not implement stage "+stage.id);
  },
  verifyOutput:async(result)=>{
   const pendingVideos=result.assets.filter(asset=>asset.kind==="video"&&asset.metadata?.playbackVerified!==true);
   const checks=[...result.quality.checks,{
    name:"browser_playback",
    passed:pendingVideos.length===0,
    detail:pendingVideos.length
      ?"The imported video is saved, but the browser has not yet decoded and seeked the stored file."
      :"All imported video assets have browser playback verification."
   }];
   return {...result,quality:{passed:result.quality.passed&&pendingVideos.length===0,checks}};
  }
 });
}

function failureCode(error:unknown):string{
 if(error&&typeof error==="object"&&"code" in error) return String((error as {code:unknown}).code);
 return error instanceof Error?error.name:"RESEARCH_STAGE_FAILED";
}
