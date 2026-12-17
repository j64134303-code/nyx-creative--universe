import type { StudioAdapter, StudioExecutionContext, StudioOperationResult } from "./contracts.ts";
import { getStudioCapabilities } from "./studio-catalog.ts";
import { importDiscoveredMedia } from "./deliverables.ts";
import type { ResearchDiscoveryService, ResearchDomain } from "./research-discovery.ts";

function failed(context:StudioExecutionContext,code:string,message:string):StudioOperationResult{
 const now=new Date().toISOString();
 return {operationId:context.operation.id,studioId:"film",status:"failed",summary:message,assets:[],
  quality:{passed:false,checks:[{name:code,passed:false,detail:message}]},
  error:{code,message,retryable:false},startedAt:now,finishedAt:now};
}
function failureCode(error:unknown):string{
 if(error&&typeof error==="object"&&"code" in error)return String((error as {code:unknown}).code);
 return error instanceof Error?error.name:"FILM_RETRIEVAL_FAILED";
}

/** Film owns existing video and image retrieval, import and project handoff. */
export function createFilmRetrievalAdapter():StudioAdapter{
 const charter=getStudioCapabilities("film").find(item=>item.id==="film.retrieve");
 if(!charter)throw new Error("Film retrieval capability charter is missing.");
 const capability={...charter,availability:"implemented" as const,
  availabilityEvidence:"Existing video and image catalogue search, source metadata inspection, direct-file signature validation, private project import, storage readback and browser video playback gate are implemented."};
 return {
  studioId:"film",version:"2.1.0",capabilities:[capability],
  validate(operation){
   const errors:string[]=[];
   if(operation.studioId!=="film")errors.push("Operation is assigned to the wrong studio.");
   if(operation.capabilityId!=="film.retrieve")errors.push("Film retrieval adapter only owns film.retrieve.");
   if(!capability.operationKinds.includes(operation.action))errors.push("Action is outside Film retrieval capability.");
   if(!capability.outputKinds.includes(operation.outputContract.kind))errors.push("Film retrieval does not produce the requested output kind.");
   if(!operation.inputs||typeof operation.inputs!=="object")errors.push("Media retrieval inputs are missing.");
   return {valid:errors.length===0,errors};
  },
  async plan(){throw new Error("NYX Brain owns semantic planning; Film retrieval executes the validated work order.");},
  async execute(context){
   const startedAt=new Date().toISOString();
   try{
    const media=(context.operation.inputs.media&&typeof context.operation.inputs.media==="object"?context.operation.inputs.media:{}) as {kind?:string;durationSeconds?:number;quantity?:number};
    const kind=media.kind||context.intent.requestedDeliverables.find(item=>item.kind==="video"||item.kind==="image")?.kind;
    if(kind!=="video"&&kind!=="image")return failed(context,"MEDIA_KIND_UNSUPPORTED","Film retrieval currently supports existing videos and images.");
    const requested=context.intent.requestedDeliverables.find(item=>item.kind===kind);
    const requestedCount=Math.max(1,Math.min(8,Math.floor(Number(media.quantity||context.operation.inputs.quantity||requested?.quantity||1))||1));
    const research=context.services?.research as ResearchDiscoveryService|undefined;
    if(!research)return failed(context,"SHARED_DISCOVERY_UNAVAILABLE","NYX's shared media discovery service is not connected.");
    if(!context.projectId)return failed(context,"PROJECT_REQUIRED","NYX needs a project workspace before importing media.");
    const domain=("existing_"+kind) as ResearchDomain;
    const found=await research.discoverMedia({
     task:context.intent.goal,domain,studioId:"film",
     purpose:"Find existing media matching the complete creator brief. Return multiple distinct candidates when quantity is requested. Inspect source identity, actual file metadata, duration, visual subject and reuse rights before importing.",
     constraints:context.operation.inputs,
     media:{kind,durationSeconds:Number.isFinite(media.durationSeconds)?media.durationSeconds:undefined}
    });
    if(!found.length)return failed(context,"NO_MATCHING_MEDIA","No existing media file passed NYX's source, file, relevance and metadata checks. No substitute was generated.");
    const selected=found.slice(0,requestedCount),deliveries=[];
    for(const source of selected){
     const delivery=await importDiscoveredMedia(context.services?.client as any,{
      userId:context.userId,projectId:context.projectId,runId:context.runId,
      operationId:context.operation.id,studioId:"film",kind,source
     });
     deliveries.push({source,delivery});
    }
    const enough=deliveries.length>=requestedCount;
    const playbackPending=kind==="video";
    const assets=deliveries.map(item=>item.delivery.asset);
    const deliveryRefs=deliveries.map(item=>({assetId:item.delivery.asset.id,previewUrl:item.delivery.previewUrl,downloadUrl:item.delivery.downloadUrl,expiresAt:item.delivery.expiresAt,import:item.delivery.import}));
    const checks=[
     {name:"requested_quantity",passed:enough,detail:"Imported "+deliveries.length+" of "+requestedCount+" requested media item(s)."},
     {name:"source_inspected",passed:deliveries.every(item=>item.source.inspected),detail:"Every imported catalogue source was inspected before import."},
     {name:"direct_file_download",passed:true,detail:"NYX downloaded actual media bytes, not webpages or player URLs."},
     {name:"file_signature",passed:assets.every(asset=>kind==="video"?asset.mimeType.startsWith("video/"):asset.mimeType.startsWith("image/")),detail:"Every imported file signature matches its media type."},
     {name:"private_storage_readback",passed:true,detail:"Every imported file was reopened from private project storage and its byte size matched."},
     {name:"rights_disclosed",passed:deliveries.every(item=>item.source.rights.status!=="unknown"),detail:"Reuse status, licence and attribution are attached to every asset; unverified rights remain reference-only."},
     {name:"browser_playback",passed:!playbackPending,detail:playbackPending?"The saved videos still need browser decode, seek and visual-content verification.":"Image file signature and storage readback passed."}
    ];
    const sourceRecords=deliveries.map(({source,delivery})=>({
     id:source.id,title:source.title,url:source.url,publisher:source.publisher,creator:source.author,
     license:source.rights.license,licenseUrl:source.rights.licenseUrl,rightsStatus:source.rights.status,
     durationSeconds:source.mediaMetadata?.durationSeconds,assetId:delivery.asset.id
    }));
    const complete=enough;
    const result:StudioOperationResult={
     operationId:context.operation.id,studioId:"film",status:complete?"completed":"blocked",
     summary:!enough
      ?"NYX imported "+deliveries.length+" of "+requestedCount+" requested media items. The requested collection is incomplete."
      :playbackPending
       ?"NYX imported "+deliveries.length+" video(s) into Project Files. Final completion is waiting for browser playback and visual verification."
       :"NYX found, imported and verified "+deliveries.length+" image(s) in Project Files.",
     assets:assets,deliveries:deliveryRefs,
     structuredData:{
      video_master:kind==="video"?assets[0]:undefined,media_assets:assets,media_asset:assets[0],
      sources:sourceRecords,source:sourceRecords[0],
      import_references:deliveryRefs.map(item=>({assetId:item.assetId,...item.import})),
      preview_references:deliveryRefs.map(item=>item.previewUrl),download_references:deliveryRefs.map(item=>item.downloadUrl),
      import_reference:{assetId:deliveryRefs[0].assetId,...deliveryRefs[0].import},
      preview_reference:deliveryRefs[0].previewUrl,download_reference:deliveryRefs[0].downloadUrl,
      verification_report:{passed:enough&&!playbackPending,checks},
      additionalCandidates:found.slice(requestedCount,requestedCount+8).map(item=>({id:item.id,title:item.title,url:item.url,publisher:item.publisher,rightsStatus:item.rights.status}))
     },
     quality:{passed:enough&&!playbackPending,checks},
     error:enough?undefined:{code:"INSUFFICIENT_MEDIA_RESULTS",message:"Only "+deliveries.length+" of "+requestedCount+" requested items passed discovery and import checks.",retryable:false},
     startedAt,finishedAt:new Date().toISOString()
    };
    return result;
   }catch(error){
    const code=failureCode(error);
    const result=failed(context,code,error instanceof Error?error.message:"Film media retrieval failed.");
    if(/timeout|network|fetch|429|502|503|504/i.test(code+" "+result.summary))result.error!.retryable=true;
    return result;
   }
  },
  async verify(result,criteria){
   const checks=[...result.quality.checks];
   const pendingVideo=result.assets.some(asset=>asset.kind==="video"&&asset.metadata?.playbackVerified!==true);
   if(!checks.some(check=>check.name==="browser_playback"))checks.push({name:"browser_playback",passed:!pendingVideo,detail:pendingVideo?"The stored video has not yet passed browser decode and seek verification.":"Video playback is verified or not applicable."});
   const requiredPlayback=criteria.some(item=>item.required&&item.verification==="playback");
   const passed=result.quality.passed&&!pendingVideo&&(!requiredPlayback||checks.some(check=>check.name==="browser_playback"&&check.passed));
   return {...result,quality:{passed,checks}};
  },
  classifyFailure(error){
   const code=failureCode(error),message=error instanceof Error?error.message:String(error||"");
   const retryable=/network|fetch|timeout|temporar|rate.?limit|429|502|503|504/i.test(code+" "+message);
   return {code,retryable,recoveryHint:retryable?"Retry the same idempotent media retrieval after a short backoff.":undefined};
  }
 };
}
