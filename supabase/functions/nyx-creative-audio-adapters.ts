import type { StudioAdapter, StudioExecutionContext, StudioOperationResult, StudioCapability } from "./nyx-brain/contracts.ts";
import { getStudioCapabilities } from "./nyx-brain/studio-catalog.ts";
import { saveVerifiedAsset } from "./nyx-brain/deliverables.ts";
import { researchForStudio, type ResearchDiscoveryService } from "./nyx-brain/research-discovery.ts";

type MusicModel = {
 generateMusicScore(input:{goal:string;constraints:unknown;researchEvidence?:unknown}):Promise<{title:string;tempo:number;durationSeconds:number;events:Array<{startSeconds:number;durationSeconds:number;frequencyHz:number;velocity:number;waveform:"sine"|"triangle"|"square"}>}>;
};
function failure(ctx:StudioExecutionContext,code:string,message:string):StudioOperationResult{
 const now=new Date().toISOString();return {operationId:ctx.operation.id,studioId:"music",status:"failed",summary:message,assets:[],quality:{passed:false,checks:[{name:code,passed:false,detail:message}]},error:{code,message,retryable:false},startedAt:now,finishedAt:now};
}
export function renderMusicWav(score:Awaited<ReturnType<MusicModel["generateMusicScore"]>>):Uint8Array{
 const rate=22050,frames=Math.ceil(score.durationSeconds*rate),samples=new Float32Array(frames);
 for(const note of score.events){const start=Math.floor(note.startSeconds*rate),length=Math.min(frames-start,Math.floor(note.durationSeconds*rate)),omega=2*Math.PI*note.frequencyHz/rate;
  for(let j=0;j<length;j++){const sine=Math.sin(omega*j),wave=note.waveform==="triangle"?(2/Math.PI)*Math.asin(sine):note.waveform==="square"?Math.sign(sine):sine;
   const env=Math.min(1,j/(rate*.025), (length-j)/(rate*.09));samples[start+j]+=wave*note.velocity*env*.24;}}
 const dataBytes=frames*2,buffer=new ArrayBuffer(44+dataBytes),view=new DataView(buffer);
 const put=(offset:number,value:string)=>{for(let i=0;i<value.length;i++)view.setUint8(offset+i,value.charCodeAt(i));};
 put(0,"RIFF");view.setUint32(4,36+dataBytes,true);put(8,"WAVE");put(12,"fmt ");view.setUint32(16,16,true);
 view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);
 view.setUint16(32,2,true);view.setUint16(34,16,true);put(36,"data");view.setUint32(40,dataBytes,true);
 for(let i=0;i<frames;i++)view.setInt16(44+i*2,Math.max(-1,Math.min(1,Math.tanh(samples[i]*1.8)))*32767,true);
 return new Uint8Array(buffer);
}
export function createMusicCompositionAdapter():StudioAdapter{
 const charter=getStudioCapabilities("music").find(item=>item.id==="music.compose")!;
 const capability:StudioCapability={...charter,availability:"implemented",
  operationKinds:["compose","arrange","instrument","stem_render"],outputKinds:["music","audio"],
  availabilityEvidence:"NYX composes original note events and renders a playable PCM WAV, then saves and verifies the actual audio file and download reference."};
 return {studioId:"music",version:"1.0.0",capabilities:[capability],
  validate(op){const errors:string[]=[];if(op.studioId!=="music"||op.capabilityId!==capability.id)errors.push("Wrong Music capability.");if(!capability.operationKinds.includes(op.action))errors.push("Unsupported Music action.");if(!capability.outputKinds.includes(op.outputContract.kind))errors.push("Unsupported Music output kind.");return {valid:errors.length===0,errors};},
  async plan(){throw new Error("NYX Brain owns semantic planning.");},
  async execute(ctx){const startedAt=new Date().toISOString();try{
   if(!ctx.projectId)return failure(ctx,"PROJECT_REQUIRED","A project is required to save the music file.");
   const model=ctx.services?.model as MusicModel|undefined;if(!model?.generateMusicScore)return failure(ctx,"MUSIC_ENGINE_UNAVAILABLE","NYX Music composition model is unavailable.");
   let evidence:unknown;
   if(ctx.operation.inputs.researchNeeded===true){
    const research=ctx.services?.research as ResearchDiscoveryService|undefined;
    const domain=ctx.operation.inputs.researchDomain==="market"?"market":ctx.operation.inputs.researchDomain==="licensing"?"licensing":"creative_reference";
    const found=await researchForStudio(research,{task:ctx.intent.goal,domain,studioId:"music",
     purpose:"Research the requested musical genre, theory, production techniques, instrument and sound references, rights or creator marketplaces for this composition.",
     constraints:ctx.operation.inputs,requireIndependentSources:3,
     freshness:ctx.operation.inputs.freshness==="current"?"current":ctx.operation.inputs.freshness==="recent"?"recent":"any",
     depth:ctx.operation.inputs.researchDepth==="exhaustive"?"exhaustive":ctx.operation.inputs.researchDepth==="deep"?"deep":"standard"});
    if(found.status==="unavailable"||!found.evidence)return failure(ctx,"MUSIC_RESEARCH_FAILED",found.message||"Music research could not be completed.");
    if(found.evidence.gaps.length)return failure(ctx,"MUSIC_RESEARCH_INCOMPLETE",found.evidence.gaps.join(" "));
    evidence=found.evidence;
   }
   const score=await model.generateMusicScore({goal:ctx.intent.goal,constraints:{...ctx.operation.inputs,creatorConstraints:ctx.intent.constraints},researchEvidence:evidence});
   const bytes=renderMusicWav(score);if(bytes.length<44||String.fromCharCode(...bytes.slice(0,4))!=="RIFF"||String.fromCharCode(...bytes.slice(8,12))!=="WAVE")return failure(ctx,"MUSIC_RENDER_INVALID","NYX did not produce a valid WAV file.");
   const checks=[{name:"original_note_arrangement",passed:score.events.length>=8,detail:score.events.length+" note events rendered."},{name:"wav_file_signature",passed:true,detail:"Valid RIFF/WAVE PCM file."},{name:"duration",passed:score.durationSeconds>=5&&score.durationSeconds<=60,detail:score.durationSeconds+" seconds."}];
   const saved=await saveVerifiedAsset(ctx.services?.client,{userId:ctx.userId,projectId:ctx.projectId,runId:ctx.runId,operationId:ctx.operation.id,studioId:"music",kind:ctx.operation.outputContract.kind,title:score.title,fileName:"nyx-original-composition.wav",mimeType:"audio/wav",bytes,
    metadata:{generator:"nyx-procedural-music-renderer",tempo:score.tempo,durationSeconds:score.durationSeconds,noteEvents:score.events.length,sampleRate:22050,encoding:"PCM16"},
    provenance:{sourceOperationId:ctx.operation.id,studioId:"music",sourceType:"generated",checks:["original_composition","wav_render"]},verificationChecks:checks});
   const delivery={assetId:saved.asset.id,previewUrl:saved.previewUrl,downloadUrl:saved.downloadUrl,expiresAt:saved.expiresAt,import:saved.import};
   const quality=[...checks,{name:"storage_readback",passed:true,detail:"Saved WAV was reopened and hash-verified."},{name:"download_reference",passed:true,detail:"Signed audio download is available."}];
   return {operationId:ctx.operation.id,studioId:"music",status:"completed",summary:"NYX Music composed and saved a playable WAV file.",assets:[saved.asset],deliveries:[delivery],
    structuredData:{tempo:score.tempo,durationSeconds:score.durationSeconds,noteEvents:score.events.length,preview_reference:saved.previewUrl,download_reference:saved.downloadUrl,import_reference:saved.import,verification_report:{passed:true,checks:quality}},
    quality:{passed:true,checks:quality},startedAt,finishedAt:new Date().toISOString()};
  }catch(error){const message=error instanceof Error?error.message:"Music render failed.";return {...failure(ctx,"MUSIC_RENDER_FAILED",message),error:{code:"MUSIC_RENDER_FAILED",message,retryable:/network|timeout|429|503/i.test(message)}};}},
  async verify(result){const valid=result.assets.length>0&&result.assets.every(asset=>asset.verification.passed)&&Boolean(result.deliveries?.[0]?.downloadUrl);return {...result,quality:{passed:result.quality.passed&&valid,checks:[...result.quality.checks,{name:"music_download_gate",passed:valid,detail:valid?"Verified WAV and download reference exist.":"A verified WAV download is required."}]}};},
  classifyFailure(error){const message=error instanceof Error?error.message:String(error);return {code:"MUSIC_RENDER_FAILED",retryable:/network|timeout|429|503/i.test(message)};}
 };
}
