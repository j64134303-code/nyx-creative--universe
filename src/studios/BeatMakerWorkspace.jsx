import React, { useEffect, useRef, useState } from "react";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";
import { saveProjectAsset, verifyProjectAudioAsset, verifyImportedMusicAudioAsset } from "./ProjectAssets";
import { BEAT_GENRES, CHORD_PROGRESSIONS, MUSIC_MOODS, getBeatPattern, generateArrangement, generateBeat } from "./BeatMakerEngine";
import { MASTERING_PRESETS } from "./AudioStudioEngine.js";
import { createMusicTimingPlan } from "./MusicCompositionEngine.js";

async function assertGeneratedWav(blob,label){
 if(!(blob instanceof Blob)||blob.size<=44)throw new Error("The "+label+" export is empty or too small to be a WAV file.");
 const header=new Uint8Array(await blob.slice(0,44).arrayBuffer());
 const ascii=bytes=>String.fromCharCode(...bytes);
 if(header.length<44||ascii(header.subarray(0,4))!=="RIFF"||ascii(header.subarray(8,12))!=="WAVE"||new DataView(header.buffer,header.byteOffset,header.byteLength).getUint16(22,true)!==2)throw new Error("The "+label+" export is not a valid stereo WAV file.");
}
function download(blob,name){
 const url=URL.createObjectURL(blob),link=document.createElement("a");
 link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();
 window.setTimeout(()=>URL.revokeObjectURL(url),1500);
}
export default function BeatMakerWorkspace({projectId,onProjectSaved,onOperationCompleted,onOperationFailed,execution}){
 const handledExecution=useRef("");
 const [genre,setGenre]=useState("hip-hop"),[bpm,setBpm]=useState(100),[bars,setBars]=useState(4),[swing,setSwing]=useState(0),[key,setKey]=useState("C"),[scale,setScale]=useState("minor"),[kit,setKit]=useState("studio"),[humanize,setHumanize]=useState(.08),[variation,setVariation]=useState(true),[mood,setMood]=useState("emotional"),[progression,setProgression]=useState("emotional"),[patterns,setPatterns]=useState(()=>getBeatPattern("hip-hop")),[mastering,setMastering]=useState("clean"),[sampleKit,setSampleKit]=useState({}),[trackMix,setTrackMix]=useState({rhythm:{gain:.88,pan:0},bass:{gain:1,pan:0},chords:{gain:1,pan:-.28},melody:{gain:1,pan:.28}});
 const [beat,setBeat]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState("");
 const [audioUrl,setAudioUrl]=useState(""),[importFile,setImportFile]=useState(null),[importedSong,setImportedSong]=useState(null);
 const [autoTiming,setAutoTiming]=useState(true),[targetMinutes,setTargetMinutes]=useState(2);
 useEffect(()=>()=>{if(audioUrl)URL.revokeObjectURL(audioUrl);},[audioUrl]);
 const make=(asArrangement=false)=>{setError("");setStatus("");try{const timing=createMusicTimingPlan({genre,mood,targetMinutes,requestedBpm:autoTiming?undefined:bpm,autoTempo:autoTiming});const nextBpm=timing.bpm;const nextBars=autoTiming?timing.bars:bars;setBpm(nextBpm);setBars(nextBars);const result=asArrangement?generateArrangement({genre,bpm:nextBpm,bars:nextBars,swing,key,scale,kit,humanize,variation,mood,progression,patterns,mastering,sampleKit,trackMix}):generateBeat({genre,bpm:nextBpm,bars:nextBars,swing,kit,humanize,variation,patterns,mastering,sampleKit});setBeat({...result,timingPlan:createMusicTimingPlan({genre,mood,targetMinutes,requestedBpm:nextBpm,autoTempo:false})});setAudioUrl(URL.createObjectURL(result.blob));setStatus(asArrangement?"Instrumental arrangement rendered with automatic timing and separate stems. Preview, download or save it.":"Beat generated. Preview or download the WAV.");}catch(err){setError(err.message||"Music generation failed.");}};
 useEffect(()=>{
  if(!execution?.id||execution.studioId!=="music"||handledExecution.current===execution.id)return;
  const op=(execution.plan?.operations||[]).find(item=>item.studioId==="music"&&item.operation==="create_beat");
  if(!op)return;
  handledExecution.current=execution.id;
  const p=op.parameters||{};
  const wantsArrangement=p.arrangement===true||p.mode==="instrumental_arrangement";
  const nextGenre=BEAT_GENRES.includes(String(p.genre||"").toLowerCase())?String(p.genre).toLowerCase():"hip-hop";
  const timing=createMusicTimingPlan({genre:nextGenre,mood:p.mood||"emotional",durationSeconds:Number(p.durationSeconds)||undefined,targetMinutes:Number(p.durationMinutes)||2,requestedBpm:Number(p.bpm)||undefined,autoTempo:p.autoTempo!==false});
  const next={genre:nextGenre,bpm:Number(p.bpm)||timing.bpm,bars:Number(p.bars)||timing.bars,swing:Number(p.swing)||0,key:["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"].includes(p.key)?p.key:"C",scale:["major","minor","pentatonic"].includes(p.scale)?p.scale:"minor",mood:MUSIC_MOODS.includes(p.mood)?p.mood:"emotional",progression:Object.prototype.hasOwnProperty.call(CHORD_PROGRESSIONS,p.progression)?p.progression:"emotional",patterns:p.patterns&&typeof p.patterns==="object"?p.patterns:getBeatPattern(String(p.genre||"hip-hop").toLowerCase()),mastering:Object.prototype.hasOwnProperty.call(MASTERING_PRESETS,p.mastering)?p.mastering:"clean",sampleKit,kit:["studio","808","lofi"].includes(p.kit)?p.kit:"studio",humanize:Math.max(0,Math.min(.2,Number(p.humanize??.08))),variation:p.variation!==false,trackMix};
  setGenre(next.genre);setBpm(next.bpm);setBars(next.bars);setAutoTiming(p.autoTempo!==false);setTargetMinutes(Number(p.durationMinutes)||3);setSwing(next.swing);setKey(next.key);setScale(next.scale);setKit(next.kit);setHumanize(next.humanize);setVariation(next.variation);setMood(next.mood);setProgression(next.progression);setPatterns(next.patterns);setMastering(next.mastering);setTrackMix(next.trackMix);
  try{
   const result=wantsArrangement?generateArrangement({...next,patterns:next.patterns}):generateBeat({...next,patterns:next.patterns});setBeat(result);setAudioUrl(URL.createObjectURL(result.blob));setStatus(result.arrangement?"Your chat instruction generated an instrumental arrangement. Saving its mix and stems to NYX…":"Your chat instruction generated a beat. Saving it to NYX…");
   if(projectId){
    setBusy(true);
    const file=new File([result.blob],"nyx-"+next.genre+"-"+result.bpm+"bpm"+(result.arrangement?"-arrangement":"")+".wav",{type:"audio/wav"});
    (async()=>{
     if(!result.arrangement)throw new Error("The chat production request requires a complete multi-stem instrumental arrangement.");
     const expectedStemIds=["rhythm","bass","chords","melody"];
     const actualStemIds=(result.stems||[]).map(stem=>stem.id);
     if(actualStemIds.length!==expectedStemIds.length||expectedStemIds.some(id=>!actualStemIds.includes(id)))throw new Error("NYX did not generate the complete drums, bass, chords and melody stem set.");
     await assertGeneratedWav(result.blob,"stereo mix");
     for(const stem of result.stems)await assertGeneratedWav(stem.blob,stem.label);
     const mixAsset=await saveProjectAsset({projectId,studioId:"music",file,assetType:"audio",metadata:{deliverableType:"instrumental-arrangement-mix-wav",...next,bpm:result.bpm,bars:result.bars,sampleRate:result.sampleRate,durationSeconds:result.durationSeconds,engine:"NYX enhanced stereo multi-stem composition engine",channels:2,mood:result.mood,progression:result.progression,mastering:result.mastering,createdFromChat:true,productionRunId:execution.productionRunId||null,studioExecutionId:execution.id,studioOperation:op.operation}});
     const stemAssets=await Promise.all(result.stems.map(stem=>{
      const stemFile=new File([stem.blob],"nyx-"+next.genre+"-"+result.bpm+"bpm-"+stem.id+".wav",{type:"audio/wav"});
      return saveProjectAsset({projectId,studioId:"music",file:stemFile,assetType:"audio",metadata:{deliverableType:"instrumental-arrangement-stem",stemId:stem.id,stemName:stem.label,genre:next.genre,bpm:result.bpm,bars:result.bars,key:result.key,scale:result.scale,channels:2,customSampleLayers:result.customSampleLayers,trackMix:result.trackMix,createdFromChat:true,productionRunId:execution.productionRunId||null,studioExecutionId:execution.id,studioOperation:op.operation}});
     }));
     const verifiedAssets=[];
     for(const savedAsset of [mixAsset,...stemAssets]){
      await confirmStudioAssetHandoff(onProjectSaved,savedAsset,execution.id);
      const verified=await verifyProjectAudioAsset(savedAsset);
      const registered=await confirmStudioAssetHandoff(onProjectSaved,verified,execution.id);
      verifiedAssets.push(registered);
     }
     const verifiedStemIds=verifiedAssets.filter(asset=>asset.metadata?.deliverableType==="instrumental-arrangement-stem").map(asset=>asset.metadata?.stemId);
     if(verifiedAssets.length!==5||!verifiedAssets.some(asset=>asset.metadata?.deliverableType==="instrumental-arrangement-mix-wav")||expectedStemIds.some(id=>!verifiedStemIds.includes(id))||verifiedAssets.some(asset=>asset.metadata?.playbackVerified!==true||!asset.signedUrl))throw new Error("NYX could not verify all five stored WAV files. The Music job will not be marked complete.");
     setStatus("Stereo mix and all four stems saved and verified in NYX Project Files.");
     onOperationCompleted?.({studioId:"music",operation:op.operation,executionId:execution.id,verifiedAudioExportSet:true,verifiedAssetIds:verifiedAssets.map(asset=>asset.id)});
    })().catch(err=>{setError(err.message||"Music generated but could not be saved and verified completely.");onOperationFailed?.({studioId:"music",operation:op.operation,error:err.message||"Music save or verification failed."});}).finally(()=>setBusy(false));
   }else {const reason="No project is available to save the generated music.";setStatus(reason);onOperationFailed?.({studioId:"music",operation:op.operation,error:reason});}
  }catch(err){setError(err.message||"Beat generation failed.");onOperationFailed?.({studioId:"music",operation:op.operation,error:err.message||"Beat generation failed."});}
 },[execution,projectId,onProjectSaved,onOperationCompleted,onOperationFailed,sampleKit,trackMix]);
 const togglePatternStep=(layer,step)=>setPatterns(current=>({...current,[layer]:current[layer].map((active,index)=>index===step?!active:active)}));
 const loadDrumSample=async(layer,file)=>{
  if(!file)return;
  if(file.size>12*1024*1024){setError("Each imported drum sample must be 12 MB or smaller.");return;}
  const AudioContextClass=window.AudioContext||window.webkitAudioContext;
  if(!AudioContextClass){setError("This browser does not support local audio sample decoding.");return;}
  const context=new AudioContextClass();
  try{
   const decoded=await context.decodeAudioData(await file.arrayBuffer());
   const frames=Math.min(decoded.length,Math.floor(decoded.sampleRate*4));
   const mono=new Float32Array(frames),channels=Math.max(1,decoded.numberOfChannels);
   for(let channel=0;channel<channels;channel++){
    const data=decoded.getChannelData(channel);
    for(let frame=0;frame<frames;frame++)mono[frame]+=data[frame]/channels;
   }
   setSampleKit(current=>({...current,[layer]:{samples:mono,sampleRate:decoded.sampleRate,name:file.name}}));
   setStatus("Imported "+layer+" sample loaded. New renders will use this recording.");
   setError("");
  }catch(err){setError("Could not decode that "+layer+" sample: "+(err.message||"unsupported audio file"));}
  finally{await context.close().catch(()=>{});}
 };
 const clearDrumSample=layer=>setSampleKit(current=>{const next={...current};delete next[layer];return next;});
 const updateTrackMix=(track,field,value)=>setTrackMix(current=>({...current,[track]:{...current[track],[field]:Number(value)}}));
 const importFinishedSong=async()=>{
  setError("");setStatus("");
  if(!projectId){setError("Open or create a NYX project before importing a finished song.");return;}
  if(!importFile){setError("Choose a finished audio file first.");return;}
  if(!String(importFile.type||"").toLowerCase().startsWith("audio/")){setError("Choose a supported audio file such as WAV or MP3.");return;}
  setBusy(true);
  try{
   const asset=await saveProjectAsset({projectId,studioId:"music",file:importFile,assetType:"audio",metadata:{deliverableType:"imported-full-song-audio",sourceProvider:"external-audio-import",originalFilePreserved:true,importedIntoNyx:true}});
   await confirmStudioAssetHandoff(onProjectSaved,asset);
   const verified=await verifyImportedMusicAudioAsset(asset);
   const registered=await confirmStudioAssetHandoff(onProjectSaved,verified);
   if(registered.metadata?.playbackVerified!==true||!registered.signedUrl)throw new Error("The imported song was saved but NYX could not verify playback.");
   setImportedSong({name:registered.file_name||importFile.name,url:registered.signedUrl,durationSeconds:registered.durationSeconds||registered.metadata?.playbackDurationSeconds});
   setStatus("Finished song imported, saved in NYX Project Files and browser-playback verified.");
   setImportFile(null);
  }catch(err){setError(err.message||"NYX could not import and verify this finished song.");}
  finally{setBusy(false);}
 };
 const save=async()=>{
  setError("");setStatus("");
  if(!beat){setError("Generate a beat before saving.");return;}
  if(!projectId){setError("Send a message in this studio first so NYX can create your project.");return;}
  setBusy(true);
  try{
   const file=new File([beat.blob],"nyx-"+genre+"-"+bpm+"bpm"+(beat.arrangement?"-arrangement":"")+".wav",{type:"audio/wav"});
   await assertGeneratedWav(beat.blob,"mix");
   for(const stem of beat.stems||[])await assertGeneratedWav(stem.blob,stem.label);
   const asset=await saveProjectAsset({projectId,studioId:"music",file,assetType:"audio",metadata:{deliverableType:beat.arrangement?"instrumental-arrangement-mix-wav":"generated-beat-wav",genre,bpm:beat.bpm,bars:beat.bars,swing,key:beat.key||key,scale:beat.scale||scale,kit:beat.kit||kit,humanize:beat.humanize??humanize,variation:beat.variation!==false,sampleRate:beat.sampleRate,durationSeconds:beat.durationSeconds,engine:beat.arrangement?"NYX enhanced stereo multi-stem composition engine":"NYX enhanced stereo beat engine",channels:beat.channels||2,mood:beat.mood||mood,progression:beat.progression||progression,mastering:beat.mastering||mastering,customSampleLayers:beat.customSampleLayers||[],trackMix:beat.trackMix||trackMix}});
   const savedAssets=[asset];
   if(beat.stems?.length){const stemAssets=await Promise.all(beat.stems.map(stem=>{const stemFile=new File([stem.blob],"nyx-"+genre+"-"+beat.bpm+"bpm-"+stem.id+".wav",{type:"audio/wav"});return saveProjectAsset({projectId,studioId:"music",file:stemFile,assetType:"audio",metadata:{deliverableType:"instrumental-arrangement-stem",stemId:stem.id,stemName:stem.label,genre,bpm:beat.bpm,bars:beat.bars,key:beat.key,scale:beat.scale,channels:2,mood:beat.mood,progression:beat.progression}});}));
    savedAssets.push(...stemAssets);
   }
   const verifiedAssets=[];
   for(const savedAsset of savedAssets){
    await confirmStudioAssetHandoff(onProjectSaved,savedAsset);
    const verified=await verifyProjectAudioAsset(savedAsset);
    verifiedAssets.push(await confirmStudioAssetHandoff(onProjectSaved,verified));
   }
   if(verifiedAssets.length!==(beat.stems?.length||0)+1||verifiedAssets.some(item=>item.metadata?.playbackVerified!==true||item.metadata?.channels!==2))throw new Error("NYX saved the audio, but could not verify every stereo WAV export.");
   setStatus(beat.arrangement?"Stereo mix and all stems saved and playback-verified in NYX Project Files.":"Stereo beat saved and playback-verified in NYX Project Files.");
  }catch(err){setError(err.message||"NYX could not save this beat.");}
  finally{setBusy(false);}
 };
 return <section className="nyx-beat-workspace" aria-label="Beat maker">
  <style>{`
   .nyx-beat-workspace{margin:10px 12px 12px;padding:13px;border:1px solid #49365f;border-radius:13px;background:#120d1a;color:#eee6f7}
   .nyx-beat-workspace h2{margin:0 0 5px;font-size:15px}.nyx-beat-workspace p{margin:0 0 11px;color:#aa9ab9;font-size:11px;line-height:1.5}
   .nyx-beat-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px}.nyx-beat-workspace label{display:block;margin-bottom:5px;color:#cbb9db;font-size:10px}
   .nyx-beat-workspace input,.nyx-beat-workspace select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #49365f;border-radius:8px;background:#0b0712;color:white;font:inherit;font-size:12px}
   .nyx-beat-workspace button{margin:9px 7px 0 0;border:1px solid #60447a;border-radius:8px;padding:9px 11px;background:#241832;color:#eee1ff;font-size:11px}
   .nyx-beat-workspace button.primary{background:#7137a5;border-color:#9b63c8}.nyx-beat-workspace audio{width:100%;margin-top:10px}
   .nyx-sample-library{margin-top:12px;padding:10px;border:1px solid #49365f;border-radius:10px;background:#0d0914}.nyx-sample-library strong{font-size:11px}.nyx-sample-slot{display:grid;grid-template-columns:58px 1fr;gap:6px;align-items:center;margin-top:8px}.nyx-sample-slot label{margin:0!important}.nyx-sample-slot input{min-width:0;padding:6px;font-size:9px}.nyx-sample-slot span{grid-column:2;color:#aa9ab9;font-size:9px;overflow-wrap:anywhere}.nyx-sample-slot button{grid-column:2;justify-self:start;margin:0;padding:4px 7px;font-size:9px}.nyx-track-mixer{margin-top:12px;padding:10px;border:1px solid #49365f;border-radius:10px;background:#0d0914}.nyx-track-mixer strong{font-size:11px}.nyx-mix-channel{display:grid;grid-template-columns:90px 1fr 1fr;gap:8px;align-items:center;margin-top:9px}.nyx-mix-channel>span{font-size:10px;color:#e4d5f2}.nyx-mix-channel label{font-size:9px;margin:0!important}.nyx-mix-channel input{padding:0!important;margin-top:5px}.nyx-step-sequencer{margin-top:13px;padding:10px;border:1px solid #49365f;border-radius:10px;background:#0d0914}.nyx-step-sequencer strong{display:block;font-size:11px;margin-bottom:8px}.nyx-step-row{display:grid;grid-template-columns:48px 1fr;gap:7px;align-items:center;margin:7px 0}.nyx-step-row>label{margin:0!important;text-transform:capitalize}.nyx-step-grid{display:grid;grid-template-columns:repeat(16,minmax(0,1fr));gap:3px}.nyx-step-grid button{min-width:0;margin:0;padding:6px 0;border-radius:4px;font-size:8px;background:#1a1422}.nyx-step-grid button.active{background:#8544b6;border-color:#c18de4;color:#fff}.nyx-step-sequencer small{display:block;color:#aa9ab9;font-size:9px;margin-top:7px}
   .nyx-beat-status{margin-top:9px;color:#b9edc9;font-size:11px}.nyx-beat-error{margin-top:9px;color:#ffb4c5;font-size:11px}
   @media(max-width:390px){.nyx-beat-grid{grid-template-columns:1fr}}
  `}</style>
  <h2>Music production</h2>
  <p>Build beats with selectable drum character, humanized timing and evolving fills. Compose instrumentals with mood, chord progression, key, scale and four independently downloadable stereo stems, with selectable mastering treatments.</p>
  <div className="nyx-sample-library">
   <strong>Import a finished song</strong>
   <p>Bring in a Suno export or another audio file. NYX saves the original file to this project's Project Files and checks that the stored copy plays. WAV and MP3 support depends on your browser.</p>
   <input aria-label="Choose finished song audio file" type="file" accept="audio/*" onChange={event=>setImportFile(event.target.files?.[0]||null)}/>
   <button type="button" className="primary" disabled={busy||!importFile} onClick={importFinishedSong}>{busy?"Saving…":"Import and verify song"}</button>
   {importedSong&&<div><strong>{importedSong.name}</strong><audio controls preload="metadata" src={importedSong.url}/></div>}
  </div>
  <div className="nyx-beat-grid">
   <div><label htmlFor="nyx-music-auto-timing">Automatic tempo & song timing</label><input id="nyx-music-auto-timing" type="checkbox" checked={autoTiming} onChange={e=>setAutoTiming(e.target.checked)}/></div>
   <div><label htmlFor="nyx-music-target-minutes">Target song length · minutes</label><select id="nyx-music-target-minutes" value={targetMinutes} onChange={e=>setTargetMinutes(Number(e.target.value))}><option value="0.5">30 seconds</option><option value="1">1 minute</option><option value="1.5">1 minute 30 seconds</option><option value="2">2 minutes</option><option value="3">3 minutes (current renderer limit)</option></select></div>
   <div><label htmlFor="nyx-beat-genre">Style</label><select id="nyx-beat-genre" value={genre} onChange={e=>{setGenre(e.target.value);setPatterns(getBeatPattern(e.target.value));}}>{BEAT_GENRES.map(item=><option key={item} value={item}>{item}</option>)}</select></div>
   <div><label htmlFor="nyx-beat-bpm">Tempo · BPM</label><input id="nyx-beat-bpm" type="number" min="50" max="200" value={bpm} onChange={e=>setBpm(Number(e.target.value))}/></div>
   <div><label htmlFor="nyx-beat-bars">Length · bars</label><input id="nyx-beat-bars" type="number" min="1" max="64" value={bars} onChange={e=>setBars(Number(e.target.value))}/></div>
   <div><label htmlFor="nyx-beat-swing">Swing · {Math.round(swing*100)}%</label><input id="nyx-beat-swing" type="range" min="0" max="0.6" step="0.05" value={swing} onChange={e=>setSwing(Number(e.target.value))}/></div>
   <div><label htmlFor="nyx-music-key">Key</label><select id="nyx-music-key" value={key} onChange={e=>setKey(e.target.value)}>{["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"].map(item=><option key={item}>{item}</option>)}</select></div>
   <div><label htmlFor="nyx-music-scale">Scale</label><select id="nyx-music-scale" value={scale} onChange={e=>setScale(e.target.value)}><option value="minor">Minor</option><option value="major">Major</option><option value="pentatonic">Pentatonic</option></select></div>
   <div><label htmlFor="nyx-music-kit">Drum sound</label><select id="nyx-music-kit" value={kit} onChange={e=>setKit(e.target.value)}><option value="studio">Studio punch</option><option value="808">Deep 808</option><option value="lofi">Lo-fi texture</option></select></div>
   <div><label htmlFor="nyx-music-humanize">Human feel · {Math.round(humanize*100)}%</label><input id="nyx-music-humanize" type="range" min="0" max="0.2" step="0.01" value={humanize} onChange={e=>setHumanize(Number(e.target.value))}/></div>
   <div><label htmlFor="nyx-music-variation">Bar variations and fills</label><input id="nyx-music-variation" type="checkbox" checked={variation} onChange={e=>setVariation(e.target.checked)}/></div>
   <div><label htmlFor="nyx-music-mood">Composition mood</label><select id="nyx-music-mood" value={mood} onChange={e=>setMood(e.target.value)}>{MUSIC_MOODS.map(item=><option key={item} value={item}>{item}</option>)}</select></div>
   <div><label htmlFor="nyx-music-progression">Chord progression</label><select id="nyx-music-progression" value={progression} onChange={e=>setProgression(e.target.value)}>{Object.keys(CHORD_PROGRESSIONS).map(item=><option key={item} value={item}>{item}</option>)}</select></div>
   <div><label htmlFor="nyx-music-mastering">Mix / mastering style</label><select id="nyx-music-mastering" value={mastering} onChange={e=>setMastering(e.target.value)}>{Object.keys(MASTERING_PRESETS).map(item=><option key={item} value={item}>{item}</option>)}</select></div>
  </div>
  <div className="nyx-sample-library">
   <strong>Custom drum sample slots</strong>
   <p>Import your own kick, snare and hi-hat recordings (up to 12 MB each). NYX uses the actual audio in new renders.</p>
   {["kick","snare","hat"].map(layer=><div className="nyx-sample-slot" key={layer}>
    <label htmlFor={"nyx-sample-"+layer}>{layer==="hat"?"Hi-hat":layer[0].toUpperCase()+layer.slice(1)}</label>
    <input id={"nyx-sample-"+layer} type="file" accept="audio/*" onChange={event=>loadDrumSample(layer,event.target.files?.[0])}/>
    <span>{sampleKit[layer]?.name||"Built-in synthesized sound"}</span>
    {sampleKit[layer]&&<button type="button" onClick={()=>clearDrumSample(layer)}>Remove</button>}
   </div>)}
  </div>
  <div className="nyx-track-mixer">
   <strong>Instrument mixer</strong>
   {["rhythm","bass","chords","melody"].map(track=><div className="nyx-mix-channel" key={track}>
    <span>{track==="rhythm"?"Drums & rhythm":track==="chords"?"Chord pad":track[0].toUpperCase()+track.slice(1)}</span>
    <label>Level · {Math.round((trackMix[track]?.gain??1)*100)}%<input type="range" min="0" max="1.5" step="0.01" value={trackMix[track]?.gain??1} onChange={event=>updateTrackMix(track,"gain",event.target.value)}/></label>
    <label>Pan · {Math.round((trackMix[track]?.pan??0)*100)}<input type="range" min="-1" max="1" step="0.05" value={trackMix[track]?.pan??0} onChange={event=>updateTrackMix(track,"pan",event.target.value)}/></label>
   </div>)}
  </div>
  <div className="nyx-step-sequencer" aria-label="16-step drum sequencer">
   <strong>Drum step sequencer</strong>
   {["kick","snare","hat"].map((layer,index)=><div className="nyx-step-row" key={layer}>
    <label>{layer==="kick"?"Kick":layer==="snare"?"Snare":"Hi-hat"}</label>
    <div className="nyx-step-grid">{patterns[layer].map((active,step)=><button key={step} type="button" aria-label={layer+" step "+(step+1)} aria-pressed={active} className={active?"active":""} onClick={()=>togglePatternStep(layer,step)}>{step+1}</button>)}</div>
   </div>)}
   <small>Tap steps to create your own rhythm. Pattern changes affect both beat and arrangement renders.</small>
  </div>
  <button type="button" className="primary" onClick={()=>make(false)}>Generate beat</button><button type="button" onClick={()=>make(true)}>Generate instrumental arrangement</button>
  {beat&&<><audio controls src={audioUrl}/><p>{beat.arrangement?"Instrumental arrangement":"Beat"} · {beat.genre} · {beat.bpm} BPM · {beat.bars} bars · {beat.durationSeconds.toFixed(1)} seconds · 4/4</p>{beat.timingPlan&&<p>Automatic timing: {beat.timingPlan.sections.map(section=>section.name+" ("+section.bars+" bars)").join(" · ")}</p> }<button type="button" onClick={()=>download(beat.blob,"nyx-"+genre+"-"+beat.bpm+"bpm.wav")}>Download mix WAV</button>{beat.stems?.map(stem=><button key={stem.id} type="button" onClick={()=>download(stem.blob,"nyx-"+genre+"-"+beat.bpm+"bpm-"+stem.id+".wav")}>Download {stem.label} stem</button>)}<button type="button" className="primary" disabled={busy} onClick={save}>{busy?"Saving…":beat.arrangement?"Save mix + stems in NYX":"Save beat in NYX"}</button></>}
  {error&&<div className="nyx-beat-error" role="alert">{error}</div>}{status&&<div className="nyx-beat-status" role="status">{status}</div>}
 </section>;
}
