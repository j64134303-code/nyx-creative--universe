import type { StudioAdapter, StudioExecutionContext, StudioOperationResult, StudioCapability } from "./contracts.ts";
import { getStudioCapabilities } from "./studio-catalog.ts";
import { saveVerifiedAsset } from "./deliverables.ts";
import { researchForStudio, type ResearchDiscoveryService, type ResearchDomain } from "./research-discovery.ts";

type VoiceModel={generateStudioArtifact(input:{studioId:string;studioName:string;capability:string;goal:string;outputKind:string;action:string;constraints:unknown;researchEvidence?:unknown;projectInputs?:unknown}):Promise<{title:string;fileName:string;mimeType:string;content:string;qualityNotes:string[]}>};
type PcmWav={rate:number;channels:number;bits:number;pcm:Uint8Array};

export function parseVoiceWav(wav:Uint8Array):PcmWav{
 if(wav.length<44||String.fromCharCode(...wav.slice(0,4))!=="RIFF"||String.fromCharCode(...wav.slice(8,12))!=="WAVE")throw new Error("Voice provider returned an invalid WAV file.");
 const view=new DataView(wav.buffer,wav.byteOffset,wav.byteLength);let format=0,rate=0,channels=0,bits=0,pcm:Uint8Array|undefined,offset=12;
 while(offset+8<=wav.length){
  const id=String.fromCharCode(...wav.slice(offset,offset+4)),size=view.getUint32(offset+4,true),start=offset+8;
  if(size>wav.length-start)throw new Error("Voice WAV contains a truncated chunk.");
  if(id==="fmt "){if(size<16)throw new Error("Voice WAV format chunk is incomplete.");format=view.getUint16(start,true);channels=view.getUint16(start+2,true);rate=view.getUint32(start+4,true);bits=view.getUint16(start+14,true);}
  if(id==="data"){pcm=wav.slice(start,start+size);break;}
  offset=start+size+(size%2);
 }
 if(format!==1||![1,2].includes(channels)||bits!==16||!rate||!pcm?.length)throw new Error("Voice WAV must contain supported PCM16 mono or stereo audio.");
 if(pcm.length%(channels*2)!==0)throw new Error("Voice WAV audio data is not aligned to complete samples.");
 return {rate,channels,bits,pcm};
}

export function combineVoiceWav(parts:PcmWav[]):Uint8Array{
 if(!parts.length)throw new Error("No voice audio was generated.");
 const first=parts[0];
 if(parts.some(part=>part.rate!==first.rate||part.channels!==first.channels||part.bits!==first.bits))throw new Error("Voice segments use incompatible WAV formats.");
 const dataSize=parts.reduce((sum,part)=>sum+part.pcm.length,0);
 const buffer=new ArrayBuffer(44+dataSize),view=new DataView(buffer);
 const put=(offset:number,value:string)=>{for(let i=0;i<value.length;i++)view.setUint8(offset+i,value.charCodeAt(i));};
 const block=first.channels*(first.bits/8);
 put(0,"RIFF");view.setUint32(4,36+dataSize,true);put(8,"WAVE");put(12,"fmt ");view.setUint32(16,16,true);
 view.setUint16(20,1,true);view.setUint16(22,first.channels,true);view.setUint32(24,first.rate,true);
 view.setUint32(28,first.rate*block,true);view.setUint16(32,block,true);view.setUint16(34,first.bits,true);
 put(36,"data");view.setUint32(40,dataSize,true);
 let cursor=44;for(const part of parts){new Uint8Array(buffer,cursor,part.pcm.length).set(part.pcm);cursor+=part.pcm.length;}
 return new Uint8Array(buffer);
}

function splitNarration(value:string,maxChars=1600):string[]{
 const words=value.split(/\s+/),parts:string[]=[];let current="";
 for(const word of words){
  if((current+" "+word).trim().length>maxChars&&current){parts.push(current);current=word;}
  else current=(current+" "+word).trim();
 }
 if(current)parts.push(current);
 return parts;
}
function cleanNarration(value:string):string{
 return value.replace(/<[^>]*>/g," ").replace(/^#+\s*/gm,"").replace(/[*_#>-]/g," ").replace(/\s+/g," ").trim();
}
function failed(ctx:StudioExecutionContext,code:string,message:string):StudioOperationResult{
 const now=new Date().toISOString();
 return {operationId:ctx.operation.id,studioId:"voice",status:"failed",summary:message,assets:[],
  quality:{passed:false,checks:[{name:code,passed:false,detail:message}]},error:{code,message,retryable:false},startedAt:now,finishedAt:now};
}

export function createVoiceAdapter(groqApiKey:string):StudioAdapter{
 const charter=getStudioCapabilities("voice").find(item=>item.id==="voice.narrative");
 if(!charter)throw new Error("Missing Storytelling & Voice capability charter.");
 const ttsEnabled=Boolean(groqApiKey.trim());
 const documentActions=["story_structure","dialogue","voice_direction","narration_script"];
 const audioActions=ttsEnabled?["synthesize_speech","assemble_voice"]:[];
 const capability:StudioCapability={...charter,name:"Story, narration and speech production",
  description:"Create narrative and dialogue documents, and synthesize requested narration into a saved WAV audio file when the approved Groq speech provider is configured.",
  availability:"implemented",operationKinds:[...documentActions,...audioActions],outputKinds:ttsEnabled?["document","audio"]:["document"],
  qualityChecks:ttsEnabled?["narrative_coherence","script_completeness","wav_integrity","segment_assembly","storage_readback","download"]:["narrative_coherence","script_completeness","storage_readback","download"],
  limitations:ttsEnabled?["Speech output depends on Groq Orpheus model availability and account quota; natural voice quality and pronunciation require listening review."]:["Speech synthesis is unavailable until the Groq speech key is configured."],
  availabilityEvidence:ttsEnabled?"The adapter generates complete narration scripts and can synthesize their text through the configured Groq Orpheus speech endpoint, assemble PCM WAV chunks and save the actual audio bytes with storage readback verification.":"Narration and dialogue documents are generated and saved. Speech synthesis is not registered because no Groq speech key is configured."};
 return {studioId:"voice",version:"1.0.0",capabilities:[capability],
  validate(op){
   const errors:string[]=[];
   if(op.studioId!=="voice"||op.capabilityId!==capability.id)errors.push("Wrong Storytelling & Voice capability.");
   if(!capability.operationKinds.includes(op.action))errors.push("This voice engine does not support the requested action or speech provider is unavailable.");
   if(!capability.outputKinds.includes(op.outputContract.kind))errors.push("This voice engine cannot produce the requested output kind.");
   return {valid:errors.length===0,errors};
  },
  async plan(){throw new Error("NYX Brain owns semantic planning; the voice engine executes validated work orders.");},
  async execute(ctx){
   const startedAt=new Date().toISOString();
   try{
    if(!ctx.projectId)return failed(ctx,"PROJECT_REQUIRED","A project is required to save the voice deliverable.");
    const model=ctx.services?.model as VoiceModel|undefined;
    if(!model?.generateStudioArtifact)return failed(ctx,"VOICE_SCRIPT_ENGINE_UNAVAILABLE","The voice script generator is unavailable.");
    let evidence:unknown;
    if(ctx.operation.inputs.researchNeeded===true){
     const research=ctx.services?.research as ResearchDiscoveryService|undefined;
     const domains:ResearchDomain[]=["facts","history","culture","technical","creative_reference","visual_reference","market","licensing","other"];
     const requested=ctx.operation.inputs.researchDomain;
     const domain=typeof requested==="string"&&domains.includes(requested as ResearchDomain)?requested as ResearchDomain:"creative_reference";
     const found=await researchForStudio(research,{task:ctx.intent.goal,domain,studioId:"voice",
      purpose:"Research narrative, pronunciation, performance, dialect context and relevant voice-production references for this assignment.",
      constraints:ctx.operation.inputs,requireIndependentSources:2,
      depth:ctx.operation.inputs.researchDepth==="exhaustive"?"exhaustive":ctx.operation.inputs.researchDepth==="deep"?"deep":"standard"});
     if(found.status==="unavailable"||!found.evidence)return failed(ctx,"VOICE_RESEARCH_UNAVAILABLE",found.message||"Required voice research is unavailable.");
     if(found.evidence.gaps.length)return failed(ctx,"VOICE_RESEARCH_INCOMPLETE",found.evidence.gaps.join(" "));
     evidence=found.evidence;
    }
    const artifact=await model.generateStudioArtifact({studioId:"voice",studioName:"Storytelling & Voice",capability:capability.id,
     goal:ctx.intent.goal,outputKind:"document",action:ctx.operation.action,constraints:{...ctx.operation.inputs,creatorConstraints:ctx.intent.constraints,acceptanceCriteria:ctx.intent.acceptanceCriteria},
     researchEvidence:evidence,projectInputs:ctx.inputs});
    if(!artifact.title?.trim()||!artifact.content?.trim()||artifact.content.length<120)return failed(ctx,"VOICE_SCRIPT_INVALID","The voice engine returned an incomplete script.");
    if(ctx.operation.outputContract.kind==="document"){
     const bytes=new TextEncoder().encode(artifact.content);
     const checks=[{name:"script_content",passed:artifact.content.split(/\s+/).length>=40,detail:"The generated narration or dialogue script contains substantive text."},
      {name:"markdown_format",passed:artifact.mimeType==="text/markdown"||artifact.mimeType==="text/plain",detail:"The script is stored as a readable text document."}];
     if(checks.some(item=>!item.passed))return {...failed(ctx,"VOICE_SCRIPT_QUALITY_FAILED","The script failed its content or format checks."),quality:{passed:false,checks}};
     const saved=await saveVerifiedAsset(ctx.services?.client,{userId:ctx.userId,projectId:ctx.projectId,runId:ctx.runId,operationId:ctx.operation.id,
      studioId:"voice",kind:"document",title:artifact.title,fileName:artifact.fileName,mimeType:artifact.mimeType,bytes,
      metadata:{generator:"nyx-voice-script-engine",action:ctx.operation.action,qualityNotes:artifact.qualityNotes||[]},
      provenance:{sourceOperationId:ctx.operation.id,studioId:"voice",sourceType:"generated",checks:["script_generation","format_validation"]},verificationChecks:checks});
     const quality=[...checks,{name:"storage_readback",passed:true,detail:"The voice script was reopened and hash-verified in private project storage."},{name:"download_reference",passed:true,detail:"A signed script download is available."}];
     return {operationId:ctx.operation.id,studioId:"voice",status:"completed",summary:"Storytelling & Voice created and saved the requested script.",assets:[saved.asset],
      deliveries:[{assetId:saved.asset.id,previewUrl:saved.previewUrl,downloadUrl:saved.downloadUrl,expiresAt:saved.expiresAt,import:saved.import}],
      structuredData:{title:artifact.title,fileName:artifact.fileName,preview_reference:saved.previewUrl,download_reference:saved.downloadUrl,import_reference:saved.import,verification_report:{passed:true,checks:quality}},
      quality:{passed:true,checks:quality},startedAt,finishedAt:new Date().toISOString()};
    }
    if(!ttsEnabled)return failed(ctx,"VOICE_TTS_NOT_CONFIGURED","Groq speech synthesis is not configured; NYX cannot produce voice audio.");
    const narration=cleanNarration(artifact.content);
    if(narration.length<80)return failed(ctx,"VOICE_NARRATION_TOO_SHORT","The generated narration is too short to synthesize.");
    const segments=splitNarration(narration);
    const pcm:PcmWav[]=[];
    for(const segment of segments){
     const response=await fetch("https://api.groq.com/openai/v1/audio/speech",{method:"POST",signal:AbortSignal.timeout(45_000),
      headers:{"Authorization":"Bearer "+groqApiKey,"Content-Type":"application/json"},
      body:JSON.stringify({model:"canopylabs/orpheus-v1-english",voice:typeof ctx.operation.inputs.voice==="string"?ctx.operation.inputs.voice:"tara",input:segment,response_format:"wav"})});
     if(!response.ok)throw new Error("Groq voice provider returned HTTP "+response.status+".");
     pcm.push(parseVoiceWav(new Uint8Array(await response.arrayBuffer())));
    }
    const bytes=combineVoiceWav(pcm);
    if(bytes.length>50*1024*1024)throw new Error("Voice audio exceeds the current 50 MB project asset limit.");
    const decoded=parseVoiceWav(bytes);
    const checks=[{name:"narration_segments",passed:pcm.length===segments.length,detail:"All "+pcm.length+" narration segments were synthesized."},
     {name:"wav_integrity",passed:String.fromCharCode(...bytes.slice(0,4))==="RIFF"&&String.fromCharCode(...bytes.slice(8,12))==="WAVE",detail:"The assembled voice output is a PCM16 WAV file."},
     {name:"pcm_decode",passed:decoded.pcm.length>0,detail:"The assembled WAV format and PCM sample data were parsed successfully. Browser playback has not yet been independently tested."}];
    const saved=await saveVerifiedAsset(ctx.services?.client,{userId:ctx.userId,projectId:ctx.projectId,runId:ctx.runId,operationId:ctx.operation.id,
     studioId:"voice",kind:"audio",title:artifact.title,fileName:"nyx-voice-narration.wav",mimeType:"audio/wav",bytes,
     metadata:{generator:"groq-orpheus-tts",voice:typeof ctx.operation.inputs.voice==="string"?ctx.operation.inputs.voice:"tara",narratedCharacters:narration.length,segments:segments.length,playbackVerification:"browser_preview_required"},
     provenance:{sourceOperationId:ctx.operation.id,studioId:"voice",sourceType:"generated",checks:["narration_script","tts_audio","wav_assembly"]},verificationChecks:checks});
    const quality=[...checks,{name:"storage_readback",passed:true,detail:"The generated WAV was reopened and hash-verified in private project storage."},{name:"download_reference",passed:true,detail:"A signed voice audio download is available."}];
    return {operationId:ctx.operation.id,studioId:"voice",status:"completed",summary:"Storytelling & Voice generated and saved the spoken narration as a WAV file.",assets:[saved.asset],
     deliveries:[{assetId:saved.asset.id,previewUrl:saved.previewUrl,downloadUrl:saved.downloadUrl,expiresAt:saved.expiresAt,import:saved.import}],
     structuredData:{title:artifact.title,voice:typeof ctx.operation.inputs.voice==="string"?ctx.operation.inputs.voice:"tara",narratedCharacters:narration.length,segments:segments.length,playbackVerification:"browser_preview_required",
      preview_reference:saved.previewUrl,download_reference:saved.downloadUrl,import_reference:saved.import,verification_report:{passed:true,checks:quality}},
     quality:{passed:true,checks:quality},startedAt,finishedAt:new Date().toISOString()};
   }catch(error){
    const message=error instanceof Error?error.message:"Voice production failed.";
    return {...failed(ctx,"VOICE_PRODUCTION_FAILED",message),error:{code:"VOICE_PRODUCTION_FAILED",message,retryable:/network|timeout|429|502|503|504/i.test(message)}};
   }
  },
  async verify(result,criteria){
   const valid=result.assets.length===1&&result.assets[0].verification.passed&&Boolean(result.deliveries?.[0]?.downloadUrl);
   const checks=[...result.quality.checks,{name:"voice_asset_delivery",passed:valid,detail:valid?"The voice script or audio file and download reference are saved.":"A verified voice deliverable and download reference are required."}];
   const requiredPlayback=criteria.some(item=>item.required&&item.verification==="playback");
   if(requiredPlayback&&!checks.some(item=>item.name==="browser_audio_playback"))checks.push({name:"browser_audio_playback",passed:false,detail:"The WAV passed PCM parsing, but browser playback has not yet been independently confirmed."});
   return {...result,quality:{passed:result.quality.passed&&valid&&(!requiredPlayback||checks.some(item=>item.name==="browser_audio_playback"&&item.passed)),checks}};
  },
  classifyFailure(error){const message=error instanceof Error?error.message:String(error);return {code:"VOICE_PRODUCTION_FAILED",retryable:/network|timeout|429|502|503|504/i.test(message)};}
 };
}
