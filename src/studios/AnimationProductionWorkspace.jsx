import React,{useEffect,useRef,useState}from"react";
import{saveProjectAsset}from"./ProjectAssets";
import{ANIMATION_PRESETS,renderAnimationFrame}from"./AnimationStudioEngine";
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(u),1500);}
export default function AnimationProductionWorkspace({projectId,onProjectSaved,execution}){
 const handledExecution=useRef("");const autoSaveAfterRender=useRef(false);const renderedDurationRef=useRef(5);
 const canvasRef=useRef(null),[preset,setPreset]=useState("bounce"),[title,setTitle]=useState("NYX Animation"),[duration,setDuration]=useState(5),[colour,setColour]=useState("#b68ae8"),[recording,setRecording]=useState(false),[clip,setClip]=useState(null),[url,setUrl]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState("");
 useEffect(()=>{let raf=0,start=performance.now(),alive=true;const canvas=canvasRef.current,ctx=canvas?.getContext("2d");if(!ctx)return;const draw=now=>{if(!alive)return;renderAnimationFrame(ctx,{preset,time:(now-start)/1000,width:canvas.width,height:canvas.height,title,colour});raf=requestAnimationFrame(draw);};raf=requestAnimationFrame(draw);return()=>{alive=false;cancelAnimationFrame(raf);};},[preset,title,colour]);
 const record=(requestedDuration=duration)=>{setError("");setStatus("");const clipDuration=Math.max(1,Math.min(30,Number(requestedDuration)||5));renderedDurationRef.current=clipDuration;const canvas=canvasRef.current;if(!canvas?.captureStream||typeof MediaRecorder==="undefined"){setError("This browser does not support canvas video recording. The live animation preview still works.");return;}try{const stream=canvas.captureStream(30),mime=MediaRecorder.isTypeSupported("video/webm;codecs=vp9")?"video/webm;codecs=vp9":"video/webm";const recorder=new MediaRecorder(stream,{mimeType:mime}),parts=[];setRecording(true);recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};recorder.onerror=()=>{setRecording(false);stream.getTracks().forEach(t=>t.stop());setError("The browser could not encode this animation.");};recorder.onstop=()=>{stream.getTracks().forEach(t=>t.stop());const blob=new Blob(parts,{type:"video/webm"});setClip(blob);setUrl(URL.createObjectURL(blob));setRecording(false);setStatus("Animation clip rendered as WebM.");};recorder.start();window.setTimeout(()=>{if(recorder.state==="recording")recorder.stop();},clipDuration*1000);}catch(e){setRecording(false);setError(e.message||"Animation recording failed.");}};
 useEffect(()=>{
  if(!execution?.id||execution.studioId!=="animation"||handledExecution.current===execution.id)return;
  const op=(execution.plan?.operations||[]).find(item=>item.studioId==="animation"&&item.operation==="create_animation");
  if(!op)return;handledExecution.current=execution.id;const p=op.parameters||{};
  const nextPreset=ANIMATION_PRESETS.some(item=>item.id===p.preset)?p.preset:"bounce";
  const nextDuration=Math.max(1,Math.min(30,Number(p.durationSeconds||p.duration)||5));
  setPreset(nextPreset);setTitle(String(p.title||"NYX Animation"));setDuration(nextDuration);autoSaveAfterRender.current=true;
  setStatus("Rendering the animation requested in chat…");
  window.setTimeout(()=>record(nextDuration),180);
 },[execution]);
 useEffect(()=>{
  if(!clip||!autoSaveAfterRender.current)return;
  autoSaveAfterRender.current=false;
  if(!projectId){setError("Animation rendered, but no project is available to save it.");return;}
  (async()=>{setBusy(true);try{const file=new File([clip],"nyx-"+preset+"-animation.webm",{type:"video/webm"});const asset=await saveProjectAsset({projectId,studioId:"animation",file,assetType:"video",metadata:{deliverableType:"rendered-2d-animation-webm",preset,title,frameRate:30,durationSeconds:renderedDurationRef.current,renderer:"NYX Canvas Animation Engine",createdFromChat:true}});onProjectSaved?.(asset);setStatus("Animation rendered from chat and saved to NYX Project Files.");}catch(err){setError(err.message||"Animation rendered but could not be saved.");}finally{setBusy(false);}})();
 },[clip]);
 const save=async()=>{if(!clip||!projectId){setError("Render an animation clip first and open a NYX project.");return;}setBusy(true);setError("");try{const file=new File([clip],"nyx-"+preset+"-animation.webm",{type:"video/webm"});const asset=await saveProjectAsset({projectId,studioId:"animation",file,assetType:"video",metadata:{deliverableType:"rendered-2d-animation-webm",preset,title,frameRate:30,durationSeconds:renderedDurationRef.current,renderer:"NYX Canvas Animation Engine"}});onProjectSaved?.(asset);setStatus("Rendered animation saved to NYX Project Files.");}catch(e){setError(e.message||"Could not save animation.");}finally{setBusy(false);}};
 return <section className="nyx-animation-workspace" aria-label="Animation production workspace"><style>{`
 .nyx-animation-workspace{margin:10px 12px 12px;padding:13px;border:1px solid #49365f;border-radius:13px;background:#120d1a;color:#eee6f7}.nyx-animation-workspace h2{margin:0 0 5px;font-size:15px}.nyx-animation-workspace p{margin:0 0 11px;color:#aa9ab9;font-size:11px;line-height:1.5}
 .nyx-animation-workspace label{display:block;margin:9px 0 5px;color:#cbb9db;font-size:10px}.nyx-animation-workspace input,.nyx-animation-workspace select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #49365f;border-radius:8px;background:#0b0712;color:white;font:inherit;font-size:12px}
 .nyx-animation-workspace canvas{display:block;width:100%;height:auto;margin-top:10px;border:1px solid #60447a;border-radius:10px;background:#100b18}.nyx-animation-workspace button{margin:9px 7px 0 0;border:1px solid #60447a;border-radius:8px;padding:9px 11px;background:#241832;color:#eee1ff;font-size:11px}.nyx-animation-workspace button.primary{background:#7137a5;border-color:#9b63c8}.nyx-animation-workspace button:disabled{opacity:.5}.nyx-animation-workspace video{width:100%;margin-top:10px;border-radius:10px}
 .nyx-animation-status{margin-top:9px;color:#b9edc9;font-size:11px}.nyx-animation-error{margin-top:9px;color:#ffb4c5;font-size:11px}
 `}</style><h2>Animation production</h2><p>Preview a live 2D animation, render a 1–30 second WebM clip, and save the actual video to NYX.</p>
 <label htmlFor="nyx-animation-title">Animation title</label><input id="nyx-animation-title" value={title} onChange={e=>setTitle(e.target.value)}/>
 <label htmlFor="nyx-animation-duration">Duration · {duration}s</label><input id="nyx-animation-duration" type="range" min="1" max="30" step="1" value={duration} onChange={e=>setDuration(Number(e.target.value))}/>
 <label htmlFor="nyx-animation-preset">Motion</label><select id="nyx-animation-preset" value={preset} onChange={e=>setPreset(e.target.value)}>{ANIMATION_PRESETS.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select>
 <label htmlFor="nyx-animation-colour">Main colour</label><input id="nyx-animation-colour" type="color" value={colour} onChange={e=>setColour(e.target.value)}/>
 <canvas ref={canvasRef} width="960" height="540" aria-label="Live animation preview"/>
 <button type="button" className="primary" disabled={recording} onClick={record}>{recording?"Rendering…":"Render WebM"}</button>
 {clip&&<><video controls src={url}/><button type="button" onClick={()=>download(clip,"nyx-"+preset+"-animation.webm")}>Download WebM</button><button type="button" className="primary" disabled={busy} onClick={save}>{busy?"Saving…":"Save animation in NYX"}</button></>}
 {error&&<div className="nyx-animation-error" role="alert">{error}</div>}{status&&<div className="nyx-animation-status" role="status">{status}</div>}
 </section>;
}
