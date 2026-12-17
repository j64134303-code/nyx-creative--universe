import type {StudioAdapter,StudioExecutionContext,StudioOperationResult,StudioCapability,StudioId} from "./contracts.ts";
import {getStudioCapabilities} from "./studio-catalog.ts";
import {mixWavTracks,type AudioTrackOptions} from "./audio-dsp.ts";
import {saveVerifiedAsset} from "./deliverables.ts";

type TrackSpec={assetId?:string;id?:string;startMs?:number;trimStartMs?:number;trimEndMs?:number;gainDb?:number;pan?:number;fadeInMs?:number;fadeOutMs?:number;eqLowDb?:number;eqMidDb?:number;eqMidHz?:number;eqMidQ?:number;eqHighDb?:number;noiseGateThresholdDb?:number;compressorThresholdDb?:number;compressorRatio?:number;compressorAttackMs?:number;compressorReleaseMs?:number;label?:string};
type SourceAsset={id:string;storage_bucket:string;storage_path:string;file_name:string;mime_type:string;size_bytes:number;metadata?:Record<string,unknown>};

function failed(ctx:StudioExecutionContext,studioId:StudioId,code:string,message:string):StudioOperationResult{
 const now=new Date().toISOString();
 return {operationId:ctx.operation.id,studioId,status:"failed",summary:message,assets:[],
  quality:{passed:false,checks:[{name:code,passed:false,detail:message}]},
  error:{code,message,retryable:false},startedAt:now,finishedAt:now};
}
function collectTrackSpecs(context:StudioExecutionContext):TrackSpec[]{
 const found=new Map<string,TrackSpec>();
 const add=(value:any)=>{
  if(!value||typeof value!=="object")return;
  const id=typeof value.assetId==="string"?value.assetId:typeof value.id==="string"&&(value.storagePath||value.storage_path||value.kind||value.mimeType||value.mime_type)?value.id:"";
  if(id&&!found.has(id))found.set(id,{...value,assetId:id});
 };
 const explicit=context.operation.inputs.tracks;
 if(Array.isArray(explicit))for(const item of explicit)add(item);
 const assetIds=context.operation.inputs.assetIds;
 if(Array.isArray(assetIds))for(const id of assetIds)if(typeof id==="string")add({assetId:id});
 const walk=(value:any,depth=0)=>{
  if(depth>7||!value||typeof value!=="object")return;
  if(Array.isArray(value)){for(const item of value)walk(item,depth+1);return;}
  if(Array.isArray(value.assets))for(const item of value.assets)add(item);
  if(value.asset&&typeof value.asset==="object")add(value.asset);
  if(value.saved_asset&&typeof value.saved_asset==="object")add(value.saved_asset);
  for(const [key,item] of Object.entries(value))if(key!=="metadata"&&key!=="provenance")walk(item,depth+1);
 };
 walk(context.inputs);
 return [...found.values()].slice(0,16);
}
async function executeMix(context:StudioExecutionContext,studioId:StudioId,capabilityId:string,studioName:string):Promise<StudioOperationResult>{
 const startedAt=new Date().toISOString();
 try{
  if(!context.projectId)return failed(context,studioId,"PROJECT_REQUIRED","A project is required before NYX can save the mixed audio.");
  const client=context.services?.client as any;
  if(!client?.from||!client?.storage)return failed(context,studioId,"PROJECT_STORAGE_UNAVAILABLE","NYX project storage is not connected to the audio production engine.");
  const specs=collectTrackSpecs(context);
  if(!specs.length)return failed(context,studioId,"AUDIO_TRACKS_REQUIRED","Provide imported or generated audio tracks for this mix. NYX will not invent source recordings.");
  const ids=specs.map(item=>item.assetId!).filter(Boolean);
  const rows=await client.from("nyx_project_assets")
   .select("id,project_id,user_id,storage_bucket,storage_path,file_name,mime_type,size_bytes,metadata")
   .in("id",ids).eq("user_id",context.userId).eq("project_id",context.projectId);
  if(rows.error)return failed(context,studioId,"AUDIO_ASSET_LOOKUP_FAILED","NYX could not load the selected audio tracks from this project.");
  const byId=new Map<string,SourceAsset>((rows.data||[]).map((row:SourceAsset)=>[row.id,row]));
  if(ids.some(id=>!byId.has(id)))return failed(context,studioId,"AUDIO_ASSET_SCOPE_FAILED","At least one selected track is missing or does not belong to this creator and project.");
  const tracks=[];
  for(const spec of specs){
   const asset=byId.get(spec.assetId!)!;
   if(!asset.mime_type.startsWith("audio/"))return failed(context,studioId,"AUDIO_ASSET_TYPE_INVALID","The selected asset "+asset.file_name+" is not an audio file.");
   if(!["audio/wav","audio/wave","audio/x-wav","audio/vnd.wave"].includes(asset.mime_type.toLowerCase()))return failed(context,studioId,"AUDIO_SOURCE_CONVERSION_REQUIRED","The offline production engine currently accepts PCM/float WAV tracks. Convert "+asset.file_name+" to WAV before mixing; the original source remains unchanged.");
   if(asset.size_bytes>50*1024*1024)return failed(context,studioId,"AUDIO_ASSET_TOO_LARGE","The selected track exceeds the 50 MB project asset limit.");
   const response=await client.storage.from(asset.storage_bucket).download(asset.storage_path);
   if(response.error||!response.data)return failed(context,studioId,"AUDIO_ASSET_DOWNLOAD_FAILED","NYX could not reopen the source audio file "+asset.file_name+".");
   const bytes=new Uint8Array(await response.data.arrayBuffer());
   if(bytes.byteLength!==asset.size_bytes)return failed(context,studioId,"AUDIO_ASSET_SIZE_MISMATCH","The downloaded audio track size did not match its saved project record.");
   const options:AudioTrackOptions={startMs:spec.startMs,trimStartMs:spec.trimStartMs,trimEndMs:spec.trimEndMs,gainDb:spec.gainDb,pan:spec.pan,
    fadeInMs:spec.fadeInMs,fadeOutMs:spec.fadeOutMs,eqLowDb:spec.eqLowDb,eqMidDb:spec.eqMidDb,eqMidHz:spec.eqMidHz,eqMidQ:spec.eqMidQ,
    eqHighDb:spec.eqHighDb,noiseGateThresholdDb:spec.noiseGateThresholdDb,compressorThresholdDb:spec.compressorThresholdDb,
    compressorRatio:spec.compressorRatio,compressorAttackMs:spec.compressorAttackMs,compressorReleaseMs:spec.compressorReleaseMs};
   tracks.push({bytes,options,label:spec.label||asset.file_name});
  }
  const inputs=context.operation.inputs;
  const mix=mixWavTracks({tracks,sampleRate:Number(inputs.sampleRate||44100),maxDurationSeconds:Number(inputs.maxDurationSeconds||300),targetPeakDb:Number(inputs.targetPeakDb??-1),
   masterEqLowDb:Number(inputs.masterEqLowDb||0),masterEqMidDb:Number(inputs.masterEqMidDb||0),masterEqMidHz:Number(inputs.masterEqMidHz||1000),
   masterEqMidQ:Number(inputs.masterEqMidQ||1),masterEqHighDb:Number(inputs.masterEqHighDb||0),
   masterCompressorThresholdDb:inputs.masterCompressorThresholdDb==null?undefined:Number(inputs.masterCompressorThresholdDb),
   masterCompressorRatio:Number(inputs.masterCompressorRatio||2),masterCompressorAttackMs:Number(inputs.masterCompressorAttackMs||15),
   masterCompressorReleaseMs:Number(inputs.masterCompressorReleaseMs||140),reverbMix:Number(inputs.reverbMix||0),reverbRoomSize:Number(inputs.reverbRoomSize??.45),
   delayMs:Number(inputs.delayMs||0),delayFeedback:Number(inputs.delayFeedback??.25),delayMix:Number(inputs.delayMix||0),stereoWidth:Number(inputs.stereoWidth??1)});
  const failedChecks=mix.checks.filter(check=>!check.passed);
  if(failedChecks.length)return failed(context,studioId,"AUDIO_MIX_QUALITY_FAILED",failedChecks.map(check=>check.detail).join(" "));
  const title=String(context.operation.inputs.title||context.intent.goal||studioName+" mix").slice(0,160);
  const safe=title.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,70)||"nyx-audio-mix";
  const saved=await saveVerifiedAsset(client,{
   userId:context.userId,projectId:context.projectId,runId:context.runId,operationId:context.operation.id,
   studioId,kind:studioId==="music"?"music":"audio",title,fileName:safe+"-mix.wav",mimeType:"audio/wav",bytes:mix.bytes,
   metadata:{generator:"nyx-offline-audio-dsp",capabilityId,sourceAssetIds:ids,trackCount:mix.trackCount,sampleRate:mix.sampleRate,
    channels:2,durationSeconds:mix.durationSeconds,normalizationGainDb:mix.normalizationGainDb,peakBeforeNormalization:mix.peakBeforeNormalization,
    peakAfterNormalization:mix.peakAfterNormalization,clippedSamplesBeforeNormalization:mix.clippedSamples,
    masterSettings:{masterEqLowDb:inputs.masterEqLowDb||0,masterEqMidDb:inputs.masterEqMidDb||0,masterEqHighDb:inputs.masterEqHighDb||0,
     masterCompressorThresholdDb:inputs.masterCompressorThresholdDb??null,reverbMix:inputs.reverbMix||0,delayMs:inputs.delayMs||0,
     delayMix:inputs.delayMix||0,stereoWidth:inputs.stereoWidth??1}},
   provenance:{sourceOperationId:context.operation.id,studioId,sourceType:"derived",checks:["source_asset_ownership","wav_decode","track_mix","peak_normalization","pcm16_wav_encode"]}
   ,verificationChecks:mix.checks
  });
  const checks=[...mix.checks,
   {name:"source_asset_ownership",passed:true,detail:"All "+ids.length+" source tracks belong to this creator and selected project."},
   {name:"private_storage_readback",passed:true,detail:"The exported WAV was reopened and its byte size and SHA-256 content hash matched."},
   {name:"download_reference",passed:true,detail:"A signed preview/download URL and project import reference were created."}];
  return {operationId:context.operation.id,studioId,status:"completed",
   summary:studioName+" mixed "+mix.trackCount+" real source track(s) into a stereo WAV, controlled the output peak, and saved a verified project asset.",
   assets:[saved.asset],deliveries:[{assetId:saved.asset.id,previewUrl:saved.previewUrl,downloadUrl:saved.downloadUrl,expiresAt:saved.expiresAt,import:saved.import}],
   structuredData:{capabilityId,title,fileName:safe+"-mix.wav",sampleRate:mix.sampleRate,channels:2,durationSeconds:mix.durationSeconds,
    sourceAssetIds:ids,normalizationGainDb:mix.normalizationGainDb,peakBeforeNormalization:mix.peakBeforeNormalization,
    peakAfterNormalization:mix.peakAfterNormalization,preview_reference:saved.previewUrl,download_reference:saved.downloadUrl,
    import_reference:saved.import,verification_report:{passed:true,checks}},
   quality:{passed:true,checks},startedAt,finishedAt:new Date().toISOString()};
 }catch(error){
  const message=error instanceof Error?error.message:"NYX audio processing failed.";
  const retryable=/network|fetch|timeout|429|502|503|504|temporar/i.test(message);
  return {...failed(context,studioId,"AUDIO_PRODUCTION_FAILED",message),error:{code:"AUDIO_PRODUCTION_FAILED",message,retryable}};
 }
}
function createAdapter(studioId:StudioId,capabilityId:string,studioName:string,actions:string[]):StudioAdapter{
 const charter=getStudioCapabilities(studioId).find(item=>item.id===capabilityId);
 if(!charter)throw new Error("Missing capability charter: "+capabilityId);
 const capability:StudioCapability={...charter,availability:"implemented",operationKinds:actions.filter(action=>charter.operationKinds.includes(action)),
  availabilityEvidence:"A real offline PCM/float WAV production component decodes creator-owned project tracks, applies timeline offsets, trims, gain, pan and fades, normalizes peaks, exports stereo PCM16 WAV, stores it privately, reopens it and returns a verified download/import reference. Compressed source formats require prior conversion to WAV."};
 return {studioId,version:"2.2.0",capabilities:[capability],
  validate(operation){
   const errors:string[]=[];
   if(operation.studioId!==studioId)errors.push("Operation is assigned to the wrong studio.");
   if(operation.capabilityId!==capabilityId)errors.push("Operation is outside this audio production capability.");
   if(!capability.operationKinds.includes(operation.action))errors.push("This audio engine does not support the requested operation.");
   if(!capability.outputKinds.includes(operation.outputContract.kind))errors.push("This audio engine cannot produce the requested output kind.");
   return {valid:errors.length===0,errors};
  },
  async plan(){throw new Error("NYX Brain owns semantic planning; the audio production engine executes a validated track-level work order.");},
  execute(context){return executeMix(context,studioId,capabilityId,studioName);},
  async verify(result,criteria){
   const missing=criteria.filter(item=>item.required&&!result.quality.checks.some(check=>check.name===item.id&&check.passed));
   const assetOk=result.assets.length===1&&result.assets[0].verification.passed&&Boolean(result.deliveries?.[0]?.downloadUrl);
   const checks=[...result.quality.checks,{name:"audio_production_delivery",passed:assetOk,detail:assetOk?"A saved and verified WAV with a downloadable project reference exists.":"A verified WAV deliverable is required."},
    {name:"audio_acceptance_criteria",passed:missing.length===0,detail:missing.length?"Missing: "+missing.map(item=>item.id).join(", "):"All required audio acceptance criteria passed."}];
   return {...result,quality:{passed:result.quality.passed&&assetOk&&missing.length===0,checks}};
  },
  classifyFailure(error){
   const message=error instanceof Error?error.message:String(error||"");
   const retryable=/network|fetch|timeout|429|502|503|504|temporar/i.test(message);
   return {code:"AUDIO_PRODUCTION_FAILED",retryable,recoveryHint:retryable?"Retry after the storage or network service recovers.":undefined};
  }
 };
}
export function createMusicMasteringAdapter():StudioAdapter{
 return createAdapter("music","music.mix_master","Music",["mix","master","export_stems","export_master"]);
}
export function createAudioProductionAdapter():StudioAdapter{
 return createAdapter("audio","audio.design_mix","Audio Production",["edit_audio","clean_audio","layer_audio","mix_audio","master_audio","export_wav"]);
}
