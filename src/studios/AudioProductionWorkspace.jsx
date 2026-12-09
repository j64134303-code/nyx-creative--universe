import React,{useEffect,useRef,useState}from"react";
import{saveProjectAsset}from"./ProjectAssets";
import{generateSoundEffect,SOUND_EFFECTS}from"./AudioStudioEngine";
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(u),1500);}
export default function AudioProductionWorkspace({projectId,onProjectSaved,execution}){\n const handledExecution=useRef("");
 const[type,setType]=useState("impact"),[duration,setDuration]=useState(3),[intensity,setIntensity]=useState(.7),[result,setResult]=useState(null),[url,setUrl]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState("");
 useEffect(()=>()=>{if(url)URL.revokeObjectURL(url);},[url]);
 const make=()=>{setError("");setStatus("");try{const next=generateSoundEffect({type,duration,intensity});setResult(next);setUrl(URL.createObjectURL(next.blob));setStatus("Sound effect generated. Preview or export it.");}catch(e){setError(e.message||"Sound generation failed.");}};
 useEffect(()=>{
  if(!execution?.id||execution.studioId!=="audio"||handledExecution.current===execution.id)return;
  const op=(execution.plan?.operations||[]).find(item=>item.studioId==="audio"&&item.operation==="create_sound_effect");
  if(!op)return;handledExecution.current=execution.id;
  const p=op.parameters||{},nextType=SOUND_EFFECTS.some(item=>item.id===p.type)?p.type:"impact",nextDuration=Number(p.duration)||3,nextIntensity=Number(p.intensity)||.7;
  setType(nextType);setDuration(nextDuration);setIntensity(nextIntensity);
  try{const generated=generateSoundEffect({type:nextType,duration:nextDuration,intensity:nextIntensity});setResult(generated);setUrl(URL.createObjectURL(generated.blob));setStatus("Sound effect generated from your chat instruction. Saving it to NYX…");
   if(projectId){setBusy(true);const file=new File([generated.blob],"nyx-"+nextType+".wav",{type:"audio/wav"});
    saveProjectAsset({projectId,studioId:"audio",file,assetType:"audio",metadata:{deliverableType:"generated-sound-effect",effect:nextType,durationSeconds:generated.durationSeconds,intensity:nextIntensity,sampleRate:generated.sampleRate,createdFromChat:true}})
     .then(asset=>{onProjectSaved?.(asset);setStatus("Sound effect generated from chat and saved to NYX Project Files.");})
     .catch(err=>setError(err.message||"Sound generated but could not be saved.")).finally(()=>setBusy(false));
   }
  }catch(err){setError(err.message||"Sound generation failed.");}
 },[execution,projectId,onProjectSaved]);
 const save=async()=>{if(!result||!projectId){setError("Generate a sound effect first and open a NYX project.");return;}setBusy(true);setError("");try{const file=new File([result.blob],"nyx-"+type+".wav",{type:"audio/wav"});const asset=await saveProjectAsset({projectId,studioId:"audio",file,assetType:"audio",metadata:{deliverableType:"generated-sound-effect",effect:type,durationSeconds:result.durationSeconds,intensity,sampleRate:result.sampleRate}});onProjectSaved?.(asset);setStatus("Sound effect saved to NYX Project Files.");}catch(e){setError(e.message||"Could not save the sound effect.");}finally{setBusy(false);}};
 return <section className="nyx-audio-workspace" aria-label="Audio production workspace"><style>{`
 .nyx-audio-workspace{margin:10px 12px 12px;padding:13px;border:1px solid #49365f;border-radius:13px;background:#120d1a;color:#eee6f7}.nyx-audio-workspace h2{margin:0 0 5px;font-size:15px}.nyx-audio-workspace p{margin:0 0 11px;color:#aa9ab9;font-size:11px;line-height:1.5}
 .nyx-audio-workspace label{display:block;margin:9px 0 5px;color:#cbb9db;font-size:10px}.nyx-audio-workspace input,.nyx-audio-workspace select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #49365f;border-radius:8px;background:#0b0712;color:white;font:inherit;font-size:12px}
 .nyx-audio-workspace button{margin:9px 7px 0 0;border:1px solid #60447a;border-radius:8px;padding:9px 11px;background:#241832;color:#eee1ff;font-size:11px}.nyx-audio-workspace button.primary{background:#7137a5;border-color:#9b63c8}.nyx-audio-workspace button:disabled{opacity:.5}.nyx-audio-workspace audio{width:100%;margin-top:10px}
 .nyx-audio-status{margin-top:9px;color:#b9edc9;font-size:11px}.nyx-audio-error{margin-top:9px;color:#ffb4c5;font-size:11px}
 `}</style><h2>Audio production</h2><p>Generate original sound effects, preview them, and save WAV files into your project.</p>
 <label htmlFor="nyx-audio-effect">Sound type</label><select id="nyx-audio-effect" value={type} onChange={e=>setType(e.target.value)}>{SOUND_EFFECTS.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select>
 <label htmlFor="nyx-audio-duration">Duration · {duration}s</label><input id="nyx-audio-duration" type="range" min="0.5" max="12" step="0.5" value={duration} onChange={e=>setDuration(Number(e.target.value))}/>
 <label htmlFor="nyx-audio-intensity">Intensity · {Math.round(intensity*100)}%</label><input id="nyx-audio-intensity" type="range" min="0.1" max="1" step="0.05" value={intensity} onChange={e=>setIntensity(Number(e.target.value))}/>
 <button type="button" className="primary" onClick={make}>Generate sound</button>
 {result&&<><audio controls src={url}/><button type="button" onClick={()=>download(result.blob,"nyx-"+type+".wav")}>Download WAV</button><button type="button" className="primary" disabled={busy} onClick={save}>{busy?"Saving…":"Save in NYX"}</button></>}
 {error&&<div className="nyx-audio-error" role="alert">{error}</div>}{status&&<div className="nyx-audio-status" role="status">{status}</div>}
 </section>;
}
