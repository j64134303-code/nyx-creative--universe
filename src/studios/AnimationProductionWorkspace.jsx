import React,{useEffect,useRef,useState}from"react";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";
import{saveProjectAsset,refreshProjectAssetSignedUrl}from"./ProjectAssets";
import{ANIMATION_PRESETS,renderAnimationFrame}from"./AnimationStudioEngine";
import{create3DAnimationRenderer}from"./Animation3DEngine";
import Animation3DSceneControls from "./Animation3DSceneControls";
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(u),1500);}
export default function AnimationProductionWorkspace({projectId,onProjectSaved,onOperationCompleted,onOperationFailed,execution,projectAssets=[]}){
 const handledExecution=useRef("");const autoSaveAfterRender=useRef(false);const animationRecordingStartRef=useRef(null);const renderedDurationRef=useRef(5);const pendingRenderDuration=useRef(null);const characterImageRef=useRef(null);
 const canvasRef=useRef(null),canvas3DRef=useRef(null),renderer3DRef=useRef(null),[dimension,setDimension]=useState("2d"),[preset,setPreset]=useState("bounce"),[title,setTitle]=useState("NYX Animation"),[duration,setDuration]=useState(5),[colour,setColour]=useState("#b68ae8"),[recording,setRecording]=useState(false),[clip,setClip]=useState(null),[url,setUrl]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState(""),[characterAssetId,setCharacterAssetId]=useState(""),[characterImage,setCharacterImage]=useState(null),[loadedCharacterAssetId,setLoadedCharacterAssetId]=useState(""),[characterImageError,setCharacterImageError]=useState(""),[characterDesign,setCharacterDesign]=useState({}),[characterPose,setCharacterPose]=useState("walk");
 useEffect(()=>{let raf=0,start=performance.now(),alive=true;const canvas=dimension==="3d"?canvas3DRef.current:canvasRef.current;if(dimension==="3d"){try{renderer3DRef.current?.dispose();renderer3DRef.current=create3DAnimationRenderer(canvas,{colour,character:characterDesign,pose:characterPose});const draw=now=>{if(!alive)return;renderer3DRef.current?.draw(animationRecordingStartRef.current===null?(now-start)/1000:(now-animationRecordingStartRef.current)/1000);raf=requestAnimationFrame(draw);};raf=requestAnimationFrame(draw);}catch(error){setError(error.message||"3D renderer could not start.");return()=>{alive=false;cancelAnimationFrame(raf);renderer3DRef.current?.dispose();renderer3DRef.current=null;};}}else{const ctx=canvas?.getContext("2d");if(!ctx)return;const draw=now=>{if(!alive)return;renderAnimationFrame(ctx,{preset,time:animationRecordingStartRef.current===null?(now-start)/1000:(now-animationRecordingStartRef.current)/1000,width:canvas.width,height:canvas.height,title,colour,characterImage});raf=requestAnimationFrame(draw);};raf=requestAnimationFrame(draw);}return()=>{alive=false;cancelAnimationFrame(raf);if(dimension==="3d"){renderer3DRef.current?.dispose();renderer3DRef.current=null;}};},[dimension,preset,title,colour,characterImage,characterDesign,characterPose]);
 useEffect(()=>{
  let cancelled=false;let image=null;
  characterImageRef.current=null;setCharacterImage(null);setLoadedCharacterAssetId("");setCharacterImageError("");
  if(!characterAssetId)return;
  const asset=projectAssets.find(item=>item.id===characterAssetId)||
    (execution?.handoffAssetRecords||[]).find(item=>item.id===characterAssetId);
  if(!asset){setCharacterImageError("The approved character image is not available in this project's saved assets.");return;}
  (async()=>{
   try{
    // Always refresh the private URL from the owner-scoped asset record. The
    // URL attached to an earlier Project Files listing may already have expired.
    const refreshed=await refreshProjectAssetSignedUrl(asset);
    if(cancelled)return;
    image=new Image();image.crossOrigin="anonymous";
    image.onload=()=>{if(cancelled)return;characterImageRef.current=image;setCharacterImage(image);setLoadedCharacterAssetId(characterAssetId);setCharacterImageError("");};
    image.onerror=()=>{if(!cancelled)setCharacterImageError("NYX could not decode the refreshed private character image.");};
    image.src=refreshed.signedUrl;
   }catch(error){
    if(!cancelled)setCharacterImageError(error?.message||"NYX could not refresh the private character image.");
   }
  })();
  return()=>{cancelled=true;if(image){image.onload=null;image.onerror=null;}};
 },[characterAssetId,projectAssets,execution?.handoffAssetRecords]);
 useEffect(()=>{
  if(pendingRenderDuration.current===null)return;
  if(characterAssetId&&(!characterImage||loadedCharacterAssetId!==characterAssetId)){if(characterImageError){setError(characterImageError);pendingRenderDuration.current=null;onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:characterImageError});}return;}
  const seconds=pendingRenderDuration.current;pendingRenderDuration.current=null;
  window.setTimeout(()=>record(seconds),120);
 },[characterImage,loadedCharacterAssetId,characterImageError,characterAssetId]);
 const record=(requestedDuration=duration)=>{setError("");setStatus("");const clipDuration=Math.max(1,Math.min(3600,Number(requestedDuration)||5));renderedDurationRef.current=clipDuration;const canvas=dimension==="3d"?canvas3DRef.current:canvasRef.current;if(!canvas?.captureStream||typeof MediaRecorder==="undefined"){const reason="This browser does not support canvas video recording.";setError(reason+" The live animation preview still works.");if(execution?.id)onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:reason});return;}try{const stream=canvas.captureStream(30),mime=MediaRecorder.isTypeSupported("video/webm;codecs=vp9")?"video/webm;codecs=vp9":"video/webm";const recorder=new MediaRecorder(stream,{mimeType:mime}),parts=[];animationRecordingStartRef.current=performance.now();setRecording(true);recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};recorder.onerror=()=>{animationRecordingStartRef.current=null;setRecording(false);stream.getTracks().forEach(t=>t.stop());const reason="The browser could not encode this animation.";setError(reason);onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:reason});};recorder.onstop=()=>{animationRecordingStartRef.current=null;stream.getTracks().forEach(t=>t.stop());const blob=new Blob(parts,{type:"video/webm"});setClip(blob);setUrl(URL.createObjectURL(blob));setRecording(false);setStatus("Animation clip rendered as WebM.");};recorder.start(1000);window.setTimeout(()=>{if(recorder.state==="recording")recorder.stop();},clipDuration*1000);}catch(e){animationRecordingStartRef.current=null;setRecording(false);setError(e.message||"Animation recording failed.");onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:e.message||"Animation recording failed."});}};
 useEffect(()=>{
  if(!execution?.id||execution.studioId!=="animation"||handledExecution.current===execution.id)return;
  const op=(execution.plan?.operations||[]).find(item=>item.studioId==="animation"&&item.operation==="create_animation");
  if(!op)return;handledExecution.current=execution.id;const p=op.parameters||{};
  const characterRequested=p.useCharacterReference===true||p.requiresCharacterAnimation===true||Boolean(p.characterAssetId||p.referenceAssetId||p.characterName||p.characterReference);
  const explicitCharacterAssetIds=new Set([
    ...(p.characterAssetId?[p.characterAssetId]:[]),
    ...(p.referenceAssetId?[p.referenceAssetId]:[]),
    ...(Array.isArray(p.referenceAssetIds)?p.referenceAssetIds:[])
  ]);
  const handoffAssets=Array.isArray(execution?.handoffAssetRecords)?execution.handoffAssetRecords:[];
  const explicitlySelectedProjectAssets=(projectAssets||[]).filter(asset=>explicitCharacterAssetIds.has(asset?.id));
  const identityAssets=[...new Map([...handoffAssets,...explicitlySelectedProjectAssets]
    .filter(asset=>asset?.id&&asset.asset_type==="image"&&asset.metadata?.identityReference===true&&
      asset.metadata?.qualityStatus==="verified"&&asset.metadata?.handoffReady===true&&
      asset.metadata?.imageDecoded===true&&asset.metadata?.artifactValidation?.valid!==false)
    .map(asset=>[asset.id,asset])).values()];
  const requestedAsset=String(p.characterAssetId||p.referenceAssetId||"");
  const matchedAsset=identityAssets.find(asset=>asset.id===requestedAsset)||
    identityAssets.find(asset=>explicitCharacterAssetIds.has(asset.id))||
    identityAssets.find(asset=>p.characterName&&String(asset.metadata?.characterName||"").trim().toLowerCase()===String(p.characterName).trim().toLowerCase());
  const requiresVerifiedIdentity=p.requiresCharacterAnimation===true||p.useCharacterReference===true||explicitCharacterAssetIds.size>0;
  if(requiresVerifiedIdentity&&!matchedAsset){
    const reason="Animation requires an approved Character Studio identity, but no matching saved image passed stored-file, identity and canon verification. NYX will not substitute an unrelated or unverified project character.";
    setError(reason);setStatus("");autoSaveAfterRender.current=false;
    onOperationFailed?.({studioId:"animation",operation:op.operation,error:reason});
    return;
  }
  const nextPreset=ANIMATION_PRESETS.some(item=>item.id===p.preset)?p.preset:(characterRequested?"character-bounce":"bounce");
  const requestedDuration=Number(p.durationSeconds||p.duration)||5;if(requestedDuration>3600){const reason="This animation renderer supports up to 60 minutes per shot. NYX must divide a longer scene into separate directed shots before rendering.";setError(reason);setStatus("");autoSaveAfterRender.current=false;onOperationFailed?.({studioId:"animation",operation:op.operation,error:reason});return;}const nextDuration=Math.max(1,requestedDuration);const rawCharacterDesign=p.characterBible||matchedAsset?.metadata?.characterBible||{name:p.characterName||matchedAsset?.metadata?.characterName||"Original character",visualDescription:p.characterReference||matchedAsset?.metadata?.visualPrompt||""};const nextCharacterDesign=Array.isArray(rawCharacterDesign)?(rawCharacterDesign.find(item=>String(item?.name||"").toLowerCase()===String(p.characterName||"").toLowerCase())||rawCharacterDesign[0]||{}):rawCharacterDesign;const actionText=String(p.action||p.characterAction||p.sceneAction||p.description||execution.message||"").toLowerCase();const nextCharacterPose=/run|rush|sprint|charge/.test(actionText)?"run":/walk|approach|leave|move forward/.test(actionText)?"walk":/reach|pick up|open|touch|grab/.test(actionText)?"reach":/crouch|kneel|hide|duck/.test(actionText)?"crouch":/wave|signal|point/.test(actionText)?"wave":/startle|surprise|fear|shock|trembl/.test(actionText)?"startled":"idle";setCharacterDesign(nextCharacterDesign);setCharacterPose(nextCharacterPose);
  const requestedDimension=p.dimension==="3d"||p.mode3d===true||p.requiresCharacterAnimation===true||/\b3d\b|three[- ]dimensional/i.test(String(execution.message||""))?"3d":"2d";
  setDimension(requestedDimension);
  setPreset(nextPreset);setTitle(String(p.title||p.characterName||"NYX Animation"));setDuration(nextDuration);
  setClip(null);setUrl("");setError("");
  if(requestedDimension==="3d"){autoSaveAfterRender.current=true;setCharacterAssetId("");pendingRenderDuration.current=nextDuration;setStatus(characterRequested?"Building a stylized 3D performance from the saved character canon; this is a procedural rig, not a conversion of the reference image.":"Rendering the directed 3D performance…");return;}
  autoSaveAfterRender.current=true;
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
  (async()=>{setBusy(true);try{const file=new File([clip],"nyx-"+preset+"-animation.webm",{type:"video/webm"});const asset=await saveProjectAsset({projectId,studioId:"animation",file,assetType:"video",metadata:{deliverableType:"rendered-"+dimension+"-animation-webm",dimension,preset,title,frameRate:30,durationSeconds:renderedDurationRef.current,renderer:dimension==="3d"?"NYX WebGL Hierarchical Skeletal Animation Renderer":(characterAssetId?"NYX Character Image Motion Engine":"NYX Canvas Animation Engine"),characterAssetId:characterAssetId||null,characterDesign:dimension==="3d"?characterDesign:null,characterPose:dimension==="3d"?characterPose:null,characterMotion:dimension==="3d"?"18-bone stylized procedural rig using character-canon colors and a directed action pose; not image-to-3D conversion":(characterAssetId?"2D image transform motion; no skeletal rig":"preset animation"),productionRunId:execution.productionRunId||null,sceneId:String(execution.plan?.operations?.find(item=>item.studioId==="animation"&&item.operation==="create_animation")?.parameters?.sceneId||execution.plan?.operations?.find(item=>item.studioId==="animation"&&item.operation==="create_animation")?.parameters?.scene?.id||""),shotId:String(execution.plan?.operations?.find(item=>item.studioId==="animation"&&item.operation==="create_animation")?.parameters?.shotId||""),studioExecutionId:execution.id,studioOperation:execution.plan?.operations?.[0]?.operation||"create_animation",createdFromChat:true,sceneDocument:dimension==="3d"?renderer3DRef.current?.exportScene?.()||null:null}});await confirmStudioAssetHandoff(onProjectSaved, asset,execution.id);setStatus("Animation rendered from chat and saved to NYX Project Files.");onOperationCompleted?.({studioId:"animation",operation:execution.plan?.operations?.[0]?.operation||"create_animation",executionId:execution.id});}catch(err){setError(err.message||"Animation rendered but could not be saved.");onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:err.message||"Animation save failed."});}finally{setBusy(false);}})();
 },[clip,projectId,onProjectSaved,onOperationCompleted,onOperationFailed,execution,preset,title,characterAssetId]);
 const save=async()=>{if(!clip||!projectId){setError("Render an animation clip first and open a NYX project.");return;}setBusy(true);setError("");try{const file=new File([clip],"nyx-"+preset+"-animation.webm",{type:"video/webm"});const asset=await saveProjectAsset({projectId,studioId:"animation",file,assetType:"video",metadata:{deliverableType:"rendered-"+dimension+"-animation-webm",dimension,preset,title,frameRate:30,durationSeconds:renderedDurationRef.current,renderer:dimension==="3d"?"NYX WebGL 3D Geometry Renderer":(characterAssetId?"NYX Character Image Motion Engine":"NYX Canvas Animation Engine"),characterAssetId:characterAssetId||null,characterDesign:dimension==="3d"?characterDesign:null,characterPose:dimension==="3d"?characterPose:null,characterMotion:dimension==="3d"?"18-bone stylized procedural rig using character-canon colors and a directed action pose; not image-to-3D conversion":(characterAssetId?"2D image transform motion; no skeletal rig":"preset animation"),sceneDocument:dimension==="3d"?renderer3DRef.current?.exportScene?.()||null:null}});await confirmStudioAssetHandoff(onProjectSaved, asset);setStatus("Rendered animation saved to NYX Project Files.");}catch(e){setError(e.message||"Could not save animation.");}finally{setBusy(false);}};
 return <section className="nyx-animation-workspace" aria-label="Animation production workspace"><style>{`
 .nyx-animation-workspace{margin:10px 12px 12px;padding:13px;border:1px solid #49365f;border-radius:13px;background:#120d1a;color:#eee6f7}.nyx-animation-workspace h2{margin:0 0 5px;font-size:15px}.nyx-animation-workspace p{margin:0 0 11px;color:#aa9ab9;font-size:11px;line-height:1.5}
 .nyx-animation-workspace label{display:block;margin:9px 0 5px;color:#cbb9db;font-size:10px}.nyx-animation-workspace input,.nyx-animation-workspace select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #49365f;border-radius:8px;background:#0b0712;color:white;font:inherit;font-size:12px}
 .nyx-animation-workspace canvas{display:block;width:100%;height:auto;margin-top:10px;border:1px solid #60447a;border-radius:10px;background:#100b18}.nyx-animation-workspace button{margin:9px 7px 0 0;border:1px solid #60447a;border-radius:8px;padding:9px 11px;background:#241832;color:#eee1ff;font-size:11px}.nyx-animation-workspace button.primary{background:#7137a5;border-color:#9b63c8}.nyx-animation-workspace button:disabled{opacity:.5}.nyx-animation-workspace video{width:100%;margin-top:10px;border-radius:10px}
 .nyx-animation-status{margin-top:9px;color:#b9edc9;font-size:11px}.nyx-animation-error{margin-top:9px;color:#ffb4c5;font-size:11px}
 `}</style><h2>Animation production</h2><p>Create 2D motion or a perspective 3D character with an 18-bone articulated skeleton. Edit joints, use idle, walk, run and wave poses, set keyframes, import OBJ props and export an editable scene. Render up to 60 minutes of WebM per scene and save it to NYX. A 2D character image is not automatically converted into a 3D model.</p>
 <label htmlFor="nyx-animation-dimension">Animation dimension</label><select id="nyx-animation-dimension" value={dimension} onChange={e=>setDimension(e.target.value)}><option value="2d">2D motion</option><option value="3d">3D scene · WebGL</option></select>\n <label htmlFor="nyx-animation-title">Animation title</label><input id="nyx-animation-title" value={title} onChange={e=>setTitle(e.target.value)}/>
 <label htmlFor="nyx-animation-duration">Duration · {duration}s</label><input id="nyx-animation-duration" type="range" min="1" max="3600" step="1" value={duration} onChange={e=>setDuration(Number(e.target.value))}/>
 <label htmlFor="nyx-animation-character">Approved character reference</label><select id="nyx-animation-character" value={characterAssetId} onChange={e=>{const id=e.target.value;setCharacterAssetId(id);const asset=projectAssets.find(item=>item.id===id);if(asset){const canon=asset.metadata?.characterBible||{};setCharacterDesign(Array.isArray(canon)?canon[0]||{}:canon);}}}><option value="">No character image</option>{projectAssets.filter(asset=>asset.asset_type==="image"&&asset.metadata?.identityReference===true).map(asset=><option key={asset.id} value={asset.id}>{asset.metadata?.characterName||asset.file_name||"Character reference"}</option>)}</select>{characterImageError&&<div className="nyx-animation-error" role="alert">{characterImageError}</div>}\n <label htmlFor="nyx-animation-preset">Motion</label><select id="nyx-animation-preset" value={preset} onChange={e=>setPreset(e.target.value)}>{ANIMATION_PRESETS.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select>
 <label htmlFor="nyx-animation-colour">Main colour</label><input id="nyx-animation-colour" type="color" value={colour} onChange={e=>setColour(e.target.value)}/>
 {dimension==="3d"?<><canvas ref={canvas3DRef} width="960" height="540" aria-label="Live WebGL 3D animation preview"/><Animation3DSceneControls rendererRef={renderer3DRef} duration={duration}/></>:<canvas ref={canvasRef} width="960" height="540" aria-label="Live 2D animation preview"/>}
 <button type="button" className="primary" disabled={recording} onClick={()=>{if(characterAssetId&&(!characterImage||loadedCharacterAssetId!==characterAssetId)){setError(characterImageError||"Wait for the character reference to finish loading.");return;}record(duration);}}>{recording?"Rendering…":"Render WebM"}</button>
 {clip&&<><video controls src={url}/><button type="button" onClick={()=>download(clip,"nyx-"+preset+"-animation.webm")}>Download WebM</button><button type="button" className="primary" disabled={busy} onClick={save}>{busy?"Saving…":"Save animation in NYX"}</button></>}
 {error&&<div className="nyx-animation-error" role="alert">{error}</div>}{status&&<div className="nyx-animation-status" role="status">{status}</div>}
 </section>;
}
