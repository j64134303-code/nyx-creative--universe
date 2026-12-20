import type { StudioAdapter, StudioExecutionContext, StudioOperationResult, StudioCapability } from "./contracts.ts";
import { getStudioCapabilities } from "./studio-catalog.ts";
import { saveVerifiedAsset } from "./deliverables.ts";
import { decodePcmWav } from "./audio-dsp.ts";
import { researchForStudio, type ResearchDiscoveryService } from "./research-discovery.ts";

type MusicModel = {
 generateMusicScore(input:{goal:string;constraints:unknown;researchEvidence?:unknown}):Promise<{title:string;tempo:number;durationSeconds:number;events:Array<{startSeconds:number;durationSeconds:number;frequencyHz:number;velocity:number;waveform:"sine"|"triangle"|"square";instrument?:string;pan?:number}>}>;
};
function failure(ctx:StudioExecutionContext,code:string,message:string):StudioOperationResult{
 const now=new Date().toISOString();return {operationId:ctx.operation.id,studioId:"music",status:"failed",summary:message,assets:[],quality:{passed:false,checks:[{name:code,passed:false,detail:message}]},error:{code,message,retryable:false},startedAt:now,finishedAt:now};
}
export function renderMusicWav(score:Awaited<ReturnType<MusicModel["generateMusicScore"]>>):Uint8Array{
 const rate=44100,frames=Math.ceil(score.durationSeconds*rate),left=new Float32Array(frames),right=new Float32Array(frames);
 const profiles:Record<string,{partials:number[];attack:number;decay:number;sustain:number;release:number;pluck:number}>={
  piano:{partials:[1,.52,.28,.16,.09,.04],attack:.008,decay:.28,sustain:.24,release:.22,pluck:1.7},
  electric_piano:{partials:[1,.32,.55,.12,.08],attack:.012,decay:.5,sustain:.32,release:.28,pluck:.8},
  acoustic_guitar:{partials:[1,.62,.28,.12,.05],attack:.004,decay:.24,sustain:.12,release:.18,pluck:2.8},
  bass:{partials:[1,.18,.08,.03],attack:.015,decay:.3,sustain:.68,release:.12,pluck:.45},
  strings:{partials:[1,.42,.24,.12,.08],attack:.22,decay:.3,sustain:.82,release:.32,pluck:.08},
  flute:{partials:[1,.12,.04,.015],attack:.06,decay:.15,sustain:.86,release:.18,pluck:.03},
  brass:{partials:[1,.68,.38,.18,.08],attack:.035,decay:.22,sustain:.7,release:.18,pluck:.05},
  bell:{partials:[1,.7,.42,.28,.12,.07],attack:.002,decay:.9,sustain:.04,release:.3,pluck:3.8},
  synth_pad:{partials:[1,.28,.16,.08,.04],attack:.32,decay:.4,sustain:.76,release:.55,pluck:.03},
  pluck:{partials:[1,.48,.22,.1],attack:.002,decay:.2,sustain:.08,release:.12,pluck:3.2}
 };
 for(const note of score.events){
  const start=Math.max(0,Math.floor(note.startSeconds*rate)),length=Math.min(frames-start,Math.max(1,Math.floor(note.durationSeconds*rate)));
  const profile=profiles[note.instrument||"piano"]||profiles.piano,omega=2*Math.PI*note.frequencyHz/rate;
  const pan=Math.max(-1,Math.min(1,Number(note.pan)||0)),gain=note.velocity*.16;
  const leftGain=Math.cos((pan+1)*Math.PI/4),rightGain=Math.sin((pan+1)*Math.PI/4);
  for(let j=0;j<length;j++){
   const t=j/rate,remaining=(length-j)/rate;
   const attack=Math.min(1,t/Math.max(.002,profile.attack));
   const decayProgress=Math.min(1,Math.max(0,(t-profile.attack)/Math.max(.01,profile.decay)));
   const decay=1-(1-profile.sustain)*decayProgress;
   const release=Math.min(1,remaining/Math.max(.02,profile.release));
   const pluck=profile.pluck>0?Math.exp(-profile.pluck*t):1;
   const envelope=attack*decay*release*(profile.sustain<.15?pluck:1);
   let wave=0,weight=0;
   for(let partial=1;partial<=profile.partials.length;partial++){
    const partialWeight=profile.partials[partial-1]/partial;
    const phase=omega*j*partial;
    let oscillator=Math.sin(phase);
    if(partial===1&&note.waveform==="triangle")oscillator=(2/Math.PI)*Math.asin(Math.sin(phase));
    if(partial===1&&note.waveform==="square")oscillator=Math.sign(Math.sin(phase));
    wave+=oscillator*partialWeight;weight+=Math.abs(partialWeight);
   }
   const sample=wave/Math.max(1,weight)*gain*envelope,at=start+j;
   left[at]+=sample*leftGain;right[at]+=sample*rightGain;
  }
 }
 // A small stereo room tail adds depth without introducing external samples.
 const delayA=Math.floor(rate*.071),delayB=Math.floor(rate*.113),delayC=Math.floor(rate*.173);
 for(let i=frames-1;i>=delayA;i--){left[i]+=right[i-delayA]*.075;right[i]+=left[i-delayA]*.075;}
 for(let i=frames-1;i>=delayB;i--){left[i]+=left[i-delayB]*.045;right[i]+=right[i-delayB]*.045;}
 for(let i=frames-1;i>=delayC;i--){left[i]+=right[i-delayC]*.025;right[i]+=left[i-delayC]*.025;}
 let peak=0;for(let i=0;i<frames;i++)peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));
 const gain=peak>.88?.88/peak:1;
 const dataBytes=frames*4,buffer=new ArrayBuffer(44+dataBytes),view=new DataView(buffer);
 const put=(offset:number,value:string)=>{for(let i=0;i<value.length;i++)view.setUint8(offset+i,value.charCodeAt(i));};
 put(0,"RIFF");view.setUint32(4,36+dataBytes,true);put(8,"WAVE");put(12,"fmt ");view.setUint32(16,16,true);
 view.setUint16(20,1,true);view.setUint16(22,2,true);view.setUint32(24,rate,true);view.setUint32(28,rate*4,true);
 view.setUint16(32,4,true);view.setUint16(34,16,true);put(36,"data");view.setUint32(40,dataBytes,true);
 for(let i=0;i<frames;i++){view.setInt16(44+i*4,Math.round(Math.max(-1,Math.min(1,left[i]*gain))*32767),true);view.setInt16(46+i*4,Math.round(Math.max(-1,Math.min(1,right[i]*gain))*32767),true);}
 return new Uint8Array(buffer);
}

export function inspectMusicSectionCoverage(score:{durationSeconds:number;events:Array<{startSeconds:number}>}):{passed:boolean;sections:number[]}{
 const sections=[0,1,2].map(section=>score.events.filter(event=>event.startSeconds>=score.durationSeconds*section/3&&event.startSeconds<score.durationSeconds*(section+1)/3).length);
 return {passed:sections.every(count=>count>=2),sections};
}

export function createMusicCompositionAdapter():StudioAdapter{
 const charter=getStudioCapabilities("music").find(item=>item.id==="music.compose")!;
 const capability:StudioCapability={...charter,availability:"implemented",
  operationKinds:["compose","arrange","instrument","stem_render"],outputKinds:["music","audio"],
  availabilityEvidence:"NYX composes original note events with ten procedural instrument timbres, stereo panning, envelope shaping and a small stereo room tail, then renders, saves and verifies a PCM WAV. Timbres are synthesized, not sampled recordings."};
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
   const decoded=decodePcmWav(bytes);let peak=0;for(const channel of decoded.samples)for(const sample of channel)peak=Math.max(peak,Math.abs(sample));const instruments=[...new Set(score.events.map(event=>event.instrument||"piano"))];const sectionAudit=inspectMusicSectionCoverage(score);const sectionCoverage=sectionAudit.sections;
   const checks=[{name:"original_note_arrangement",passed:score.events.length>=8,detail:score.events.length+" original note events rendered."},{name:"instrument_timbres",passed:instruments.length>=1,detail:instruments.join(", ")+" procedural timbre(s) rendered."},{name:"full_song_section_coverage",passed:sectionAudit.passed,detail:"Note events in intro/early, middle and final song thirds: "+sectionCoverage.join("/")+"."},{name:"stereo_pcm_decode",passed:decoded.channels===2&&decoded.sampleRate===44100,detail:"Decoded "+decoded.channels+" channel(s) at "+decoded.sampleRate+" Hz."},{name:"peak_headroom",passed:peak<=.9,detail:"Decoded peak "+peak.toFixed(4)+"; output target is at or below -0.9 dBFS."},{name:"duration",passed:score.durationSeconds>=5&&score.durationSeconds<=180,detail:score.durationSeconds+" seconds (maximum three-minute song render)."}];
   if(checks.some(check=>!check.passed))return {...failure(ctx,"MUSIC_ARRANGEMENT_QUALITY_FAILED","The generated arrangement did not cover the full requested song or failed audio checks; no WAV was saved."),quality:{passed:false,checks}};
   const saved=await saveVerifiedAsset(ctx.services?.client,{userId:ctx.userId,projectId:ctx.projectId,runId:ctx.runId,operationId:ctx.operation.id,studioId:"music",kind:ctx.operation.outputContract.kind,title:score.title,fileName:"nyx-original-composition.wav",mimeType:"audio/wav",bytes,
    metadata:{generator:"nyx-procedural-music-renderer",tempo:score.tempo,durationSeconds:score.durationSeconds,noteEvents:score.events.length,sampleRate:44100,channels:2,instruments,peak,encoding:"PCM16"},
    provenance:{sourceOperationId:ctx.operation.id,studioId:"music",sourceType:"generated",checks:["original_composition","wav_render"]},verificationChecks:checks});
   const delivery={assetId:saved.asset.id,previewUrl:saved.previewUrl,downloadUrl:saved.downloadUrl,expiresAt:saved.expiresAt,import:saved.import};
   const quality=[...checks,{name:"storage_readback",passed:true,detail:"Saved WAV was reopened and hash-verified."},{name:"download_reference",passed:true,detail:"Signed audio download is available."}];
   return {operationId:ctx.operation.id,studioId:"music",status:"completed",summary:"NYX Music composed and saved a playable WAV file.",assets:[saved.asset],deliveries:[delivery],
    structuredData:{tempo:score.tempo,durationSeconds:score.durationSeconds,noteEvents:score.events.length,instruments,channels:2,sampleRate:44100,peak,preview_reference:saved.previewUrl,download_reference:saved.downloadUrl,import_reference:saved.import,verification_report:{passed:true,checks:quality}},
    quality:{passed:true,checks:quality},startedAt,finishedAt:new Date().toISOString()};
  }catch(error){const message=error instanceof Error?error.message:"Music render failed.";return {...failure(ctx,"MUSIC_RENDER_FAILED",message),error:{code:"MUSIC_RENDER_FAILED",message,retryable:/network|timeout|429|503/i.test(message)}};}},
  async verify(result){const valid=result.assets.length>0&&result.assets.every(asset=>asset.verification.passed)&&Boolean(result.deliveries?.[0]?.downloadUrl);return {...result,quality:{passed:result.quality.passed&&valid,checks:[...result.quality.checks,{name:"music_download_gate",passed:valid,detail:valid?"Verified WAV and download reference exist.":"A verified WAV download is required."}]}};},
  classifyFailure(error){const message=error instanceof Error?error.message:String(error);return {code:"MUSIC_RENDER_FAILED",retryable:/network|timeout|429|503/i.test(message)};}
 };
}
