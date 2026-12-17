import React, { useEffect, useMemo, useRef, useState } from "react";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";
import { listProjectAssets, saveProjectAsset } from "./ProjectAssets";
import { buildGameFile, createGameHtml, GAME_MODES } from "./GameStudioEngine";
import { supabase } from "../lib/supabase";

function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);}
function injectGameSelfTestBridge(source){
 const bridge='<script>window.addEventListener("message",async function(event){if(event.source!==window.parent||event.data?.type!=="NYX_GAME_SELF_TEST")return;try{if(typeof window.NYX_GAME_SELF_TEST!=="function")throw new Error("The game does not expose NYX_GAME_SELF_TEST.");const report=await window.NYX_GAME_SELF_TEST();window.parent.postMessage({type:"NYX_GAME_SELF_TEST_RESULT",report:report},"*");}catch(error){window.parent.postMessage({type:"NYX_GAME_SELF_TEST_ERROR",message:String(error?.message||error)},"*");}});</script>';
 return /<\/body>/i.test(source)?source.replace(/<\/body>/i,bridge+"</body>"):source+bridge;
}
function fileName(value){return String(value||"nyx-game").normalize("NFKD").replace(/[^a-z0-9_-]+/gi,"-").replace(/^-+|-+$/g,"").slice(0,65)||"nyx-game";}
export default function GameProductionWorkspace({projectId,onProjectSaved,onOperationCompleted,onOperationFailed,execution,brainMode=false,projectAssets=[]}){
 const handledExecution=useRef("");
 const gameFrameRef=useRef(null);
 const [runtimeCheck,setRuntimeCheck]=useState(null);
 const [brainGameAssetId,setBrainGameAssetId]=useState(null);
 useEffect(()=>{
  if(!brainMode||!projectId)return;
  let cancelled=false;
  const asset=[...(projectAssets||[])].filter(item=>
   item.mime_type==="text/html"&&item.metadata?.artifactType==="playable_html"&&item.signedUrl
  ).sort((a,b)=>new Date(b.created_at||0)-new Date(a.created_at||0))[0];
  if(!asset){setBrainGameAssetId(null);setPreviewHtml("");setPreview(false);setStatus("Your saved playable game will appear here after NYX finishes creating it.");return;}
  setBrainGameAssetId(asset.id);
  (async()=>{
   try{
    const response=await fetch(asset.signedUrl);
    if(!response.ok)throw new Error("NYX could not reopen the saved game from Project Files.");
    const source=await response.text();
    if(!/^\s*(?:<!doctype html|<html[\s>])/i.test(source)||!/<canvas\b/i.test(source))throw new Error("The saved Game Studio file is not a playable HTML5 canvas game.");
    if(cancelled)return;
    setTitle(String(asset.file_name||"NYX game").replace(/\.html$/i,""));
    setRuntimeCheck(null);setPreviewHtml(injectGameSelfTestBridge(source));setPreview(true);
    setStatus("NYX's saved game is loaded. Play it below; the original Project Files asset remains unchanged.");
   }catch(error){if(!cancelled){setError(error.message||"NYX could not load the saved game.");setPreview(false);}}
  })();
  return()=>{cancelled=true;};
 },[brainMode,projectId,projectAssets]);

 const [title,setTitle]=useState("My NYX Game"),[mode,setMode]=useState("collect"),[instructions,setInstructions]=useState("Move with arrow keys or WASD. Collect the glowing target and avoid hazards."),[difficulty,setDifficulty]=useState("normal"),[playerColor,setPlayerColor]=useState("#a78bfa"),[goalColor,setGoalColor]=useState("#fbbf24");
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState(""),[preview,setPreview]=useState(false),[previewHtml,setPreviewHtml]=useState("");
 const options=useMemo(()=>({title,mode,instructions,difficulty,playerColor,goalColor}),[title,mode,instructions,difficulty,playerColor,goalColor]);
 useEffect(()=>{
  const handleMessage=async event=>{
   if(event.source!==gameFrameRef.current?.contentWindow)return;
   if(event.data?.type==="NYX_GAME_SELF_TEST_RESULT"){
    const report=event.data.report||{};
    const required=["canvasReady","controlsReady","gameLoopReady","stateTransitions","restartWorks"];
    const passed=required.every(key=>report[key]===true);
    setRuntimeCheck({passed,report,saving:true});
    try{
     if(!brainGameAssetId)throw new Error("The saved game asset ID is not available.");
     const {data,error}=await supabase.functions.invoke("nyx-brain",{body:{action:"confirm_game_runtime",assetId:brainGameAssetId,report}});
     if(error||data?.error||data?.success!==true)throw new Error(data?.error||error?.message||"NYX could not save the runtime report.");
     setRuntimeCheck({passed,report,persisted:true});
     setStatus(passed?"Browser self-test passed and its report was saved to the Brain deliverable.":"Browser self-test failed; the failure report was saved to the Brain deliverable.");
    }catch(error){
     setRuntimeCheck({passed,report,persisted:false,error:error.message||"Runtime report could not be saved."});
     setStatus("Browser self-test "+(passed?"passed":"failed")+", but its report could not be saved: "+(error.message||"unknown error"));
    }
   }else if(event.data?.type==="NYX_GAME_SELF_TEST_ERROR"){
    const report={canvasReady:false,controlsReady:false,gameLoopReady:false,stateTransitions:false,restartWorks:false,error:String(event.data.message||"Game self-test failed.")};
    setRuntimeCheck({passed:false,report,saving:true});
    try{
     if(!brainGameAssetId)throw new Error("The saved game asset ID is not available.");
     const {data,error}=await supabase.functions.invoke("nyx-brain",{body:{action:"confirm_game_runtime",assetId:brainGameAssetId,report}});
     if(error||data?.error||data?.success!==true)throw new Error(data?.error||error?.message||"NYX could not save the runtime report.");
     setRuntimeCheck({passed:false,report,persisted:true});
    }catch(error){setRuntimeCheck({passed:false,report,persisted:false,error:error.message||"Runtime report could not be saved."});}
    setStatus("Browser self-test failed: "+String(event.data.message||"Game self-test failed."));
   }
  };
  window.addEventListener("message",handleMessage);
  return()=>window.removeEventListener("message",handleMessage);
 },[brainGameAssetId]);

 const requestGameSelfTest=()=>{
  setRuntimeCheck({running:true});
  setStatus("Running the saved game's browser self-test…");
  gameFrameRef.current?.contentWindow?.postMessage({type:"NYX_GAME_SELF_TEST"},"*");
 };

 const html=useMemo(()=>createGameHtml(options),[options]),name=fileName(title);
 useEffect(()=>{
  if(!execution?.id||execution.studioId!=="games"||handledExecution.current===execution.id)return;
  const op=(execution.plan?.operations||[]).find(item=>item.studioId==="games"&&["create_document","create_game","create_level","implement_mechanics","test_game"].includes(item.operation));
  if(!op)return;
  handledExecution.current=execution.id;
  const p=op.parameters||{};
  const requireOperationTag=(execution.allOperations||execution.plan?.operations||[]).length>1;
  if(op.operation==="create_document"){
   const concept=(execution.output?.deliverables||[]).find(item=>
    typeof item.content==="string"&&item.content.trim()&&((item.studioId==="games"||/game|concept|mechanic|level/i.test(String(item.type||"")+" "+String(item.title||"")))&&(!requireOperationTag||(item.studioId==="games"&&item.operation===op.operation))&&(!item.operation||item.operation===op.operation))
   );
   if(!concept){const reason="Games Studio did not receive a complete game concept. No placeholder document was saved.";setError(reason);onOperationFailed?.({studioId:"games",operation:op.operation,error:reason,message:"Games Studio could not create a verified concept deliverable. Independent studios will continue."});return;}
   if(!projectId){const reason="Open a NYX project before saving the game concept.";setError(reason);onOperationFailed?.({studioId:"games",operation:op.operation,error:reason});return;}
   const conceptTitle=String(concept.title||p.title||"A Small Beginning — Game Concept");
   setTitle(conceptTitle);
   setBusy(true);setError("");setStatus("Saving the complete game concept to NYX Project Files…");
   const file=new File([concept.content],fileName(conceptTitle)+".md",{type:"text/markdown;charset=utf-8"});
   saveProjectAsset({projectId,studioId:"games",file,assetType:"document",metadata:{deliverableType:"game-concept",title:conceptTitle,engine:"NYX Games Studio",createdFromChat:true,productionRunId:execution.productionRunId||null,studioExecutionId:execution.id,studioOperation:op.operation}})
    .then(async asset=>{await confirmStudioAssetHandoff(onProjectSaved, asset,execution.id);setStatus("Game concept saved to NYX Project Files.");})
    .catch(err=>{const reason=err.message||"Game concept could not be saved.";setError(reason);onOperationFailed?.({studioId:"games",operation:op.operation,error:reason});})
    .finally(()=>setBusy(false));
   return;
  }
  if(op.operation==="test_game"){
   if(!projectId){const reason="Testing needs a saved NYX game project.";setError(reason);onOperationFailed?.({studioId:"games",operation:op.operation,error:reason});return;}
   (async()=>{
    setBusy(true);setError("");setStatus("Opening the latest saved playable game…");
    try{
     const assets=await listProjectAssets({projectId,studioId:"games"});
     const savedGame=assets.filter(asset=>asset.asset_type==="document"&&asset.metadata?.deliverableType==="playable-html5-game"&&asset.signedUrl)
      .sort((a,b)=>new Date(b.created_at||0)-new Date(a.created_at||0))[0];
     if(!savedGame)throw new Error("No saved playable game was found in this project. Create a game first.");
     const response=await fetch(savedGame.signedUrl);
     if(!response.ok)throw new Error("NYX could not reopen the saved game for testing.");
     const source=await response.text();
     const normalizedSource=source.trim().toLowerCase();
     if(!normalizedSource.startsWith("<!doctype html")&&!normalizedSource.startsWith("<html"))throw new Error("The saved game file is not a valid standalone HTML game.");
     const savedName=String(savedGame.file_name||title);
     setTitle(savedName.toLowerCase().endsWith(".html")?savedName.slice(0,-5):savedName);
     setPreviewHtml(source);setPreview(true);
     setStatus("Saved game opened in the preview. Play through it to check the controls and gameplay; automated gameplay assertions are not available yet.");
     onOperationCompleted?.({studioId:"games",operation:"test_game"});
    }catch(err){setError(err.message||"NYX could not open the saved game for testing.");onOperationFailed?.({studioId:"games",operation:"test_game",error:err.message||"Saved game test failed.",message:"Games Studio could not open the saved playable project. Independent stages will continue; dependent stages will be skipped."});}
    finally{setBusy(false);}
   })();
   return;
  }
  const next={title:String(p.title||title),mode:String(p.mode||p.gameMode||mode),instructions:String(p.instructions||p.mechanics||instructions),difficulty:String(p.difficulty||difficulty),playerColor,goalColor};
  const validMode=GAME_MODES.some(item=>item.id===next.mode)?next.mode:"collect";
  next.mode=validMode;setTitle(next.title);setMode(next.mode);setInstructions(next.instructions);setDifficulty(next.difficulty);
  const generated=buildGameFile(next);setPreviewHtml(generated);setPreview(true);setStatus("Playable game generated from your chat instruction. Saving it to NYX…");
  if(projectId){setBusy(true);const file=new File([generated],fileName(next.title)+".html",{type:"text/html;charset=utf-8"});
   saveProjectAsset({projectId,studioId:"games",file,assetType:"document",metadata:{deliverableType:"playable-html5-game",gameMode:next.mode,difficulty:next.difficulty,engine:"NYX Canvas 2D",standalone:true,createdFromChat:true,productionRunId:execution.productionRunId||null,studioExecutionId:execution.id,studioOperation:op.operation}})
    .then(async asset=>{await confirmStudioAssetHandoff(onProjectSaved, asset,execution.id);setStatus("Playable game generated from chat and saved to NYX Project Files.");})
    .catch(err=>{const reason=err.message||"Game generated but could not be saved.";setError(reason);onOperationFailed?.({studioId:"games",operation:op.operation,error:reason});})
    .finally(()=>setBusy(false));
  }else {const reason="No project is available to save the generated game.";setStatus(reason);onOperationFailed?.({studioId:"games",operation:op.operation,error:reason});}
 },[execution,projectId,onProjectSaved]);
 const save=async()=>{setError("");setStatus("");if(!projectId){setError("Send a message in this studio first so NYX can create your project.");return;}setBusy(true);try{const file=new File([buildGameFile(options)],name+".html",{type:"text/html;charset=utf-8"});const asset=await saveProjectAsset({projectId,studioId:"games",file,assetType:"document",metadata:{deliverableType:"playable-html5-game",gameMode:mode,difficulty,engine:"NYX Canvas 2D",standalone:true}});await confirmStudioAssetHandoff(onProjectSaved, asset);setStatus("Playable game saved to NYX Project Files.");}catch(err){setError(err.message||"NYX could not save the game.");}finally{setBusy(false);}};
 return <section className="nyx-game-workspace" aria-label="Game production workspace">
 <style>{`
 .nyx-game-workspace{margin:10px 12px 12px;padding:13px;border:1px solid #49365f;border-radius:13px;background:#120d1a;color:#eee6f7}
 .nyx-game-workspace h2{margin:0 0 5px;font-size:15px}.nyx-game-workspace p{margin:0 0 11px;color:#aa9ab9;font-size:11px;line-height:1.5}
 .nyx-game-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}.nyx-game-workspace label{display:block;margin:8px 0 5px;color:#cbb9db;font-size:10px}
 .nyx-game-workspace input,.nyx-game-workspace textarea,.nyx-game-workspace select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #49365f;border-radius:8px;background:#0b0712;color:white;font:inherit;font-size:12px}
 .nyx-game-workspace textarea{min-height:65px}.nyx-game-workspace button{margin:9px 7px 0 0;border:1px solid #60447a;border-radius:8px;padding:9px 11px;background:#241832;color:#eee1ff;font-size:11px}
 .nyx-game-workspace button.primary{background:#7137a5;border-color:#9b63c8}.nyx-game-preview{width:100%;height:430px;margin-top:12px;border:1px solid #60447a;border-radius:10px;background:#0b0712}
 .nyx-game-status{margin-top:9px;color:#b9edc9;font-size:11px}.nyx-game-error{margin-top:9px;color:#ffb4c5;font-size:11px}
 @media(max-width:390px){.nyx-game-grid{grid-template-columns:1fr}.nyx-game-preview{height:370px}}
 `}</style>
 <h2>{brainMode?"Your NYX game":"Game production"}</h2>
 {brainMode?<p>Games created from your chat requests are saved here automatically. Play the latest verified game below.</p>:<>
 <p>Build a playable 2D browser game, test it here, then download a standalone HTML game or save it into NYX.</p>
 <label htmlFor="nyx-game-title">Game title</label><input id="nyx-game-title" value={title} onChange={e=>setTitle(e.target.value)}/>
 <div className="nyx-game-grid"><div><label htmlFor="nyx-game-mode">Game style</label><select id="nyx-game-mode" value={mode} onChange={e=>setMode(e.target.value)}>{GAME_MODES.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></div>
 <div><label htmlFor="nyx-game-difficulty">Difficulty</label><select id="nyx-game-difficulty" value={difficulty} onChange={e=>setDifficulty(e.target.value)}><option value="easy">Easy</option><option value="normal">Normal</option><option value="hard">Hard</option></select></div>
 <div><label htmlFor="nyx-game-player-color">Player colour</label><input id="nyx-game-player-color" type="color" value={playerColor} onChange={e=>setPlayerColor(e.target.value)}/></div><div><label htmlFor="nyx-game-goal-color">Target colour</label><input id="nyx-game-goal-color" type="color" value={goalColor} onChange={e=>setGoalColor(e.target.value)}/></div></div>
 <label htmlFor="nyx-game-instructions">Game instructions</label><textarea id="nyx-game-instructions" value={instructions} onChange={e=>setInstructions(e.target.value)}/>
 <button type="button" className="primary" onClick={()=>{setPreviewHtml(html);setPreview(true);}}>Preview playable game</button><button type="button" onClick={()=>download(buildGameFile(options),name+".html")}>Download HTML5 game</button><button type="button" className="primary" disabled={busy} onClick={save}>{busy?"Saving…":"Save game in NYX"}</button>
 </>}
 {preview&&<iframe ref={gameFrameRef} className="nyx-game-preview" title={title+" playable preview"} sandbox="allow-scripts" srcDoc={brainMode?previewHtml||html:previewHtml||html} onLoad={brainMode?requestGameSelfTest:undefined}/>}
 {brainMode&&previewHtml&&<a href={projectAssets.find(item=>item.mime_type==="text/html"&&item.metadata?.artifactType==="playable_html")?.signedUrl||undefined} download={title+".html"} style={{display:"inline-block",marginTop:8,color:"#d9b8ff"}}>Download saved game</a>}
 {brainMode&&runtimeCheck&&<div className={runtimeCheck.passed?"nyx-game-status":"nyx-game-error"} role="status">{runtimeCheck.running?"Browser self-test running…":runtimeCheck.saving?"Saving runtime report…":runtimeCheck.passed&&runtimeCheck.persisted?"Browser self-test passed and report saved.":runtimeCheck.passed?"Browser self-test passed locally; "+(runtimeCheck.error||"report not saved.") :runtimeCheck.error||"Runtime verification did not pass."}</div>}
 {brainMode&&preview&&<button type="button" onClick={requestGameSelfTest}>Run game self-test again</button>}
 {error&&<div className="nyx-game-error" role="alert">{error}</div>}{status&&<div className="nyx-game-status" role="status">{status}</div>}
 </section>;
}
