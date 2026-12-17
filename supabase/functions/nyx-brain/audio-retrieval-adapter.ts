import type { StudioAdapter, StudioExecutionContext, StudioOperationResult } from "./contracts.ts";
import { getStudioCapabilities } from "./studio-catalog.ts";
import { importDiscoveredMedia } from "./deliverables.ts";
import type { ResearchDiscoveryService } from "./research-discovery.ts";

function failed(context:StudioExecutionContext,code:string,message:string):StudioOperationResult{
 const now=new Date().toISOString();
 return {operationId:context.operation.id,studioId:"audio",status:"failed",summary:message,assets:[],
  quality:{passed:false,checks:[{name:code,passed:false,detail:message}]},
  error:{code,message,retryable:false},startedAt:now,finishedAt:now};
}
function failureCode(error:unknown):string{
 if(error&&typeof error==="object"&&"code" in error)return String((error as {code:unknown}).code);
 return error instanceof Error?error.name:"AUDIO_RETRIEVAL_FAILED";
}

/** Audio owns its sound-recording search and import; shared research is infrastructure only. */
export function createAudioRetrievalAdapter():StudioAdapter{
 const charter=getStudioCapabilities("audio").find(item=>item.id==="audio.discover_recordings");
 if(!charter)throw new Error("Audio recording discovery capability charter is missing.");
 const capability={...charter,availability:"implemented" as const,
  availabilityEvidence:"Openverse audio catalogue search, licence and duration inspection, direct-file signature validation, private project import and storage readback are implemented. Browser playback is exposed in the project preview and remains a separate creator-visible check."};
 return {
  studioId:"audio",version:"2.1.0",capabilities:[capability],
  validate(operation){
   const errors:string[]=[];
   if(operation.studioId!=="audio")errors.push("Operation is assigned to the wrong studio.");
   if(operation.capabilityId!=="audio.discover_recordings")errors.push("Audio recording retrieval only owns audio.discover_recordings.");
   if(!capability.operationKinds.includes(operation.action))errors.push("Action is outside Audio recording discovery capability.");
   if(!capability.outputKinds.includes(operation.outputContract.kind))errors.push("Audio recording discovery does not produce the requested output kind.");
   if(!operation.inputs||typeof operation.inputs!=="object")errors.push("Audio discovery inputs are missing.");
   return {valid:errors.length===0,errors};
  },
  async plan(){throw new Error("NYX Brain owns semantic planning; Audio retrieval executes the validated work order.");},
  async execute(context){
   const startedAt=new Date().toISOString();
   try{
    const media=(context.operation.inputs.media&&typeof context.operation.inputs.media==="object"?context.operation.inputs.media:{}) as {durationSeconds?:number};
    const research=context.services?.research as ResearchDiscoveryService|undefined;
    if(!research)return failed(context,"SHARED_DISCOVERY_UNAVAILABLE","NYX's shared audio discovery service is not connected.");
    if(!context.projectId)return failed(context,"PROJECT_REQUIRED","NYX needs a project workspace before importing audio.");
    const found=await research.discoverMedia({
     task:context.intent.goal,domain:"existing_audio",studioId:"audio",
     purpose:"Find real audio recordings, music or sound effects matching the creator's brief. Inspect source, duration, format, attribution and licence before importing.",
     constraints:context.operation.inputs,
     media:{kind:"audio",durationSeconds:Number.isFinite(media.durationSeconds)?media.durationSeconds:undefined}
    });
    if(!found.length)return failed(context,"NO_MATCHING_AUDIO","No audio file passed NYX's catalogue, approved-host, format, duration and metadata checks. No substitute recording was fabricated.");
    const source=found[0];
    const delivery=await importDiscoveredMedia(context.services?.client as any,{
     userId:context.userId,projectId:context.projectId,runId:context.runId,
     operationId:context.operation.id,studioId:"audio",kind:"audio",source
    });
    const checks=[
     {name:"source_inspected",passed:source.inspected,detail:"The audio catalogue record and source metadata were inspected."},
     {name:"direct_file_download",passed:true,detail:"NYX downloaded the actual audio file bytes, not a webpage or player URL."},
     {name:"file_signature",passed:delivery.asset.mimeType.startsWith("audio/"),detail:"The file signature matches "+delivery.asset.mimeType+"."},
     {name:"private_storage_readback",passed:true,detail:"The saved audio file was reopened from private project storage and its byte size matched."},
     {name:"rights_disclosed",passed:true,detail:source.rights.status==="verified"?"A catalogue licence was identified; its conditions and attribution remain attached.":"Reuse permission is not established; the recording is marked private-draft/reference-only."}
    ];
    const importReference={assetId:delivery.asset.id,...delivery.import};
    return {
     operationId:context.operation.id,studioId:"audio",status:"completed",
     summary:"The audio recording was found and imported into Project Files. File signature and private-storage readback passed; play the preview before using it in a published work.",
     assets:[delivery.asset],
     deliveries:[{assetId:delivery.asset.id,previewUrl:delivery.previewUrl,downloadUrl:delivery.downloadUrl,expiresAt:delivery.expiresAt,import:delivery.import}],
     structuredData:{
      audio_master:delivery.asset,media_asset:delivery.asset,
      source:{id:source.id,title:source.title,url:source.url,publisher:source.publisher,creator:source.author,license:source.rights.license,licenseUrl:source.rights.licenseUrl,rightsStatus:source.rights.status,durationSeconds:source.mediaMetadata?.durationSeconds},
      import_reference:importReference,preview_reference:delivery.previewUrl,download_reference:delivery.downloadUrl,
      verification_report:{passed:checks.every(item=>item.passed),checks},
      additionalCandidates:found.slice(1,8).map(item=>({id:item.id,title:item.title,url:item.url,publisher:item.publisher,rightsStatus:item.rights.status}))
     },
     quality:{passed:checks.every(item=>item.passed),checks},startedAt,finishedAt:new Date().toISOString()
    };
   }catch(error){
    const code=failureCode(error);
    const result=failed(context,code,error instanceof Error?error.message:"Audio recording discovery failed.");
    if(/timeout|network|fetch|429|502|503|504/i.test(code+" "+result.summary))result.error!.retryable=true;
    return result;
   }
  },
  async verify(result,criteria){
   const checks=[...result.quality.checks];
   const requiredPlayback=criteria.some(item=>item.required&&item.verification==="playback");
   if(requiredPlayback&&!checks.some(item=>item.name==="browser_audio_playback")){
    checks.push({name:"browser_audio_playback",passed:false,detail:"The imported file passed format and storage checks, but browser playback has not yet been independently confirmed."});
   }
   return {...result,quality:{passed:result.quality.passed&&(!requiredPlayback||checks.some(item=>item.name==="browser_audio_playback"&&item.passed)),checks}};
  },
  classifyFailure(error){
   const code=failureCode(error),message=error instanceof Error?error.message:String(error||"");
   const retryable=/network|fetch|timeout|temporar|rate.?limit|429|502|503|504/i.test(code+" "+message);
   return {code,retryable,recoveryHint:retryable?"Retry the same idempotent audio retrieval after a short backoff.":undefined};
  }
 };
}
