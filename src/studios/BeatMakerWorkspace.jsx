import React, { useEffect, useRef, useState } from "react";
import { saveProjectAsset } from "./ProjectAssets";
import { BEAT_GENRES, generateBeat } from "./BeatMakerEngine";

function download(blob,name){
 const url=URL.createObjectURL(blob),link=document.createElement("a");
 link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();
 window.setTimeout(()=>URL.revokeObjectURL(url),1500);
}
export default function BeatMakerWorkspace({projectId,onProjectSaved,execution}){\n const handledExecution=useRef("");
 const [genre,setGenre]=useState("hip-hop"),[bpm,setBpm]=useState(100),[bars,setBars]=useState(4),[swing,setSwing]=useState(0);
 const [beat,setBeat]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState("");
 const [audioUrl,setAudioUrl]=useState("");
 useEffect(()=>()=>{if(audioUrl)URL.revokeObjectURL(audioUrl);},[audioUrl]);
 const make=()=>{setError("");setStatus("");try{const result=generateBeat({genre,bpm,bars,swing});setBeat(result);setAudioUrl(URL.createObjectURL(result.blob));setStatus("Beat generated. Preview or download the WAV.");}catch(err){setError(err.message||"Beat generation failed.");}};
 useEffect(()=>{
  if(!execution?.id||execution.studioId!=="music"||handledExecution.current===execution.id)return;
  const op=(execution.plan?.operations||[]).find(item=>item.studioId==="music"&&item.operation==="create_beat");
  if(!op)return;
  handledExecution.current=execution.id;
  const p=op.parameters||{};
  const next={genre:BEAT_GENRES.includes(String(p.genre||"").toLowerCase())?String(p.genre).toLowerCase():"hip-hop",bpm:Number(p.bpm)||100,bars:Number(p.bars)||4,swing:Number(p.swing)||0};
  setGenre(next.genre);setBpm(next.bpm);setBars(next.bars);setSwing(next.swing);
  try{
   const result=generateBeat(next);setBeat(result);setAudioUrl(URL.createObjectURL(result.blob));setStatus("Your chat instruction generated a beat. Saving it to NYX…");
   if(projectId){
    setBusy(true);
    const file=new File([result.blob],"nyx-"+next.genre+"-"+result.bpm+"bpm.wav",{type:"audio/wav"});
    saveProjectAsset({projectId,studioId:"music",file,assetType:"audio",metadata:{deliverableType:"generated-beat-wav",...next,bpm:result.bpm,bars:result.bars,sampleRate:result.sampleRate,durationSeconds:result.durationSeconds,engine:"NYX procedural beat engine",createdFromChat:true}})
     .then(asset=>{onProjectSaved?.(asset);setStatus("Beat generated from your chat instruction and saved to NYX Project Files.");})
     .catch(err=>setError(err.message||"Beat generated but could not be saved."))
     .finally(()=>setBusy(false));
   }else setStatus("Beat generated. Select a project to save it.");
  }catch(err){setError(err.message||"Beat generation failed.");}
 },[execution,projectId,onProjectSaved]);
 const save=async()=>{
  setError("");setStatus("");
  if(!beat){setError("Generate a beat before saving.");return;}
  if(!projectId){setError("Send a message in this studio first so NYX can create your project.");return;}
  setBusy(true);
  try{
   const file=new File([beat.blob],"nyx-"+genre+"-"+bpm+"bpm.wav",{type:"audio/wav"});
   const asset=await saveProjectAsset({projectId,studioId:"music",file,assetType:"audio",metadata:{deliverableType:"generated-beat-wav",genre,bpm:beat.bpm,bars:beat.bars,swing,sampleRate:beat.sampleRate,durationSeconds:beat.durationSeconds,engine:"NYX procedural beat engine"}});
   onProjectSaved?.(asset);setStatus("Beat saved to NYX Project Files.");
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
   .nyx-beat-status{margin-top:9px;color:#b9edc9;font-size:11px}.nyx-beat-error{margin-top:9px;color:#ffb4c5;font-size:11px}
   @media(max-width:390px){.nyx-beat-grid{grid-template-columns:1fr}}
  `}</style>
  <h2>Beat maker</h2>
  <p>Generate an original rhythm bed with adjustable tempo, bars and swing. Export the result as a WAV file.</p>
  <div className="nyx-beat-grid">
   <div><label htmlFor="nyx-beat-genre">Style</label><select id="nyx-beat-genre" value={genre} onChange={e=>setGenre(e.target.value)}>{BEAT_GENRES.map(item=><option key={item} value={item}>{item}</option>)}</select></div>
   <div><label htmlFor="nyx-beat-bpm">Tempo · BPM</label><input id="nyx-beat-bpm" type="number" min="50" max="200" value={bpm} onChange={e=>setBpm(Number(e.target.value))}/></div>
   <div><label htmlFor="nyx-beat-bars">Length · bars</label><input id="nyx-beat-bars" type="number" min="1" max="16" value={bars} onChange={e=>setBars(Number(e.target.value))}/></div>
   <div><label htmlFor="nyx-beat-swing">Swing · {Math.round(swing*100)}%</label><input id="nyx-beat-swing" type="range" min="0" max="0.6" step="0.05" value={swing} onChange={e=>setSwing(Number(e.target.value))}/></div>
  </div>
  <button type="button" className="primary" onClick={make}>Generate beat</button>
  {beat&&<><audio controls src={audioUrl}/><p>{beat.genre} · {beat.bpm} BPM · {beat.bars} bars · {beat.durationSeconds.toFixed(1)} seconds</p><button type="button" onClick={()=>download(beat.blob,"nyx-"+genre+"-"+beat.bpm+"bpm.wav")}>Download WAV</button><button type="button" className="primary" disabled={busy} onClick={save}>{busy?"Saving…":"Save beat in NYX"}</button></>}
  {error&&<div className="nyx-beat-error" role="alert">{error}</div>}{status&&<div className="nyx-beat-status" role="status">{status}</div>}
 </section>;
}
