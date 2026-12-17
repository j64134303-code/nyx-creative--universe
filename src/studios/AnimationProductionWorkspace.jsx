import React,{useEffect,useRef,useState}from"react";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";
import{saveProjectAsset,refreshProjectAssetSignedUrl}from"./ProjectAssets";
import{ANIMATION_PRESETS,renderAnimationFrame}from"./AnimationStudioEngine";
import{create3DAnimationRenderer}from"./Animation3DEngine";
import { supabase } from "../lib/supabase";
import Animation3DSceneControls from "./Animation3DSceneControls";
function injectAnimationSelfTestBridge(source){
 const hasMotion=/requestAnimationFrame|@keyframes|<animate\b|animation\s*:/i.test(source);
 const bridge='<script>window.addEventListener("message",async function(event){if(event.source!==window.parent||event.data?.type!=="NYX_ANIMATION_SELF_TEST")return;try{const nodes=Array.from(document.querySelectorAll("canvas,svg,svg *")).slice(0,32);const surface=nodes.some(node=>node.tagName==="CANVAS"||node.tagName.toLowerCase()==="svg");const signature=function(){return nodes.map(function(node){if(node.tagName==="CANVAS"){try{return node.toDataURL("image/png")}catch(error){return "canvas-unreadable"}}const style=getComputedStyle(node),rect=node.getBoundingClientRect();return [rect.x,rect.y,rect.width,rect.height,style.transform,style.opacity,style.fill,style.stroke].join(",")}).join("|")};const before=signature();await new Promise(resolve=>setTimeout(resolve,400));const after=signature();const report={visualSurface:surface,animationMechanism:'+String(hasMotion)+',visualChange:before!==after};window.parent.postMessage({type:"NYX_ANIMATION_SELF_TEST_RESULT",report:report},"*");}catch(error){window.parent.postMessage({type:"NYX_ANIMATION_SELF_TEST_ERROR",message:String(error?.message||error)},"*");}});</script>';
 return /<\/body>/i.test(source)?source.replace(/<\/body>/i,bridge+"</body>"):source+bridge;
}
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(u),1500);}
export default function AnimationProductionWorkspace({projectId,onProjectSaved,onOperationFailed,execution,projectAssets=[],brainMode=false}){
 const handledExecution=useRef("");
 const animationFrameRef=useRef(null);
 const [runtimeCheck,setRuntimeCheck]=useState(null);
 const [brainAnimationAssetId,setBrainAnimationAssetId]=useState(null);
 const [brainSceneHtml,setBrainSceneHtml]=useState("");
 useEffect(()=>{
  const handleMessage=async event=>{
   if(event.source!==animationFrameRef.current?.contentWindow)return;
   if(event.data?.type==="NYX_ANIMATION_SELF_TEST_RESULT"){
    const report=event.data.report||{};
    const passed=report.visualSurface===true&&report.animationMechanism===true&&report.visualChange===true;
    setRuntimeCheck({passed,report,saving:true});
    try{
     if(!brainAnimationAssetId)throw new Error("The saved animation asset ID is not available.");
     const {data,error}=await supabase.functions.invoke("nyx-brain",{body:{action:"confirm_animation_runtime",assetId:brainAnimationAssetId,report}});
     if(error||data?.error||data?.success!==true)throw new Error(data?.error||error?.message||"NYX could not save the animation runtime report.");
     setRuntimeCheck({passed,report,persisted:true});
     setStatus(passed?"Animation motion passed its browser check and the report was saved.":"Animation motion check failed; the failure report was saved.");
    }catch(error){
     setRuntimeCheck({passed,report,persisted:false,error:error.message||"Runtime report could not be saved."});
     setStatus("Animation browser check "+(passed?"passed":"failed")+", but its report could not be saved: "+(error.message||"unknown error"));
    }
   }else if(event.data?.type==="NYX_ANIMATION_SELF_TEST_ERROR"){
    const report={visualSurface:false,animationMechanism:false,visualChange:false,error:String(event.data.message||"Animation runtime check failed.")};
    setRuntimeCheck({passed:false,report,saving:true});
    try{
     if(!brainAnimationAssetId)throw new Error("The saved animation asset ID is not available.");
     const {data,error}=await supabase.functions.invoke("nyx-brain",{body:{action:"confirm_animation_runtime",assetId:brainAnimationAssetId,report}});
     if(error||data?.error||data?.success!==true)throw new Error(data?.error||error?.message||"NYX could not save the animation runtime report.");
     setRuntimeCheck({passed:false,report,persisted:true});
    }catch(error){setRuntimeCheck({passed:false,report,persisted:false,error:error.message||"Runtime report could not be saved."});}
    setStatus("Animation runtime check failed: "+String(event.data.message||"Scene test failed."));
   }
  };
  window.addEventListener("message",handleMessage);
  return()=>window.removeEventListener("message",handleMessage);
 },[brainAnimationAssetId]);

 const requestAnimationSelfTest=()=>{
  setRuntimeCheck({running:true});
  setStatus("Checking that the saved animation actually moves…");
  animationFrameRef.current?.contentWindow?.postMessage({type:"NYX_ANIMATION_SELF_TEST"},"*");
 };

 useEffect(()=>{
  if(!brainMode||!projectId)return;
  let cancelled=false;
  const asset=[...(projectAssets||[])].filter(item=>item.mime_type==="text/html"&&item.metadata?.generator==="nyx-animation-scene-engine"&&item.signedUrl)
   .sort((a,b)=>new Date(b.created_at||0)-new Date(a.created_at||0))[0];
  if(!asset){setBrainAnimationAssetId(null);setBrainSceneHtml("");setStatus("Your Brain-generated animation will appear here when the scene is saved.");return;}
  setBrainAnimationAssetId(asset.id);
  (async()=>{try{
   const response=await fetch(asset.signedUrl);
   if(!response.ok)throw new Error("NYX could not reopen the saved animation scene.");
   const source=await response.text();
   if(!/^\s*(?:<!doctype html|<html[\s>])/i.test(source))throw new Error("The saved animation is not a standalone HTML scene.");
   if(cancelled)return;
   setTitle(String(asset.file_name||"NYX animation").replace(/\.html$/i,""));
   setRuntimeCheck(null);setBrainSceneHtml(injectAnimationSelfTestBridge(source));setStatus("The saved animation scene is loaded and ready to preview.");
  }catch(error){if(!cancelled)setError(error.message||"NYX could not load the saved animation.");}})();
  return()=>{cancelled=true;};
 },[brainMode,projectId,projectAssets]);
const autoSaveAfterRender=useRef(false);const animationRecordingStartRef=useRef(null);const renderedDurationRef=useRef(5);const pendingRenderDuration=useRef(null);const characterImageRef=useRef(null);
 const canvasRef=useRef(null),canvas3DRef=useRef(null),renderer3DRef=useRef(null),[dimension,setDimension]=useState("2d"),[preset,setPreset]=useState("bounce"),[title,setTitle]=useState("NYX Animation"),[duration,setDuration]=useState(5),[colour,setColour]=useState("#b68ae8"),[recording,setRecording]=useState(false),[clip,setClip]=useState(null),[url,setUrl]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState(""),[characterAssetId,setCharacterAssetId]=useState(""),[characterImage,setCharacterImage]=useState(null),[loadedCharacterAssetId,setLoadedCharacterAssetId]=useState(""),[characterImageError,setCharacterImageError]=useState("");
 useEffect(()=>{let raf=0,start=performance.now(),alive=true;const canvas=dimension==="3d"?canvas3DRef.current:canvasRef.current;if(dimension==="3d"){try{renderer3DRef.current?.dispose();renderer3DRef.current=create3DAnimationRenderer(canvas,{colour});const draw=now=>{if(!alive)return;renderer3DRef.current?.draw(animationRecordingStartRef.current===null?(now-start)/1000:(now-animationRecordingStartRef.current)/1000);raf=requestAnimationFrame(draw);};raf=requestAnimationFrame(draw);}catch(error){setError(error.message||"3D renderer could not start.");return()=>{alive=false;cancelAnimationFrame(raf);renderer3DRef.current?.dispose();renderer3DRef.current=null;};}}else{const ctx=canvas?.getContext("2d");if(!ctx)return;const draw=now=>{if(!alive)return;renderAnimationFrame(ctx,{preset,time:animationRecordingStartRef.current===null?(now-start)/1000:(now-animationRecordingStartRef.current)/1000,width:canvas.width,height:canvas.height,title,colour,characterImage});raf=requestAnimationFrame(draw);};raf=requestAnimationFrame(draw);}return()=>{alive=false;cancelAnimationFrame(raf);if(dimension==="3d"){renderer3DRef.current?.dispose();renderer3DRef.current=null;}};},[dimension,preset,title,colour,characterImage]);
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
 const record=(requestedDuration=duration)=>{setError("");setStatus("");if(dimension==="3d"&&characterAssetId){const reason="This 3D renderer creates a procedural rig; it cannot yet reproduce the selected 2D Character Studio reference as a 3D model.";setError(reason);onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:reason});return;}const clipDuration=Math.max(1,Math.min(30,Number(requestedDuration)||5));renderedDurationRef.current=clipDuration;const canvas=dimension==="3d"?canvas3DRef.current:canvasRef.current;if(!canvas?.captureStream||typeof MediaRecorder==="undefined"){const reason="This browser does not support canvas video recording.";setError(reason+" The live animation preview still works.");if(execution?.id)onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:reason});return;}try{const stream=canvas.captureStream(30),mime=MediaRecorder.isTypeSupported("video/webm;codecs=vp9")?"video/webm;codecs=vp9":"video/webm";const recorder=new MediaRecorder(stream,{mimeType:mime}),parts=[];animationRecordingStartRef.current=performance.now();setRecording(true);recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};recorder.onerror=()=>{animationRecordingStartRef.current=null;setRecording(false);stream.getTracks().forEach(t=>t.stop());const reason="The browser could not encode this animation.";setError(reason);onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:reason});};recorder.onstop=()=>{animationRecordingStartRef.current=null;stream.getTracks().forEach(t=>t.stop());const blob=new Blob(parts,{type:"video/webm"});setClip(blob);setUrl(URL.createObjectURL(blob));setRecording(false);setStatus("Animation clip rendered as WebM.");};recorder.start();window.setTimeout(()=>{if(recorder.state==="recording")recorder.stop();},clipDuration*1000);}catch(e){animationRecordingStartRef.current=null;setRecording(false);setError(e.message||"Animation recording failed.");onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:e.message||"Animation recording failed."});}};
 useEffect(()=>{
  if(!execution?.id||execution.studioId!=="animation"||handledExecution.current===execution.id)return;
  const op=(execution.plan?.operations||[]).find(item=>item.studioId==="animation"&&item.operation==="create_animation");
  if(!op)return;handledExecution.current=execution.id;const p=op.parameters||{};
  const characterRequested=p.useCharacterReference===true||Boolean(p.characterAssetId||p.characterName||p.characterReference);
  const availableAssets=[...new Map([...(projectAssets||[]),...(execution?.handoffAssetRecords||[])].filter(asset=>asset?.id).map(asset=>[asset.id,asset])).values()];
  const identityAssets=availableAssets.filter(asset=>asset.asset_type==="image"&&asset.metadata?.identityReference===true);
  const requestedAsset=String(p.characterAssetId||p.referenceAssetId||"");
  const matchedAsset=identityAssets.find(asset=>asset.id===requestedAsset)||identityAssets.find(asset=>p.characterName&&String(asset.metadata?.characterName||"").toLowerCase()===String(p.characterName).toLowerCase())||identityAssets[0];
  const nextPreset=ANIMATION_PRESETS.some(item=>item.id===p.preset)?p.preset:(characterRequested?"character-bounce":"bounce");
  const nextDuration=Math.max(1,Math.min(30,Number(p.durationSeconds||p.duration)||5));
  const requestedDimension=p.dimension==="3d"||p.mode3d===true||/\b3d\b|three[- ]dimensional/i.test(String(execution.message||""))?"3d":"2d";
  setDimension(requestedDimension);
  setPreset(nextPreset);setTitle(String(p.title||p.characterName||"NYX Animation"));setDuration(nextDuration);
  setClip(null);setUrl("");setError("");
  if(characterRequested&&requestedDimension==="3d"){const reason="The current 3D engine renders an articulated procedural rig, not a custom 3D conversion of a Character Studio identity image. The 3D task was not falsely rendered.";setError(reason);setStatus("");autoSaveAfterRender.current=false;onOperationFailed?.({studioId:"animation",operation:op.operation,error:reason});return;}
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
  (async()=>{setBusy(true);try{const file=new File([clip],"nyx-"+preset+"-animation.webm",{type:"video/webm"});const asset=await saveProjectAsset({projectId,studioId:"animation",file,assetType:"video",metadata:{deliverableType:"rendered-"+dimension+"-animation-webm",dimension,preset,title,frameRate:30,durationSeconds:renderedDurationRef.current,renderer:dimension==="3d"?"NYX WebGL Hierarchical Skeletal Animation Renderer":(characterAssetId?"NYX Character Image Motion Engine":"NYX Canvas Animation Engine"),characterAssetId:characterAssetId||null,characterMotion:dimension==="3d"?"18-bone articulated procedural skeleton with joint poses and keyframes":(characterAssetId?"2D image transform motion; no skeletal rig":"preset animation"),productionRunId:execution.productionRunId||null,studioExecutionId:execution.id,studioOperation:execution.plan?.operations?.[0]?.operation||"create_animation",createdFromChat:true,sceneDocument:dimension==="3d"?renderer3DRef.current?.exportScene?.()||null:null}});await confirmStudioAssetHandoff(onProjectSaved, asset,execution.id);setStatus("Animation rendered from chat and saved to NYX Project Files.");}catch(err){setError(err.message||"Animation rendered but could not be saved.");onOperationFailed?.({studioId:"animation",operation:execution?.plan?.operations?.[0]?.operation||"create_animation",error:err.message||"Animation save failed."});}finally{setBusy(false);}})();
 },[clip,projectId,onProjectSaved,onOperationFailed,execution,preset,title,characterAssetId]);
 const save=async()=>{if(!clip||!projectId){setError("Render an animation clip first and open a NYX project.");return;}setBusy(true);setError("");try{const file=new File([clip],"nyx-"+preset+"-animation.webm",{type:"video/webm"});const asset=await saveProjectAsset({projectId,studioId:"animation",file,assetType:"video",metadata:{deliverableType:"rendered-"+dimension+"-animation-webm",dimension,preset,title,frameRate:30,durationSeconds:renderedDurationRef.current,renderer:dimension==="3d"?"NYX WebGL 3D Geometry Renderer":(characterAssetId?"NYX Character Image Motion Engine":"NYX Canvas Animation Engine"),characterAssetId:characterAssetId||null,characterMotion:characterAssetId?"2D image transform motion; no skeletal rig":"preset animation",sceneDocument:dimension==="3d"?renderer3DRef.current?.exportScene?.()||null:null}});await confirmStudioAssetHandoff(onProjectSaved, asset);setStatus("Rendered animation saved to NYX Project Files.");}catch(e){setError(e.message||"Could not save animation.");}finally{setBusy(false);}};
 return <section className="nyx-animation-workspace" aria-label="Animation production workspace"><style>{`
 .nyx-animation-workspace{margin:10px 12px 12px;padding:13px;border:1px solid #49365f;border-radius:13px;background:#120d1a;color:#eee6f7}.nyx-animation-workspace h2{margin:0 0 5px;font-size:15px}.nyx-animation-workspace p{margin:0 0 11px;color:#aa9ab9;font-size:11px;line-height:1.5}
 .nyx-animation-workspace label{display:block;margin:9px 0 5px;color:#cbb9db;font-size:10px}.nyx-animation-workspace input,.nyx-animation-workspace select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #49365f;border-radius:8px;background:#0b0712;color:white;font:inherit;font-size:12px}
 .nyx-animation-workspace canvas{display:block;width:100%;height:auto;margin-top:10px;border:1px solid #60447a;border-radius:10px;background:#100b18}.nyx-animation-workspace button{margin:9px 7px 0 0;border:1px solid #60447a;border-radius:8px;padding:9px 11px;background:#241832;color:#eee1ff;font-size:11px}.nyx-animation-workspace button.primary{background:#7137a5;border-color:#9b63c8}.nyx-animation-workspace button:disabled{opacity:.5}.nyx-animation-workspace video{width:100%;margin-top:10px;border-radius:10px}
 .nyx-animation-status{margin-top:9px;color:#b9edc9;font-size:11px}.nyx-animation-error{margin-top:9px;color:#ffb4c5;font-size:11px}
 `}</style><h2>{brainMode?"Your NYX animation":"Animation production"}</h2>{brainMode?<><p>Animation scenes created from your chat requests are saved here automatically.</p>{brainSceneHtml?<><iframe ref={animationFrameRef} title={title+" animation preview"} sandbox="allow-scripts" srcDoc={brainSceneHtml} onLoad={brainMode?requestAnimationSelfTest:undefined} style={{display:"block",width:"100%",height:430,marginTop:10,border:"1px solid #60447a",borderRadius:10,background:"#100b18"}}/><a href={projectAssets.find(item=>item.mime_type==="text/html"&&item.metadata?.generator==="nyx-animation-scene-engine")?.signedUrl||undefined} download={title+".html"} style={{display:"inline-block",marginTop:8,color:"#d9b8ff"}}>Download saved animation scene</a><button type="button" onClick={requestAnimationSelfTest}>Run animation check again</button>{runtimeCheck&&<div className={runtimeCheck.passed?"nyx-animation-status":"nyx-animation-error"} role="status">{runtimeCheck.running?"Checking animation…":runtimeCheck.saving?"Saving motion report…":runtimeCheck.passed&&runtimeCheck.persisted?"Visible motion verified and report saved.":runtimeCheck.passed?"Motion verified locally; "+(runtimeCheck.error||"report not saved.") :runtimeCheck.error||"Visible motion could not be verified."}</div>}</>:<p>No saved animation scene is available yet.</p>}</>:<><p>Create 2D motion or a perspective 3D character with an 18-bone articulated skeleton. Edit joints, use idle, walk, run and wave poses, set keyframes, import OBJ props and export an editable scene. Render a 1–30 second WebM and save it to NYX. A 2D character image is not automatically converted into a 3D model.</p>
 <label htmlFor="nyx-animation-dimension">Animation dimension</label><select id="nyx-animation-dimension" value={dimension} onChange={e=>setDimension(e.target.value)}><option value="2d">2D motion</option><option value="3d">3D scene · WebGL</option></select>\n <label htmlFor="nyx-animation-title">Animation title</label><input id="nyx-animation-title" value={title} onChange={e=>setTitle(e.target.value)}/>
 <label htmlFor="nyx-animation-duration">Duration · {duration}s</label><input id="nyx-animation-duration" type="range" min="1" max="30" step="1" value={duration} onChange={e=>setDuration(Number(e.target.value))}/>
 <label htmlFor="nyx-animation-character">Approved character reference</label><select id="nyx-animation-character" value={characterAssetId} onChange={e=>setCharacterAssetId(e.target.value)}><option value="">No character image</option>{projectAssets.filter(asset=>asset.asset_type==="image"&&asset.metadata?.identityReference===true).map(asset=><option key={asset.id} value={asset.id}>{asset.metadata?.characterName||asset.file_name||"Character reference"}</option>)}</select>{characterImageError&&<div className="nyx-animation-error" role="alert">{characterImageError}</div>}\n <label htmlFor="nyx-animation-preset">Motion</label><select id="nyx-animation-preset" value={preset} onChange={e=>setPreset(e.target.value)}>{ANIMATION_PRESETS.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select>
 <label htmlFor="nyx-animation-colour">Main colour</label><input id="nyx-animation-colour" type="color" value={colour} onChange={e=>setColour(e.target.value)}/>
 {dimension==="3d"?<><canvas ref={canvas3DRef} width="960" height="540" aria-label="Live WebGL 3D animation preview"/><Animation3DSceneControls rendererRef={renderer3DRef} duration={duration}/></>:<canvas ref={canvasRef} width="960" height="540" aria-label="Live 2D animation preview"/>}
 <button type="button" className="primary" disabled={recording} onClick={()=>{if(characterAssetId&&(!characterImage||loadedCharacterAssetId!==characterAssetId)){setError(characterImageError||"Wait for the character reference to finish loading.");return;}record(duration);}}>{recording?"Rendering…":"Render WebM"}</button>
 {clip&&<><video controls src={url}/><button type="button" onClick={()=>download(clip,"nyx-"+preset+"-animation.webm")}>Download WebM</button><button type="button" className="primary" disabled={busy} onClick={save}>{busy?"Saving…":"Save animation in NYX"}</button></>}
 </>}{error&&<div className="nyx-animation-error" role="alert">{error}</div>}{status&&<div className="nyx-animation-status" role="status">{status}</div>}
 </section>;
}
