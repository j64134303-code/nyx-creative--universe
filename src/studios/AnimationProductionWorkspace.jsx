import React,{useEffect,useRef,useState}from"react";
import{saveProjectAsset}from"./ProjectAssets";
import{ANIMATION_PRESETS,renderAnimationFrame}from"./AnimationStudioEngine";
import{create3DAnimationRenderer}from"./Animation3DEngine";
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(u),1500);}
export default function AnimationProductionWorkspace({projectId,onProjectSaved,onOperationFailed,execution,projectAssets=[]}){
 const handledExecution=useRef("");const autoSaveAfterRender=useRef(false);const renderedDurationRef=useRef(5);const pendingRenderDuration=useRef(null);const characterImageRef=useRef(null);
 const canvasRef=useRef(null),canvas3DRef=useRef(null),renderer3DRef=useRef(null),[dimension,setDimension]=useState("2d"),[preset,setPreset]=useState("bounce"),[title,setTitle]=useState("NYX Animation"),[duration,setDuration]=useState(5),[colour,setColour]=useState("#b68ae8"),[recording,setRecording]=useState(false),[clip,setClip]=useState(null),[url,setUrl]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState(""),[characterAssetId,setCharacterAssetId]=useState(""),[characterImage,setCharacterImage]=useState(null),[loadedCharacterAssetId,setLoadedCharacterAssetId]=useState(""),[characterImageError,setCharacterImageError]=useState("");
 useEffect(()=>{let raf=0,start=performance.now(),alive=true;const canvas=dimension==="3d"?canvas3DRef.current:canvasRef.current;if(dimension==="3d"){try{renderer3DRef.current?.dispose();renderer3DRef.current=create3DAnimationRenderer(canvas,{colour});const draw=now=>{if(!alive)return;renderer3DRef.current?.draw((now-start)/1000);raf=requestAnimationFrame(draw);};raf=requestAnimationFrame(draw);}catch(error){setError(error.message||"3D renderer could not start.");return()=>{alive=false;cancelAnimationFrame(raf);renderer3DRef.current?.dispose();renderer3DRef.current=null;};}}else{const ctx=canvas?.getContext("2d");if(!ctx)return;const draw=now=>{if(!alive)return;renderAnimationFrame(ctx,{preset,time:(now-start)/1000,width:canvas.width,height:canvas.height,title,colour,characterImage});raf=requestAnimationFrame(draw);};raf=requestAnimationFrame(draw);}return()=>{alive=false;cancelAnimationFrame(raf);if(dimension==="3d"){renderer3DRef.current?.dispose();renderer3DRef.current=null;}};},[dimension,preset,title,colour,characterImage]);
 useEffect(()=>{
  characterImageRef.current=null;setCharacterImage(null);setLoadedCharacterAssetId("");setCharacterImageError("");
  if(!characterAssetId)return;
  const asset=projectAssets.find(item=>item.id===characterAssetId);
  if(!asset?.signedUrl){setCharacterImageError("The selected character reference has no current secure image URL. Refresh Project Files and try again.");return;}
  const image=new Image();image.crossOrigin="anonymous";
  image.onload=()=>{characterImageRef.current=image;setCharacterImage(image);setLoadedCharacterAssetId(characterAssetId);setCharacterImageError("");};
  image.onerror=()=>setCharacterImageError("NYX could not load this private character reference for animation. Refresh the project assets and try again.");
  image.src=asset.signedUrl;
  return()=>{image.onload=null;image.onerror=null;};
 },[characterAssetId,projectAssets]);
 useEffect(()=>{
  if(pendingRenderDuration.current===null)return;
  if(characterAssetId&&(!characterImage||loadedCharacterAssetId!==characterAssetId)){if(characterImageError){setError(characterImageError);pendingRenderDuration.current=null;onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:characterImageError});}return;}
  const seconds=pendingRenderDuration.current;pendingRenderDuration.current=null;
  window.setTimeout(()=>record(seconds),120);
 },[characterImage,loadedCharacterAssetId,characterImageError,characterAssetId]);
 const record=(requestedDuration=duration)=>{setError("");setStatus("");const clipDuration=Math.max(1,Math.min(30,Number(requestedDuration)||5));renderedDurationRef.current=clipDuration;const canvas=dimension==="3d"?canvas3DRef.current:canvasRef.current;if(!canvas?.captureStream||typeof MediaRecorder==="undefined"){const reason="This browser does not support canvas video recording.";setError(reason+" The live animation preview still works.");if(execution?.id)onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:reason});return;}try{const stream=canvas.captureStream(30),mime=MediaRecorder.isTypeSupported("video/webm;codecs=vp9")?"video/webm;codecs=vp9":"video/webm";const recorder=new MediaRecorder(stream,{mimeType:mime}),parts=[];setRecording(true);recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};recorder.onerror=()=>{setRecording(false);stream.getTracks().forEach(t=>t.stop());const reason="The browser could not encode this animation.";setError(reason);onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:reason});};recorder.onstop=()=>{stream.getTracks().forEach(t=>t.stop());const blob=new Blob(parts,{type:"video/webm"});setClip(blob);setUrl(URL.createObjectURL(blob));setRecording(false);setStatus("Animation clip rendered as WebM.");};recorder.start();window.setTimeout(()=>{if(recorder.state==="recording")recorder.stop();},clipDuration*1000);}catch(e){setRecording(false);setError(e.message||"Animation recording failed.");onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:e.message||"Animation recording failed."});}};
 useEffect(()=>{
  if(!execution?.id||execution.studioId!=="animation"||handledExecution.current===execution.id)return;
  const op=(execution.plan?.operations||[]).find(item=>item.studioId==="animation"&&item.operation==="create_animation");
  if(!op)return;handledExecution.current=execution.id;const p=op.parameters||{};
  const characterRequested=p.useCharacterReference===true||Boolean(p.characterAssetId||p.characterName||p.characterReference);
  const availableAssets=[...new Map([...(projectAssets||[]),...(execution?.handoffAssetRecords||[])].filter(asset=>asset?.id).map(asset=>[asset.id,asset])).values()];
  const identityAssets=availableAssets.filter(asset=>asset.asset_type==="image"&&asset.metadata?.identityReference===true&&asset.signedUrl);
  const requestedAsset=String(p.characterAssetId||p.referenceAssetId||"");
  const matchedAsset=identityAssets.find(asset=>asset.id===requestedAsset)||identityAssets.find(asset=>p.characterName&&String(asset.metadata?.characterName||"").toLowerCase()===String(p.characterName).toLowerCase())||identityAssets[0];
  const nextPreset=ANIMATION_PRESETS.some(item=>item.id===p.preset)?p.preset:(characterRequested?"character-bounce":"bounce");
  const nextDuration=Math.max(1,Math.min(30,Number(p.durationSeconds||p.duration)||5));
  setDimension(p.dimension==="3d"||p.mode3d===true?"3d":"2d");
  setPreset(nextPreset);setTitle(String(p.title||p.characterName||"NYX Animation"));setDuration(nextDuration);autoSaveAfterRender.current=true;
  setClip(null);setUrl("");setError("");
  if(characterRequested){
   if(!matchedAsset){const reason="No approved saved Character Studio identity image was available.";setError(reason+" No character animation was rendered.");autoSaveAfterRender.current=false;setStatus("");onOperationFailed?.({studioId:"animation",operation:op.operation,error:reason});return;}
   setCharacterAssetId(matchedAsset.id);pendingRenderDuration.current=nextDuration;
   setStatus("Loading the approved character identity before rendering its motion…");
  }else{
   setCharacterAssetId("");pendingRenderDuration.current=nextDuration;
   setStatus("Rendering the animation requested in chat…");
  }
 },[execution,projectAssets,onOperationFailed]);
 useEffect(()=>{
  if(!clip||!autoSaveAfterRender.current)return;
  autoSaveAfterRender.current=false;
  if(!projectId){const reason="No project is available to save the rendered animation.";setError(reason);onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:reason});return;}
  (async()=>{setBusy(true);try{const file=new File([clip],"nyx-"+preset+"-animation.webm",{type:"video/webm"});const asset=await saveProjectAsset({projectId,studioId:"animation",file,assetType:"video",metadata:{deliverableType:"rendered-"+dimension+"-animation-webm",dimension,preset,title,frameRate:30,durationSeconds:renderedDurationRef.current,renderer:dimension==="3d"?"NYX WebGL 3D Geometry Renderer":(characterAssetId?"NYX Character Image Motion Engine":"NYX Canvas Animation Engine"),characterAssetId:characterAssetId||null,characterMotion:characterAssetId?"2D image transform motion; no skeletal rig":"preset animation",productionRunId:execution.productionRunId||null,createdFromChat:true}});onProjectSaved?.(asset);setStatus("Animation rendered from chat and saved to NYX Project Files.");}catch(err){setError(err.message||"Animation rendered but could not be saved.");onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:err.message||"Animation save failed."});}finally{setBusy(false);}})();
 },[clip,projectId,onProjectSaved,onOperationFailed,execution,preset,title,characterAssetId]);
 const save=async()=>{if(!clip||!projectId){setError("Render an animation clip first and open a NYX project.");return;}setBusy(true);setError("");try{const file=new File([clip],"nyx-"+preset+"-animation.webm",{type:"video/webm"});const asset=await saveProjectAsset({projectId,studioId:"animation",file,assetType:"video",metadata:{deliverableType:"rendered-"+dimension+"-animation-webm",dimension,preset,title,frameRate:30,durationSeconds:renderedDurationRef.current,renderer:dimension==="3d"?"NYX WebGL 3D Geometry Renderer":(characterAssetId?"NYX Character Image Motion Engine":"NYX Canvas Animation Engine"),characterAssetId:characterAssetId||null,characterMotion:characterAssetId?"2D image transform motion; no skeletal rig":"preset animation"}});onProjectSaved?.(asset);setStatus("Rendered animation saved to NYX Project Files.");}catch(e){setError(e.message||"Could not save animation.");}finally{setBusy(false);}};
 return <section className="nyx-animation-workspace" aria-label="Animation production workspace"><style>{`
 .nyx-animation-workspace{margin:10px 12px 12px;padding:13px;border:1px solid #49365f;border-radius:13px;background:#120d1a;color:#eee6f7}.nyx-animation-workspace h2{margin:0 0 5px;font-size:15px}.nyx-animation-workspace p{margin:0 0 11px;color:#aa9ab9;font-size:11px;line-height:1.5}
 .nyx-animation-workspace label{display:block;margin:9px 0 5px;color:#cbb9db;font-size:10px}.nyx-animation-workspace input,.nyx-animation-workspace select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #49365f;border-radius:8px;background:#0b0712;color:white;font:inherit;font-size:12px}
 .nyx-animation-workspace canvas{display:block;width:100%;height:auto;margin-top:10px;border:1px solid #60447a;border-radius:10px;background:#100b18}.nyx-animation-workspace button{margin:9px 7px 0 0;border:1px solid #60447a;border-radius:8px;padding:9px 11px;background:#241832;color:#eee1ff;font-size:11px}.nyx-animation-workspace button.primary{background:#7137a5;border-color:#9b63c8}.nyx-animation-workspace button:disabled{opacity:.5}.nyx-animation-workspace video{width:100%;margin-top:10px;border-radius:10px}
 .nyx-animation-status{margin-top:9px;color:#b9edc9;font-size:11px}.nyx-animation-error{margin-top:9px;color:#ffb4c5;font-size:11px}
 `}</style><h2>Animation production</h2><p>Create 2D motion or a real perspective 3D scene with rotating cube and sphere geometry. Render a 1–30 second WebM and save the video to NYX. Character-image motion remains a separate 2D workflow.</p>
 <label htmlFor="nyx-animation-dimension">Animation dimension</label><select id="nyx-animation-dimension" value={dimension} onChange={e=>setDimension(e.target.value)}><option value="2d">2D motion</option><option value="3d">3D scene · WebGL</option></select>\n <label htmlFor="nyx-animation-title">Animation title</label><input id="nyx-animation-title" value={title} onChange={e=>setTitle(e.target.value)}/>
 <label htmlFor="nyx-animation-duration">Duration · {duration}s</label><input id="nyx-animation-duration" type="range" min="1" max="30" step="1" value={duration} onChange={e=>setDuration(Number(e.target.value))}/>
 <label htmlFor="nyx-animation-character">Approved character reference</label><select id="nyx-animation-character" value={characterAssetId} onChange={e=>setCharacterAssetId(e.target.value)}><option value="">No character image</option>{projectAssets.filter(asset=>asset.asset_type==="image"&&asset.metadata?.identityReference===true&&asset.signedUrl).map(asset=><option key={asset.id} value={asset.id}>{asset.metadata?.characterName||asset.file_name||"Character reference"}</option>)}</select>{characterImageError&&<div className="nyx-animation-error" role="alert">{characterImageError}</div>}\n <label htmlFor="nyx-animation-preset">Motion</label><select id="nyx-animation-preset" value={preset} onChange={e=>setPreset(e.target.value)}>{ANIMATION_PRESETS.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select>
 <label htmlFor="nyx-animation-colour">Main colour</label><input id="nyx-animation-colour" type="color" value={colour} onChange={e=>setColour(e.target.value)}/>
 {dimension==="3d"?<canvas ref={canvas3DRef} width="960" height="540" aria-label="Live WebGL 3D animation preview"/>:<canvas ref={canvasRef} width="960" height="540" aria-label="Live 2D animation preview"/>}
 <button type="button" className="primary" disabled={recording} onClick={()=>{if(characterAssetId&&(!characterImage||loadedCharacterAssetId!==characterAssetId)){setError(characterImageError||"Wait for the character reference to finish loading.");return;}record(duration);}}>{recording?"Rendering…":"Render WebM"}</button>
 {clip&&<><video controls src={url}/><button type="button" onClick={()=>download(clip,"nyx-"+preset+"-animation.webm")}>Download WebM</button><button type="button" className="primary" disabled={busy} onClick={save}>{busy?"Saving…":"Save animation in NYX"}</button></>}
 {error&&<div className="nyx-animation-error" role="alert">{error}</div>}{status&&<div className="nyx-animation-status" role="status">{status}</div>}
 </section>;
}
