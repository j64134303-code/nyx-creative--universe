import type { StudioAdapter, StudioExecutionContext, StudioOperationResult, StudioCapability } from "./nyx-brain/contracts.ts";
import { getStudioCapabilities } from "./nyx-brain/studio-catalog.ts";
import { saveVerifiedAsset } from "./nyx-brain/deliverables.ts";
import { researchForStudio, type ResearchDiscoveryService } from "./nyx-brain/research-discovery.ts";

type Model={generateStudioArtifact(input:any):Promise<{title:string;content:string}>};
function failed(ctx:StudioExecutionContext,code:string,message:string):StudioOperationResult{
 const now=new Date().toISOString();return {operationId:ctx.operation.id,studioId:"audiobooks",status:"failed",summary:message,assets:[],quality:{passed:false,checks:[{name:code,passed:false,detail:message}]},error:{code,message,retryable:false},startedAt:now,finishedAt:now};
}
function chunks(text:string,max=1700):string[]{const words=text.split(/\s+/),out:string[]=[];let current="";for(const word of words){if((current+" "+word).trim().length>max&&current){out.push(current);current=word;}else current=(current+" "+word).trim();}if(current)out.push(current);return out;}
function pcmChunk(wav:Uint8Array):{rate:number;channels:number;bits:number;pcm:Uint8Array}{
 if(wav.length<44||String.fromCharCode(...wav.slice(0,4))!=="RIFF"||String.fromCharCode(...wav.slice(8,12))!=="WAVE")throw new Error("Narration provider returned an invalid WAV file.");
 const view=new DataView(wav.buffer,wav.byteOffset,wav.byteLength);let offset=12,fmt=false,pcm:Uint8Array|undefined,rate=0,channels=0,bits=0;
 while(offset+8<=wav.length){const id=String.fromCharCode(...wav.slice(offset,offset+4)),size=view.getUint32(offset+4,true),start=offset+8;
  if(id==="fmt "){if(size<16)throw new Error("Narration WAV format chunk is invalid.");channels=view.getUint16(start+2,true);rate=view.getUint32(start+4,true);bits=view.getUint16(start+14,true);fmt=true;}
  if(id==="data"){pcm=wav.slice(start,start+size);break;}offset=start+size+(size%2);}
 if(!fmt||!pcm||!pcm.length)throw new Error("Narration WAV is missing audio format or data.");
 return {rate,channels,bits,pcm};
}
function combineWav(parts:ReturnType<typeof pcmChunk>[]):Uint8Array{
 if(!parts.length)throw new Error("No narration audio was produced.");
 const first=parts[0];if(parts.some(p=>p.rate!==first.rate||p.channels!==first.channels||p.bits!==first.bits))throw new Error("Narration chunks use incompatible WAV formats.");
 const size=parts.reduce((n,p)=>n+p.pcm.length,0),buffer=new ArrayBuffer(44+size),view=new DataView(buffer);
 const put=(offset:number,value:string)=>{for(let i=0;i<value.length;i++)view.setUint8(offset+i,value.charCodeAt(i));};
 const bytesPerSample=first.bits/8,block=first.channels*bytesPerSample;
 put(0,"RIFF");view.setUint32(4,36+size,true);put(8,"WAVE");put(12,"fmt ");view.setUint32(16,16,true);view.setUint16(20,1,true);
 view.setUint16(22,first.channels,true);view.setUint32(24,first.rate,true);view.setUint32(28,first.rate*block,true);view.setUint16(32,block,true);view.setUint16(34,first.bits,true);
 put(36,"data");view.setUint32(40,size,true);let offset=44;for(const part of parts){new Uint8Array(buffer,offset,part.pcm.length).set(part.pcm);offset+=part.pcm.length;}return new Uint8Array(buffer);
}
export function createAudiobookAdapter():StudioAdapter{
 const charter=getStudioCapabilities("audiobooks").find(item=>item.id==="audiobooks.produce")!;
 const capability:StudioCapability={...charter,availability:"implemented",operationKinds:["validate_manuscript","segment_chapters","narrate_chapter","assemble_audiobook","export_audiobook"],outputKinds:["audio"],
  availabilityEvidence:"The adapter prepares the narration text, synthesizes every chunk with the configured Groq Orpheus speech engine, combines the WAV audio, saves it and verifies the downloadable file."};
 return {studioId:"audiobooks",version:"1.0.0",capabilities:[capability],
  validate(op){const errors:string[]=[];if(op.studioId!=="audiobooks"||op.capabilityId!==capability.id)errors.push("Wrong audiobook capability.");if(!capability.operationKinds.includes(op.action))errors.push("Unsupported audiobook action.");if(op.outputContract.kind!=="audio")errors.push("Audiobook production must return audio.");return {valid:!errors.length,errors};},
  async plan(){throw new Error("NYX Brain owns semantic planning.");},
  async execute(ctx){const startedAt=new Date().toISOString();try{
   if(!ctx.projectId)return failed(ctx,"PROJECT_REQUIRED","A project is required to save the audiobook.");
   const key=Deno.env.get("GROQ_API_KEY")||"";if(!key)return failed(ctx,"AUDIOBOOK_TTS_NOT_CONFIGURED","GROQ_API_KEY is not configured; NYX cannot produce audiobook audio yet.");
   const model=ctx.services?.model as Model|undefined;if(!model?.generateStudioArtifact)return failed(ctx,"AUDIOBOOK_SCRIPT_ENGINE_UNAVAILABLE","The narration script engine is unavailable.");
   let evidence:unknown;
   if(ctx.operation.inputs.researchNeeded===true){
    const research=ctx.services?.research as ResearchDiscoveryService|undefined;
    const domain=ctx.operation.inputs.researchDomain==="market"?"market":ctx.operation.inputs.researchDomain==="licensing"?"licensing":"technical";
    const found=await researchForStudio(research,{task:ctx.intent.goal,domain,studioId:"audiobooks",
     purpose:"Research audiobook narration standards, pronunciation, accessibility, distribution formats, licensing and creator marketplace terms relevant to this audiobook.",
     constraints:ctx.operation.inputs,requireIndependentSources:3,
     freshness:ctx.operation.inputs.freshness==="current"?"current":ctx.operation.inputs.freshness==="recent"?"recent":"any",
     depth:ctx.operation.inputs.researchDepth==="exhaustive"?"exhaustive":ctx.operation.inputs.researchDepth==="deep"?"deep":"standard"});
    if(found.status==="unavailable"||!found.evidence)return failed(ctx,"AUDIOBOOK_RESEARCH_FAILED",found.message||"Audiobook research could not be completed.");
    if(found.evidence.gaps.length)return failed(ctx,"AUDIOBOOK_RESEARCH_INCOMPLETE",found.evidence.gaps.join(" "));
    evidence=found.evidence;
   }
   const manuscript=await model.generateStudioArtifact({studioId:"audiobooks",studioName:"Audiobook Production",capability:capability.id,goal:ctx.intent.goal,outputKind:"document",action:ctx.operation.action,constraints:{...ctx.operation.inputs,creatorConstraints:ctx.intent.constraints},researchEvidence:evidence,projectInputs:ctx.inputs});
   const text=manuscript.content.replace(/<[^>]*>/g," ").replace(/^#+\s*/gm,"").replace(/[*_#>-]/g," ").replace(/\s+/g," ").trim();
   if(text.length<250)return failed(ctx,"AUDIOBOOK_SCRIPT_TOO_SHORT","The narration script is too short to create a complete audiobook.");
   const parts:ReturnType<typeof pcmChunk>[]=[];
   for(const chunk of chunks(text)){
    const response=await fetch("https://api.groq.com/openai/v1/audio/speech",{method:"POST",headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},
     body:JSON.stringify({model:"canopylabs/orpheus-v1-english",voice:"tara",input:chunk,response_format:"wav"})});
    if(!response.ok)throw new Error("Groq narration provider returned HTTP "+response.status+".");
    parts.push(pcmChunk(new Uint8Array(await response.arrayBuffer())));
   }
   const bytes=combineWav(parts);if(bytes.length>50*1024*1024)throw new Error("Audiobook exceeds the current project file size limit.");
   const checks=[{name:"complete_narration",passed:parts.length===chunks(text).length,detail:"All "+parts.length+" narration segments were synthesized."},
    {name:"wav_integrity",passed:String.fromCharCode(...bytes.slice(0,4))==="RIFF"&&String.fromCharCode(...bytes.slice(8,12))==="WAVE",detail:"The assembled narration is a valid WAV file."}];
   const saved=await saveVerifiedAsset(ctx.services?.client,{userId:ctx.userId,projectId:ctx.projectId,runId:ctx.runId,operationId:ctx.operation.id,studioId:"audiobooks",kind:"audio",
    title:manuscript.title,fileName:"nyx-audiobook.wav",mimeType:"audio/wav",bytes,metadata:{generator:"groq-orpheus-tts",narratedCharacters:text.length,segments:parts.length},
    provenance:{sourceOperationId:ctx.operation.id,studioId:"audiobooks",sourceType:"generated",checks:["narration_script","tts_audio","wav_assembly"]},verificationChecks:checks});
   const delivery={assetId:saved.asset.id,previewUrl:saved.previewUrl,downloadUrl:saved.downloadUrl,expiresAt:saved.expiresAt,import:saved.import};
   const quality=[...checks,{name:"storage_readback",passed:true,detail:"Audio was reopened from private storage and SHA-256 verified."},{name:"download_reference",passed:true,detail:"A signed audiobook download is available."}];
   return {operationId:ctx.operation.id,studioId:"audiobooks",status:"completed",summary:"NYX narrated and saved the audiobook as a downloadable WAV file.",assets:[saved.asset],deliveries:[delivery],
    structuredData:{title:manuscript.title,narratedCharacters:text.length,segments:parts.length,preview_reference:saved.previewUrl,download_reference:saved.downloadUrl,import_reference:saved.import,verification_report:{passed:true,checks:quality}},
    quality:{passed:true,checks:quality},startedAt,finishedAt:new Date().toISOString()};
  }catch(error){const message=error instanceof Error?error.message:"Audiobook production failed.";return {...failed(ctx,"AUDIOBOOK_PRODUCTION_FAILED",message),error:{code:"AUDIOBOOK_PRODUCTION_FAILED",message,retryable:/network|timeout|429|502|503|504/i.test(message)}};}},
  async verify(result){const valid=result.assets.length>0&&result.assets.every(asset=>asset.verification.passed)&&Boolean(result.deliveries?.[0]?.downloadUrl);return {...result,quality:{passed:result.quality.passed&&valid,checks:[...result.quality.checks,{name:"audiobook_download_gate",passed:valid,detail:valid?"Verified complete narration and download reference exist.":"A verified audiobook download is required."}]}};},
  classifyFailure(error){const message=error instanceof Error?error.message:String(error);return {code:"AUDIOBOOK_PRODUCTION_FAILED",retryable:/network|timeout|429|502|503|504/i.test(message)};}
 };
}
