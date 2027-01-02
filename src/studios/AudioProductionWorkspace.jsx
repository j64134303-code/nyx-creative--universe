import React,{useEffect,useRef,useState}from"react";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";
import{listProjectAssets,saveProjectAsset,importResearchMedia}from"./ProjectAssets";
import{mixAudioTracks,SOUND_EFFECTS}from"./AudioStudioEngine";
import { selectAudioMixSourceAssets } from "./StudioExecutionPipeline.js";
import{SOUND_DESIGN_LAYERS}from"./AudioSoundCatalog";
const AUDIO_CHOICES=[...SOUND_EFFECTS.filter(item=>item.id!=="custom"),...SOUND_DESIGN_LAYERS.filter(item=>!SOUND_EFFECTS.some(existing=>existing.id===item.id))];
const REAL_AUDIO_LICENSES=new Set(["cc0","pdm","by","by-sa"]);
function audioLayerQuery(layer){
 const name=String(layer||"").replace(/[_-]+/g," ").trim().toLowerCase();
 const aliases={
  birds:"birdsong birds chirping field recording",wind:"wind blowing outdoor field recording",leaves:"rustling dry leaves field recording",
  laughter:"natural human laughter recording",crystal:"glass crystal chimes recording",guitar:"acoustic guitar solo performance recording",
  lion:"lion growl roar wildlife field recording",owl:"owl hooting wildlife field recording",elephant:"elephant trumpet wildlife field recording",
  insects:"crickets cicadas insect night ambience recording",water:"flowing water stream field recording",ocean:"ocean waves field recording",
  rain:"rainfall field recording",thunder:"distant thunderstorm field recording",piano:"solo piano note performance recording",
  strings:"solo violin cello string performance recording",flute:"solo flute performance recording",brass:"solo brass instrument recording"
 };
 return aliases[name]||[name,"original sound recording"].join(" ");
}
async function searchRealAudio(query){
 const params=new URLSearchParams({q:query,license_type:"commercial,modification",filter_dead:"true",page_size:"20",mature:"false"});
 let response=null,lastStatus=0;
 for(let attempt=0;attempt<2;attempt++){
  try{
   response=await fetch("https://api.openverse.org/v1/audio/?"+params.toString(),{headers:{Accept:"application/json"},signal:AbortSignal.timeout(15000)});
  }catch(error){
   if(attempt===1)throw new Error("The licensed audio search could not connect after 2 attempts: "+String(error?.message||error).slice(0,180));
   await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));
   continue;
  }
  if(response.ok)break;
  lastStatus=response.status;
  if(![429,500,502,503,504].includes(response.status)||attempt===1){
   throw new Error(response.status===429?"The licensed audio library is rate-limited. Try again shortly.":"The licensed audio library search failed (HTTP "+response.status+").");
  }
  const retryAfter=Number(response.headers.get("retry-after"));
  const delay=Number.isFinite(retryAfter)&&retryAfter>0?Math.min(2500,retryAfter*1000):500*(attempt+1);
  await new Promise(resolve=>setTimeout(resolve,delay));
 }
 if(!response?.ok)throw new Error("The licensed audio library remained unavailable (HTTP "+lastStatus+").");
 const data=await response.json();
 const results=Array.isArray(data.results)?data.results.filter(item=>item?.url&&/^https:\/\//i.test(item.url)&&item?.foreign_landing_url&&/^https:\/\//i.test(item.foreign_landing_url)&&item?.license_url&&REAL_AUDIO_LICENSES.has(String(item.license||"").toLowerCase())&&(!item.mimetype||String(item.mimetype).toLowerCase().startsWith("audio/"))):[];
 if(!results.length)throw new Error("No matching recording with an approved reusable licence was found for: "+query);
 return results.slice(0,4);
}
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(u),1500);}
export default function AudioProductionWorkspace({projectId,onProjectSaved,onOperationCompleted,onOperationFailed,execution}){
 const handledExecution=useRef("");
 const[type,setType]=useState("impact"),[duration,setDuration]=useState(3),[intensity,setIntensity]=useState(.7),[result,setResult]=useState(null),[url,setUrl]=useState(""),[tracks,setTracks]=useState([]),[mixResult,setMixResult]=useState(null),[mixUrl,setMixUrl]=useState(""),[mixBusy,setMixBusy]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[mixError,setMixError]=useState(""),[status,setStatus]=useState("");
 useEffect(()=>()=>{if(url)URL.revokeObjectURL(url);if(mixUrl)URL.revokeObjectURL(mixUrl);},[url,mixUrl]);
 const decodeTrack=async(file)=>{if(file.size>30*1024*1024)throw new Error(file.name+" exceeds the 30 MB per-file audio limit.");const AudioContextClass=window.AudioContext||window.webkitAudioContext;if(!AudioContextClass)throw new Error("This browser cannot decode audio files.");const context=new AudioContextClass();try{const buffer=await context.decodeAudioData(await file.arrayBuffer());if(buffer.duration>180)throw new Error(file.name+" is longer than the three-minute mix limit.");return{id:(globalThis.crypto?.randomUUID?.()||String(Date.now())+Math.random()),name:file.name,channels:Array.from({length:Math.min(2,buffer.numberOfChannels)},(_,index)=>new Float32Array(buffer.getChannelData(index))),sampleRate:buffer.sampleRate,memoryBytes:Array.from({length:Math.min(2,buffer.numberOfChannels)},(_,index)=>buffer.getChannelData(index).length*4).reduce((sum,value)=>sum+value,0),gain:1,pan:0,playbackRate:1,startSeconds:0,muted:false};}finally{await context.close().catch(()=>{});}};
 const addFiles=async(event)=>{setMixError("");const files=Array.from(event.target.files||[]);event.target.value="";if(!files.length)return;setMixBusy(true);try{const decoded=[];let memory=tracks.reduce((sum,track)=>sum+(track.memoryBytes||0),0);for(const file of files.slice(0,12-tracks.length)){const track=await decodeTrack(file);if(memory+track.memoryBytes>64*1024*1024)throw new Error("These tracks exceed the mobile-safe 64 MB decoded-audio limit.");memory+=track.memoryBytes;decoded.push(track);}setTracks(current=>[...current,...decoded]);setMixResult(null);setStatus(decoded.length+" audio track(s) added to the multitrack mixer.");}catch(e){setMixError(e.message||"Could not load these audio files.");}finally{setMixBusy(false);}};
 const addEffect=async()=>{if(!result){setMixError("Find and source a real sound first.");return;}setMixBusy(true);try{if(tracks.length>=12)throw new Error("NYX can mix up to 12 tracks at once.");const file=new File([result.blob],"nyx-"+type+".wav",{type:"audio/wav"});const track=await decodeTrack(file);const memory=tracks.reduce((sum,item)=>sum+(item.memoryBytes||0),0);if(memory+track.memoryBytes>64*1024*1024)throw new Error("These tracks exceed the mobile-safe 64 MB decoded-audio limit.");setTracks(current=>[...current,track]);setMixResult(null);setStatus("Sourced recording added to the multitrack mixer.");}catch(e){setMixError(e.message||"Could not add this effect.");}finally{setMixBusy(false);}};
 const renderMix=()=>{setMixError("");try{const mixed=mixAudioTracks(tracks);setMixResult(mixed);setMixUrl(URL.createObjectURL(mixed.blob));setStatus("Stereo mix rendered. Preview it, then export or save the WAV.");}catch(e){setMixError(e.message||"Audio mix failed.");}};
 const saveMix=async()=>{if(!mixResult||!projectId){setMixError("Render a mix and open a NYX project before saving.");return;}setBusy(true);setMixError("");try{const file=new File([mixResult.blob],"nyx-audio-mix.wav",{type:"audio/wav"});const asset=await saveProjectAsset({projectId,studioId:"audio",file,assetType:"audio",metadata:{deliverableType:"multitrack-stereo-mix-wav",trackCount:mixResult.trackCount,durationSeconds:mixResult.durationSeconds,sampleRate:mixResult.sampleRate,peak:mixResult.peakAfter,engine:"NYX offline multitrack mixer"}});await confirmStudioAssetHandoff(onProjectSaved, asset);setStatus("Stereo mix saved to NYX Project Files.");}catch(e){setMixError(e.message||"Could not save the mix.");}finally{setBusy(false);}};
 const createAuthenticRecording=async({layers,durationSeconds,brief="",executionId=null,productionRunId=null,operation="create_sound_effect",assetRole=""})=>{
  if(!projectId)throw new Error("Open a saved NYX project before creating and saving audio.");
  const uniqueLayers=[...new Set((layers||[]).map(item=>String(item).trim().toLowerCase()).filter(Boolean))].slice(0,8);
  if(!uniqueLayers.length)throw new Error("NYX needs at least one specific sound element to source.");
  const imported=[];
  const loaded=[];
  const searches=await Promise.all(uniqueLayers.map(async layer=>({layer,candidates:await searchRealAudio(audioLayerQuery(layer))})));
  const segments=[...String(brief||"").matchAll(/(\d{1,3})\s*[-–]\s*(\d{1,3})\s*(?:seconds?|secs?|s)\s*[:—-]\s*([^\n]+)/gi)];
  const layerResults=await Promise.all(searches.map(async ({layer,candidates})=>{
   const failures=[];
   for(const item of candidates){
    try{
     const saved=await importResearchMedia({projectId,studioId:"audio",mediaType:"audio",source:{url:item.foreign_landing_url,downloadUrl:item.url,title:item.title||layer,platform:item.provider||"Openverse",creator:item.creator||"Unknown creator",license:item.license,licenseUrl:item.license_url,attribution:item.attribution||item.title||layer,reuseStatus:"reuse-cleared"}});
     if(!saved?.id)throw new Error("Source import was not confirmed as saved.");
     const inventory=await listProjectAssets({projectId});
     const asset=inventory.find(entry=>entry.id===saved.id);
     if(!asset?.signedUrl)throw new Error("Saved source has no playable project URL.");
     const response=await fetch(asset.signedUrl,{signal:AbortSignal.timeout(30000)});
     if(!response.ok)throw new Error("Saved source readback failed (HTTP "+response.status+").");
     const blob=await response.blob();
     const file=new File([blob],asset.file_name||("nyx-"+layer+".audio"),{type:asset.mime_type||blob.type||"audio/mpeg"});
     const decoded=await decodeTrack(file);
     const targetRate=16000,source=decoded.channels[0],ratio=decoded.sampleRate/targetRate;
     const maxSeconds=Math.max(1,Math.min(180,Number(durationSeconds)||source.length/decoded.sampleRate));
     const segment=segments.find(match=>match[3].toLowerCase().includes(layer.toLowerCase()));
     const startSeconds=segment?Math.max(0,Number(segment[1])||0):0;
     const clipSeconds=segment?Math.max(1,(Number(segment[2])||maxSeconds)-startSeconds):maxSeconds;
     const outputFrames=Math.max(1,Math.min(Math.ceil(clipSeconds*targetRate),Math.floor(source.length/ratio)));
     const mono=new Float32Array(outputFrames);
     for(let i=0;i<outputFrames;i++){const pos=i*ratio,index=Math.floor(pos),fraction=pos-index;mono[i]=(source[index]||0)+((source[Math.min(index+1,source.length-1)]||0)-(source[index]||0))*fraction;}
     const track={...decoded,channels:[mono],sampleRate:targetRate,memoryBytes:mono.byteLength,sourceAssetId:saved.id,gain:Math.max(.05,Math.min(1,Number(intensity)||.7))/Math.sqrt(uniqueLayers.length),pan:0,startSeconds,sourceLayer:layer,fadeInSeconds:.45,fadeOutSeconds:.65};
     return {track,record:{layer,assetId:saved.id,sourceTitle:item.title||layer,creator:item.creator||"",license:item.license,licenseUrl:item.license_url,attribution:item.attribution||""}};
    }catch(error){failures.push(String(error?.message||error).slice(0,180));}
   }
   throw new Error("No playable licensed recording for "+layer+" after "+candidates.length+" candidates. "+failures.slice(0,3).join(" | "));
  }));
  for(const item of layerResults){loaded.push(item.track);imported.push(item.record);}
  const targetDuration=Math.max(1,Math.min(180,Number(durationSeconds)||30));
  loaded.push({id:"duration-anchor",name:"Timeline duration",channels:[new Float32Array(Math.ceil(targetDuration*16000))],sampleRate:16000,memoryBytes:Math.ceil(targetDuration*16000)*4,gain:0,pan:0,startSeconds:0,muted:false});
  const mixed=mixAudioTracks(loaded,{sampleRate:22050,normalize:true,peakLimit:Math.max(.2,Math.min(.98,Number(intensity)||.7)),maxDurationSeconds:targetDuration});
  const file=new File([mixed.blob],"nyx-authentic-sound-design.wav",{type:"audio/wav"});
  const asset=await saveProjectAsset({projectId,studioId:"audio",file,assetType:"audio",metadata:{deliverableType:"authentic-recording-sound-design-mix",durationSeconds:mixed.durationSeconds,sampleRate:mixed.sampleRate,sourceAssetIds:loaded.map(track=>track.sourceAssetId).filter(Boolean),sourceRecords:imported.map(({layer,sourceTitle,creator,license,licenseUrl,attribution})=>({layer,sourceTitle,creator,license,licenseUrl,attribution})),sourceKind:"authentic-licensed-recordings",renderMode:"recorded-source-mix",gameAudioRole:String(assetRole||""),createdFromChat:Boolean(executionId),productionRunId,studioExecutionId:executionId,studioOperation:operation}});
  const handoffAccepted=await confirmStudioAssetHandoff(onProjectSaved, asset,executionId);
  if(executionId&&handoffAccepted===false)throw new Error("The authentic recording was saved, but NYX rejected the production handoff.");
  const next={blob:mixed.blob,durationSeconds:mixed.durationSeconds,sampleRate:mixed.sampleRate,layers:uniqueLayers,sourceKind:"authentic-licensed-recordings"};
  setResult(next);setUrl(URL.createObjectURL(mixed.blob));setTracks(loaded);setMixResult(mixed);setMixUrl(URL.createObjectURL(mixed.blob));
  return {asset,mixed,layers:uniqueLayers};
 };
 const make=async()=>{setError("");setStatus("");setBusy(true);try{const created=await createAuthenticRecording({layers:[type],durationSeconds:duration,brief:type});setStatus("Real licensed recording sourced, mixed and saved to NYX Project Files.");}catch(e){setError(e.message||"NYX could not source authentic audio.");}finally{setBusy(false);}};
 useEffect(()=>{
  if(!execution?.id||execution.studioId!=="audio"||handledExecution.current===execution.id)return;
  const op=(execution.plan?.operations||[]).find(item=>item.studioId==="audio"&&["create_sound_effect","mix_audio"].includes(item.operation));
  if(!op)return;
  const p=op.parameters||{};
  if(op.operation==="mix_audio"&&!projectId){const reason="Audio mixing needs a saved NYX project with source audio files.";setMixError(reason);handledExecution.current=execution.id;onOperationFailed?.({studioId:"audio",operation:op.operation,error:reason});return;}
  handledExecution.current=execution.id;
  if(op.operation==="mix_audio"){
   (async()=>{
    setMixBusy(true);setMixError("");setStatus("Audio Studio is loading the assigned project tracks…");
    try{
     const inventory=await listProjectAssets({projectId});
     const rawRequestedIds=Array.isArray(p.assetIds)?p.assetIds.filter(id=>typeof id==="string"&&id.trim()):[];
     const requestedIds=new Set(rawRequestedIds);
     const sameRunAssets=execution.productionRunId
      ? inventory.filter(asset=>asset.metadata?.productionRunId===execution.productionRunId)
      : [];
     // Explicit IDs remain authoritative. If the planner omitted them, infer
     // only handoff-ready audio created by this exact production run; never
     // pull an unrelated older recording from the wider project library.
     const assignedAssets=requestedIds.size
      ? inventory.filter(asset=>requestedIds.has(asset.id))
      : selectAudioMixSourceAssets(sameRunAssets);
     if(rawRequestedIds.length&&!requestedIds.size)throw new Error("Audio mix contains invalid source-audio IDs. No unrelated project audio was selected.");
     if(requestedIds.size&&assignedAssets.length!==requestedIds.size)throw new Error("One or more explicitly assigned source-audio files are missing from this project. Audio Studio stopped rather than substituting unrelated files.");
     const sourceAssets=assignedAssets.filter(asset=>asset.asset_type==="audio"&&asset.signedUrl&&asset.metadata?.deliverableType!=="multitrack-stereo-mix-wav").slice(0,12);
     if(!sourceAssets.length)throw new Error("No usable source-audio files were found for this mix. Save or import audio into this project, or generate audio in the current production run first.");
     if(requestedIds.size&&sourceAssets.length!==requestedIds.size)throw new Error("One or more assigned source-audio files are missing or unavailable. Audio Studio stopped rather than substituting unrelated files.");
     const settings=Array.isArray(p.trackSettings)?p.trackSettings:[];
     const loaded=[];
     for(const asset of sourceAssets){
      const response=await fetch(asset.signedUrl,{signal:AbortSignal.timeout(90000)});
      if(!response.ok)throw new Error("NYX could not download the saved audio track "+(asset.file_name||asset.id)+".");
      const blob=await response.blob();
      const file=new File([blob],asset.file_name||"nyx-project-audio",{type:asset.mime_type||blob.type||"audio/wav"});
      const decoded=await decodeTrack(file);
      const loadedBytes=loaded.reduce((sum,track)=>sum+(track.memoryBytes||0),0);
      if(loadedBytes+decoded.memoryBytes>64*1024*1024)throw new Error("The assigned project tracks exceed the mobile-safe 64 MB decoded-audio limit. Mix fewer or shorter tracks.");
      const trackSettings=settings.find(item=>item.assetId===asset.id)||{};
      const settingNumber=(key,fallback)=>trackSettings[key]!==undefined&&trackSettings[key]!==null&&Number.isFinite(Number(trackSettings[key]))?Number(trackSettings[key]):fallback;
      loaded.push({...decoded,sourceAssetId:asset.id,gain:settingNumber("gain",1),pan:settingNumber("pan",0),playbackRate:settingNumber("playbackRate",1),startSeconds:settingNumber("startSeconds",0),muted:trackSettings.muted===true});
     }
     const mixed=mixAudioTracks(loaded,{normalize:p.normalize!==false,maxDurationSeconds:180});
     setTracks(loaded);setMixResult(mixed);setMixUrl(URL.createObjectURL(mixed.blob));
     const file=new File([mixed.blob],"nyx-audio-mix.wav",{type:"audio/wav"});
     const asset=await saveProjectAsset({projectId,studioId:"audio",file,assetType:"audio",metadata:{deliverableType:"multitrack-stereo-mix-wav",trackCount:mixed.trackCount,durationSeconds:mixed.durationSeconds,sampleRate:mixed.sampleRate,peak:mixed.peakAfter,sourceAssetIds:loaded.map(track=>track.sourceAssetId),engine:"NYX offline multitrack mixer",createdFromChat:true,productionRunId:execution.productionRunId||null,studioExecutionId:execution.id,studioOperation:op.operation}});
     await confirmStudioAssetHandoff(onProjectSaved, asset,execution.id);setStatus("Audio Studio mixed "+loaded.length+" assigned project track(s), rendered stereo WAV and saved the result to Project Files.");onOperationCompleted?.({studioId:"audio",operation:op.operation,executionId:execution.id});
    }catch(err){setMixError(err.message||"NYX could not complete the requested audio mix.");setStatus("");onOperationFailed?.({studioId:"audio",operation:op.operation,error:err.message||"Audio mix failed."});}
    finally{setMixBusy(false);}
   })();
   return;
  }
  const nextType=AUDIO_CHOICES.some(item=>item.id===p.type)?p.type:"impact",nextDuration=Number(p.durationSeconds??p.duration??p.duration_sec)||3;
  setType(nextType);setDuration(nextDuration);setBusy(true);setError("");setStatus("Audio Studio is searching for genuine recordings with reusable licences…");
  (async()=>{
   try{
    const layerInput=Array.isArray(p.layers)?p.layers:Array.isArray(p.effectsList)?p.effectsList:Array.isArray(p.effects)?p.effects:[];
    const requestedLayers=layerInput.map(item=>typeof item==="string"?item:item?.name||item?.id).filter(Boolean);
    const queryText=[p.query,p.brief,p.prompt,p.originalRequest].filter(value=>typeof value==="string").join(" ");
    const queryLayers=["birds","wind","leaves","rustle","laughter","crystal","guitar","lion","owl","elephant","insects","water","ocean","rain","thunder","piano","strings","flute","brass","fire","traffic","engine","crowd","footsteps","percussion"].filter(layer=>new RegExp("\\b"+layer+"\\b","i").test(queryText)).map(layer=>layer==="rustle"?"leaves":layer);
    const layers=requestedLayers.length?requestedLayers:[...new Set(queryLayers)].length?[...new Set(queryLayers)]:[nextType];
    if((p.musicalTone===true||p.includeMusicalTone===true)&&!layers.some(layer=>/^(guitar|piano|strings|brass|flute|bass|drums)$/i.test(layer)))layers.push("piano");
    if(!layers.length&&p.mood&&p.mood!=="neutral")layers.push(String(p.mood)+" ambience");
    const assetRequests=Array.isArray(p.assetRequests)?p.assetRequests.filter(item=>item&&typeof item==="object").slice(0,8):[];
    if(assetRequests.length){
     const createdAssets=[];
     for(const request of assetRequests){
      const requestLayers=Array.isArray(request.layers)?request.layers:[request.layer||request.query].filter(Boolean);
      const created=await createAuthenticRecording({
       layers:requestLayers,
       durationSeconds:Number(request.durationSeconds)||nextDuration,
       brief:String(request.brief||execution.message||""),
       executionId:execution.id,
       productionRunId:execution.productionRunId||null,
       operation:op.operation,
       assetRole:String(request.assetRole||"")
      });
      createdAssets.push(created.asset.id);
     }
     setStatus("Audio Studio saved "+createdAssets.length+" separate, verified WAV handoffs from NYX's sound requests.");
     onOperationCompleted?.({studioId:"audio",operation:op.operation,executionId:execution.id,assetIds:createdAssets});
    }else{
     const created=await createAuthenticRecording({layers,durationSeconds:nextDuration,brief:execution.message||"",executionId:execution.id,productionRunId:execution.productionRunId||null,operation:op.operation,assetRole:String(p.assetRole||"")});
     setStatus("Audio Studio saved a playable WAV mixed from "+created.layers.length+" authentic licensed recording(s).");
     onOperationCompleted?.({studioId:"audio",operation:op.operation,executionId:execution.id,assetIds:[created.asset.id]});
    }
   }catch(err){setError(err.message||"Authentic audio production failed.");setStatus("");onOperationFailed?.({studioId:"audio",operation:op.operation,error:err.message||"Authentic audio production failed."});}
   finally{setBusy(false);}
  })();
 },[execution,projectId,onProjectSaved,onOperationCompleted]);
 const save=async()=>{if(!result||!projectId){setError("Find and source a real sound first and open a NYX project.");return;}setBusy(true);setError("");try{const file=new File([result.blob],"nyx-authentic-sound-design.wav",{type:"audio/wav"});const asset=await saveProjectAsset({projectId,studioId:"audio",file,assetType:"audio",metadata:{deliverableType:"authentic-recording-sound-design-mix",effect:type,durationSeconds:result.durationSeconds,sampleRate:result.sampleRate,sourceKind:result.sourceKind||"authentic-licensed-recordings",sourceAssetIds:tracks.map(track=>track.sourceAssetId).filter(Boolean)}});await confirmStudioAssetHandoff(onProjectSaved, asset);setStatus("Audio saved to NYX Project Files.");}catch(e){setError(e.message||"Could not save the sound effect.");}finally{setBusy(false);}};
 return <section className="nyx-audio-workspace" aria-label="Audio production workspace"><style>{`
 .nyx-audio-workspace{margin:10px 12px 12px;padding:13px;border:1px solid #49365f;border-radius:13px;background:#120d1a;color:#eee6f7}.nyx-audio-workspace h2{margin:0 0 5px;font-size:15px}.nyx-audio-workspace p{margin:0 0 11px;color:#aa9ab9;font-size:11px;line-height:1.5}
 .nyx-audio-workspace label{display:block;margin:9px 0 5px;color:#cbb9db;font-size:10px}.nyx-audio-workspace input,.nyx-audio-workspace select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #49365f;border-radius:8px;background:#0b0712;color:white;font:inherit;font-size:12px}
 .nyx-audio-workspace button{margin:9px 7px 0 0;border:1px solid #60447a;border-radius:8px;padding:9px 11px;background:#241832;color:#eee1ff;font-size:11px}.nyx-audio-workspace button.primary{background:#7137a5;border-color:#9b63c8}.nyx-audio-workspace button:disabled{opacity:.5}.nyx-audio-workspace audio{width:100%;margin-top:10px}
 .nyx-audio-status{margin-top:9px;color:#b9edc9;font-size:11px}.nyx-audio-error{margin-top:9px;color:#ffb4c5;font-size:11px}.nyx-audio-mixer{margin:12px 0;padding:11px;border:1px solid #49365f;border-radius:10px;background:#0e0915}.nyx-audio-track{padding:9px 0;border-top:1px solid #382a47}.nyx-audio-track-head{display:flex;justify-content:space-between;gap:8px;align-items:center;overflow-wrap:anywhere}.nyx-audio-track-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}.nyx-audio-mixer label{font-size:10px}.nyx-audio-mixer input[type=range]{padding:0}.nyx-audio-mixer input[type=checkbox]{width:auto}
 `}</style><h2>Audio production</h2><p>Source real recorded ambience, animals, instruments and effects; mix verified reusable recordings into playable WAV files. NYX never substitutes synthetic tones for real-world recordings.</p>
 <div className="nyx-audio-mixer"><strong>Multitrack mixer</strong><p>Load up to 12 tracks (30 MB per file, three minutes per track, 64 MB decoded total), balance levels, pan, mute, offset and change playback speed, then render a stereo WAV mix. Source files remain unchanged.</p>
 <label htmlFor="nyx-audio-files">Add audio tracks</label><input id="nyx-audio-files" type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac" multiple onChange={addFiles} disabled={mixBusy||tracks.length>=24}/>
 {tracks.map(track=><div key={track.id} className="nyx-audio-track"><div className="nyx-audio-track-head"><strong>{track.name}</strong><button type="button" onClick={()=>{setTracks(items=>items.filter(item=>item.id!==track.id));setMixResult(null);}}>Remove</button></div>
 <label>Level · {Math.round(track.gain*100)}%</label><input type="range" min="0" max="2" step=".05" value={track.gain} onChange={e=>{const value=Number(e.target.value);setTracks(items=>items.map(item=>item.id===track.id?{...item,gain:value}:item));setMixResult(null);}}/>
 <div className="nyx-audio-track-grid"><div><label>Pan · {Math.round(track.pan*100)}</label><input type="range" min="-1" max="1" step=".05" value={track.pan} onChange={e=>{const value=Number(e.target.value);setTracks(items=>items.map(item=>item.id===track.id?{...item,pan:value}:item));setMixResult(null);}}/></div><div><label>Speed · {track.playbackRate.toFixed(2)}×</label><input type="range" min=".5" max="2" step=".05" value={track.playbackRate} onChange={e=>{const value=Number(e.target.value);setTracks(items=>items.map(item=>item.id===track.id?{...item,playbackRate:value}:item));setMixResult(null);}}/></div><div><label>Start · {track.startSeconds.toFixed(2)}s</label><input type="range" min="0" max="60" step=".25" value={track.startSeconds} onChange={e=>{const value=Number(e.target.value);setTracks(items=>items.map(item=>item.id===track.id?{...item,startSeconds:value}:item));setMixResult(null);}}/></div></div>
 <label><input type="checkbox" checked={track.muted} onChange={e=>{const value=e.target.checked;setTracks(items=>items.map(item=>item.id===track.id?{...item,muted:value}:item));setMixResult(null);}}/> Mute track</label></div>)}
 <button type="button" className="primary" disabled={mixBusy||!tracks.length} onClick={renderMix}>Render stereo mix</button>
 {mixResult&&<><audio controls src={mixUrl}/><p>{mixResult.trackCount} tracks · {mixResult.durationSeconds.toFixed(1)} seconds · {mixResult.sampleRate} Hz · peak {mixResult.peakAfter.toFixed(2)}</p><button type="button" onClick={()=>download(mixResult.blob,"nyx-audio-mix.wav")}>Download mix WAV</button><button type="button" className="primary" disabled={busy} onClick={saveMix}>{busy?"Saving…":"Save mix in NYX"}</button></>}
 {mixError&&<div className="nyx-audio-error" role="alert">{mixError}</div>}</div>
 <label htmlFor="nyx-audio-effect">Sound type</label><select id="nyx-audio-effect" value={type} onChange={e=>setType(e.target.value)}>{AUDIO_CHOICES.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select>
 <label htmlFor="nyx-audio-duration">Duration · {duration}s</label><input id="nyx-audio-duration" type="range" min="0.5" max="12" step="0.5" value={duration} onChange={e=>setDuration(Number(e.target.value))}/>
 <label htmlFor="nyx-audio-intensity">Intensity · {Math.round(intensity*100)}%</label><input id="nyx-audio-intensity" type="range" min="0.1" max="1" step="0.05" value={intensity} onChange={e=>setIntensity(Number(e.target.value))}/>
 <button type="button" className="primary" onClick={make} disabled={busy}>Find and mix real sound</button>
 {result&&<><audio controls src={url}/><button type="button" onClick={addEffect} disabled={mixBusy}>Add effect to mix</button><button type="button" onClick={()=>download(result.blob,"nyx-"+type+".wav")}>Download WAV</button><button type="button" className="primary" disabled={busy} onClick={save}>{busy?"Saving…":"Save in NYX"}</button></>}
 {error&&<div className="nyx-audio-error" role="alert">{error}</div>}{status&&<div className="nyx-audio-status" role="status">{status}</div>}
 </section>;
}
