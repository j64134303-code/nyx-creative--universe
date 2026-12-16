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

/**
 * Film's standalone retrieval adapter. It uses the shared Research service as
 * infrastructure, but owns the media search, import and delivery result.
 */
export function createFilmRetrievalAdapter():StudioAdapter{
 const charter=getStudioCapabilities("film").find(item=>item.id==="film.retrieve");
 if(!charter)throw new Error("Film retrieval capability charter is missing.");
 const capability={...charter,availability:"implemented" as const,
  availabilityEvidence:"Existing video and image catalogue search, inspected source metadata, direct-file signature validation, private project import, storage readback and browser playback gate are implemented."};
 return {
  studioId:"film",version:"2.0.0",capabilities:[capability],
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
    const media=(context.operation.inputs.media&&typeof context.operation.inputs.media==="object"?context.operation.inputs.media:{}) as {kind?:string;durationSeconds?:number};
    const kind=media.kind||context.intent.requestedDeliverables.find(item=>item.kind==="video"||item.kind==="image")?.kind;
    if(kind!=="video"&&kind!=="image")return failed(context,"MEDIA_KIND_UNSUPPORTED","Film retrieval currently supports existing videos and images.");
    const research=context.services?.research as ResearchDiscoveryService|undefined;
    if(!research)return failed(context,"SHARED_DISCOVERY_UNAVAILABLE","NYX's shared media discovery service is not connected.");
    if(!context.projectId)return failed(context,"PROJECT_REQUIRED","NYX needs a project workspace before importing media.");
    const domain=("existing_"+kind) as ResearchDomain;
    const found=await research.discoverMedia({
     task:context.intent.goal,domain,studioId:"film",
     purpose:"Find existing media that matches the creator's request. Inspect source identity, direct file metadata, duration and rights before importing.",
     constraints:context.operation.inputs,
     media:{kind,durationSeconds:Number.isFinite(media.durationSeconds)?media.durationSeconds:undefined}
    });
    if(!found.length)return failed(context,"NO_MATCHING_MEDIA","No existing media file passed NYX's source, relevance, file and metadata checks. No substitute was generated.");
    const source=found[0];
    const delivery=await importDiscoveredMedia(context.services?.client as any,{
     userId:context.userId,projectId:context.projectId,runId:context.runId,
     operationId:context.operation.id,studioId:"film",kind,source
    });
    const playbackPending=kind==="video";
    const verificationChecks=[
     {name:"source_inspected",passed:source.inspected,detail:"The media catalogue entry was inspected before import."},
     {name:"direct_file_download",passed:true,detail:"NYX downloaded the actual media bytes, not a page or player URL."},
     {name:"file_signature",passed:true,detail:"The file signature matches "+delivery.asset.mimeType+"."},
     {name:"private_storage_readback",passed:true,detail:"The saved file was reopened from private project storage and its byte size matched."},
     {name:"rights_disclosed",passed:true,detail:source.rights.status==="verified"?"A catalogue licence was identified; its conditions and attribution remain attached.":"Reuse permission is not established; the imported file is marked private-draft/reference-only."},
     {name:"browser_playback",passed:!playbackPending,detail:playbackPending?"The saved video still needs browser decode and seek verification.":"Image file signature and storage readback passed."}
    ];
    const importReference={assetId:delivery.asset.id,...delivery.import};
    const result:StudioOperationResult={
     operationId:context.operation.id,studioId:"film",status:"completed",
     summary:playbackPending
      ?"The video was found and imported into Project Files. Final completion is waiting for browser playback verification."
      :"The image was found, imported and verified in Project Files.",
     assets:[delivery.asset],
     deliveries:[{assetId:delivery.asset.id,previewUrl:delivery.previewUrl,downloadUrl:delivery.downloadUrl,expiresAt:delivery.expiresAt,import:delivery.import}],
     structuredData:{
      video_master:kind==="video"?delivery.asset:undefined,
      media_asset:delivery.asset,
      source:{id:source.id,title:source.title,url:source.url,publisher:source.publisher,creator:source.author,license:source.rights.license,licenseUrl:source.rights.licenseUrl,rightsStatus:source.rights.status},
      import_reference:importReference,preview_reference:delivery.previewUrl,
      download_reference:delivery.downloadUrl,
      verification_report:{passed:!playbackPending,checks:verificationChecks},
      additionalCandidates:found.slice(1,8).map(item=>({id:item.id,title:item.title,url:item.url,publisher:item.publisher,rightsStatus:item.rights.status}))
     },
     quality:{passed:!playbackPending,checks:verificationChecks},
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
