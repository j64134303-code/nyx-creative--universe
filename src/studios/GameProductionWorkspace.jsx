import React, { useEffect, useMemo, useRef, useState } from "react";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";
import { listProjectAssets, saveProjectAsset } from "./ProjectAssets";
import { buildGameFile, createGameHtml, GAME_MODES } from "./GameStudioEngine";
import { createGame3DHtml, buildGame3DFile } from "./Game3DEngine.js";
import { createGameSceneBlueprint, GAME_3D_OBJECT_LIBRARY, addGameSceneObject, updateGameSceneObject, removeGameSceneObject } from "./GameSceneBuilder.js";
import { createGameAdaptationHtml } from "./GameAdaptationEngine.js";
import { createGameProjectSpec, assessGameBuildRequirements, buildGameProductionPlan, buildGamePlayerGuide, buildGamePublishingPlan } from "./GameCreationArchitecture.js";
import { GAME_RUNTIME_SYSTEMS } from "./GameRuntimeSystems.js";
import { createGameMultiplayerTransport } from "./GameMultiplayerTransport.js";
import { applyGameMaturityGate } from "./GameMaturityGate.js";

function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);}
function fileName(value){return String(value||"nyx-game").normalize("NFKD").replace(/[^a-z0-9_-]+/gi,"-").replace(/^-+|-+$/g,"").slice(0,65)||"nyx-game";}
async function saveGameSupportFiles({projectId,spec,assessment,execution,onProjectSaved}){
 const base=fileName(spec.title);
 const records=[
  {name:base+"-project-spec.json",content:JSON.stringify({spec,buildAssessment:assessment},null,2),type:"application/json",deliverableType:"game-project-spec"},
  {name:base+"-runtime-systems.json",content:JSON.stringify({runtimeSystems:spec.runtimeSystems||[],catalog:GAME_RUNTIME_SYSTEMS},null,2),type:"application/json",deliverableType:"game-runtime-systems"},
  {name:base+"-scene-blueprint.json",content:JSON.stringify(spec.sceneBlueprint||{},null,2),type:"application/json",deliverableType:"game-scene-blueprint"},
  {name:base+"-production-blueprint.md",content:buildGameProductionPlan(spec,assessment),type:"text/markdown;charset=utf-8",deliverableType:"game-production-blueprint"},
  {name:base+"-player-guide.md",content:buildGamePlayerGuide(spec),type:"text/markdown;charset=utf-8",deliverableType:"game-player-guide"},
  {name:base+"-publishing-plan.md",content:buildGamePublishingPlan(spec),type:"text/markdown;charset=utf-8",deliverableType:"game-publishing-plan"}
 ];
 const assets=await Promise.all(records.map(record=>saveProjectAsset({projectId,studioId:"games",file:new File([record.content],record.name,{type:record.type}),assetType:"document",metadata:{deliverableType:record.deliverableType,title:spec.title,gameSpecVersion:spec.schemaVersion,buildStatus:assessment.status,productionRunId:execution?.productionRunId||null,studioExecutionId:execution?.id||null}})));
 for(const asset of assets) await confirmStudioAssetHandoff(onProjectSaved,asset,execution?.id);
 return assets;
}
export default function GameProductionWorkspace({projectId,onProjectSaved,onOperationCompleted,onOperationFailed,execution}){
 const handledExecution=useRef("");
 const multiplayerRef=useRef(null),gameFrameRef=useRef(null),pressedKeysRef=useRef(new Set());
 const [onlineStatus,setOnlineStatus]=useState("Offline"),[roomCode,setRoomCode]=useState(""),[joinCode,setJoinCode]=useState(""),[roomState,setRoomState]=useState(null),[roomCapacity,setRoomCapacity]=useState("12"),[elasticCapacity,setElasticCapacity]=useState(true),[onlineError,setOnlineError]=useState(""),[networkUserId,setNetworkUserId]=useState("");
 const [scene,setScene]=useState(()=>createGameSceneBlueprint({biome:"forest",lighting:"daylight",gravity:9.81,objects:[{id:"tree-1",type:"tree",x:-4,z:-9,scaleX:1.2,scaleY:1.5,scaleZ:1.2},{id:"crystal-1",type:"crystal",x:2,z:-13,color:"#63d9ed"},{id:"building-1",type:"building",x:5,z:-18,scaleX:2,scaleY:2,scaleZ:2},{id:"lamp-1",type:"lamp",x:-2,z:-20}]})),[selectedSceneObject,setSelectedSceneObject]=useState("tree-1");
 const [ageRating,setAgeRating]=useState("unrated"),[contentDescriptors,setContentDescriptors]=useState(""),[maturityScenesJson,setMaturityScenesJson]=useState("[]");
 const maturityInput=useMemo(()=>{let scenes=[];try{const parsed=JSON.parse(maturityScenesJson||"[]");if(Array.isArray(parsed))scenes=parsed;}catch{}return {ageRating,contentDescriptors:contentDescriptors.split(",").map(v=>v.trim()).filter(Boolean),scenes,adultGame:ageRating==="18+"};},[ageRating,contentDescriptors,maturityScenesJson]);
 const [dimension,setDimension]=useState("2d"),[title,setTitle]=useState("My NYX Game"),[mode,setMode]=useState("collect"),[instructions,setInstructions]=useState("Move with arrow keys or WASD. Collect the glowing target and avoid hazards."),[difficulty,setDifficulty]=useState("normal"),[playerColor,setPlayerColor]=useState("#a78bfa"),[goalColor,setGoalColor]=useState("#fbbf24");
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState(""),[preview,setPreview]=useState(false),[previewHtml,setPreviewHtml]=useState("");
 const options=useMemo(()=>({title,mode,instructions,difficulty,playerColor,goalColor,scene}),[title,mode,instructions,difficulty,playerColor,goalColor,scene]);
 const ensureTransport=()=>{if(!multiplayerRef.current)multiplayerRef.current=createGameMultiplayerTransport({onStatus:setOnlineStatus,onEvent:event=>{if(event.type==="connected"){setNetworkUserId(event.userId);gameFrameRef.current?.contentWindow?.postMessage({type:"NYX_GAME_SET_LOCAL_ID",userId:event.userId},"*");}if(event.type==="room-event"){if(event.payload?.type==="session:started")setOnlineStatus("Game started");if(event.payload?.type==="player:left")gameFrameRef.current?.contentWindow?.postMessage({type:"NYX_GAME_REMOTE_LEAVE",userId:event.payload.userId},"*");if(["player:joined","player:left","session:started"].includes(event.payload?.type))multiplayerRef.current?.getState().then(setRoomState).catch(()=>{});}if(event.type==="game-input"){gameFrameRef.current?.contentWindow?.postMessage({type:"NYX_GAME_REMOTE_INPUT",payload:event.payload},"*");setOnlineStatus("Live player input received");}}});return multiplayerRef.current;};
 useEffect(()=>()=>{void multiplayerRef.current?.close();},[]);
 useEffect(()=>{const receive=e=>{if(e.source!==gameFrameRef.current?.contentWindow||e.data?.type!=="NYX_GAME_LOCAL_INPUT")return;if(roomCode&&roomState?.status==="active"){const key=String(e.data.key||"");if(e.data.pressed)pressedKeysRef.current.add(key);else pressedKeysRef.current.delete(key);}};window.addEventListener("message",receive);return()=>window.removeEventListener("message",receive);},[roomCode,roomState?.status]);
 useEffect(()=>{if(preview&&networkUserId)gameFrameRef.current?.contentWindow?.postMessage({type:"NYX_GAME_SET_LOCAL_ID",userId:networkUserId},"*");},[preview,networkUserId]);
 useEffect(()=>{if(!roomCode||roomState?.status!=="active")return;const timer=setInterval(()=>{multiplayerRef.current?.sendInput({keys:[...pressedKeysRef.current]});},50);return()=>clearInterval(timer);},[roomCode,roomState?.status]);
 const connectOnline=()=>{setOnlineError("");ensureTransport().connect();};
 const createOnlineRoom=async()=>{try{setOnlineError("");const transport=ensureTransport();const result=await transport.createRoom({title,maxPlayers:Number(roomCapacity)||12,elastic:elasticCapacity,allowSpectators:true,teamCount:2});setRoomCode(result.roomCode);setRoomState(await transport.getState());setPreviewHtml(html);setPreview(true);setOnlineStatus("Room "+result.roomCode+" created");}catch(e){setOnlineError(e.message||"Could not create online room.");}};
 const joinOnlineRoom=async()=>{try{setOnlineError("");const transport=ensureTransport();const result=await transport.joinRoom(joinCode);setRoomCode(joinCode.trim().toUpperCase());setRoomState(await transport.getState());setPreviewHtml(html);setPreview(true);setOnlineStatus("Joined room "+joinCode.trim().toUpperCase());}catch(e){setOnlineError(e.message||"Could not join online room.");}};
 const startOnlineGame=async()=>{try{await ensureTransport().start();setRoomState(await ensureTransport().getState());setPreviewHtml(html);setPreview(true);setOnlineStatus("Game started");}catch(e){setOnlineError(e.message||"Could not start the game.");}};
 const leaveOnlineRoom=async()=>{try{await ensureTransport().leave();setRoomCode("");setRoomState(null);setOnlineStatus("Left online room");}catch(e){setOnlineError(e.message||"Could not leave room.");}};
 const html=useMemo(()=>applyGameMaturityGate(dimension==="3d"?createGame3DHtml(options):createGameHtml(options),{...maturityInput,title}),[options,dimension,maturityInput,title]),name=fileName(title);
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
     const savedGame=assets.filter(asset=>asset.asset_type==="document"&&(asset.metadata?.deliverableType==="playable-html5-game"||asset.metadata?.deliverableType==="playable-html5-3d-prototype"||asset.metadata?.deliverableType==="playable-html5-adaptation-prototype")&&asset.signedUrl)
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
  const projectSpec=createGameProjectSpec({title:next.title,brief:p.brief||p.prompt||p.idea||p.request||p.concept||p.description||p.story||p.mechanics||p.theme||next.instructions,genres:p.genres||p.genre,gameMode:p.gameMode||p.mode,experienceType:p.experienceType,worldScale:p.worldScale,camera:p.camera,artDirection:p.artDirection,audience:p.audience,playerMode:p.playerMode,multiplayer:p.multiplayer,requires3D:p.requires3D||dimension==="3d",sceneBlueprint:(p.requires3D||dimension==="3d")?scene:null,features:p.features,targetPlatforms:p.targetPlatforms||p.platforms||["browser"],coreMechanics:p.mechanics,sourceUniverse:p.sourceUniverse||p.sourceTitle,sourceTitle:p.sourceTitle,sourceType:p.sourceType||p.adaptationType,sourceMaterial:p.sourceMaterial,adaptationDirection:p.adaptationDirection,gameplayIdea:p.gameplayIdea,rightsStatus:p.rightsStatus,adultGame:p.adultGame||maturityInput.adultGame,matureContent:p.matureContent,ageRating:p.ageRating||ageRating,contentDescriptors:p.contentDescriptors||maturityInput.contentDescriptors,scenes:p.maturityScenes||maturityInput.scenes,monetization:p.monetization});
  const buildAssessment=assessGameBuildRequirements(projectSpec);
  const isAdaptation=buildAssessment.browserAdaptationStarterAvailable;
  next.mode=projectSpec.gameMode;
  const validMode=GAME_MODES.some(item=>item.id===next.mode)?next.mode:mode;
  next.mode=validMode;setTitle(next.title);setMode(next.mode);setInstructions(next.instructions);setDifficulty(next.difficulty);
  if(buildAssessment.requiresEngineAdapter){
   if(!projectId){const reason="This game requires additional engine/platform capabilities and a NYX project to save its build specification. No playable build was claimed.";setStatus(reason);onOperationFailed?.({studioId:"games",operation:op.operation,error:reason});return;}
   setBusy(true);setPreview(false);setError("");setStatus("Preparing the game production blueprint, player guide and publishing plan…");
   const is3D=buildAssessment.browser3DStarterAvailable;setDimension(is3D?"3d":"2d");
   const adaptationOptions={...next,brief:projectSpec.brief,sourceTitle:projectSpec.adaptation.sourceTitle,sourceType:projectSpec.adaptation.sourceType,adaptation:projectSpec.adaptation,rightsReviewRequired:projectSpec.adaptation.rightsReviewRequired,scenes:p.scenes||p.storyScenes||p.storyboard?.scenes||p.chapters||p.levels||p.story?.scenes||[],startSceneId:p.startSceneId||p.startScene||""};
   const prototypeHtml=applyGameMaturityGate(isAdaptation?createGameAdaptationHtml(adaptationOptions):(is3D?createGame3DHtml({...next,scene}):(buildAssessment.browser2DStarterAvailable?createGameHtml(next):"")),{...projectSpec.maturity,title:next.title});
   const prototypeType=isAdaptation?"playable-html5-adaptation-prototype":(is3D?"playable-html5-3d-prototype":"playable-html5-game");
   const prototypeSuffix=isAdaptation?"-adaptation-prototype":(is3D?"-3d-prototype":"-2d-prototype");
   const prototypeSave=prototypeHtml?saveProjectAsset({projectId,studioId:"games",file:new File([prototypeHtml],fileName(next.title)+prototypeSuffix+".html",{type:"text/html;charset=utf-8"}),assetType:"document",metadata:{deliverableType:prototypeType,engine:isAdaptation?"NYX Branching Adaptation Engine":(is3D?"NYX WebGL 3D Starter":"NYX Canvas 2D"),standalone:true,prototypeOnly:true,rightsReviewRequired:Boolean(projectSpec.adaptation?.rightsReviewRequired),gameSpecVersion:projectSpec.schemaVersion,genres:projectSpec.genres,targetPlatforms:projectSpec.targetPlatforms,productionRunId:execution.productionRunId||null,studioExecutionId:execution.id,studioOperation:op.operation}}):Promise.resolve(null);
   Promise.all([prototypeSave,saveGameSupportFiles({projectId,spec:projectSpec,assessment:buildAssessment,execution,onProjectSaved})])
    .then(async ([prototypeAsset])=>{if(prototypeAsset){await confirmStudioAssetHandoff(onProjectSaved,prototypeAsset,execution.id);setPreviewHtml(prototypeHtml);setPreview(true);}const reason=(prototypeAsset?"Playable "+(isAdaptation?"creative adaptation":(is3D?"3D":"2D"))+" browser prototype, ":"")+"Game production blueprint, project specification, player guide and publishing plan saved. "+(prototypeAsset?"This is a vertical-slice prototype, not the finished requested game. ":"No playable build is available yet. ")+"Remaining production adapters: "+buildAssessment.adapterRequirements.join("; ")+".";
     setStatus(reason);onOperationFailed?.({studioId:"games",operation:op.operation,error:reason});})
    .catch(err=>{const reason=err.message||"Game production package could not be saved.";setError(reason);onOperationFailed?.({studioId:"games",operation:op.operation,error:reason});})
    .finally(()=>setBusy(false));
   return;
  }
  const is3D=buildAssessment.browser3DStarterAvailable;setDimension(is3D?"3d":"2d");
  const adaptationOptions={...next,brief:projectSpec.brief,sourceTitle:projectSpec.adaptation.sourceTitle,sourceType:projectSpec.adaptation.sourceType,adaptation:projectSpec.adaptation,rightsReviewRequired:projectSpec.adaptation.rightsReviewRequired,scenes:p.scenes||p.storyScenes||p.storyboard?.scenes||p.chapters||p.levels||p.story?.scenes||[],startSceneId:p.startSceneId||p.startScene||""};
  const generated=applyGameMaturityGate(isAdaptation?createGameAdaptationHtml(adaptationOptions):(is3D?createGame3DHtml({...next,scene}):createGameHtml(next)),{...projectSpec.maturity,title:next.title});setPreviewHtml(generated);setPreview(true);setStatus((is3D?"Playable 3D browser prototype":"Playable browser prototype")+" generated. Saving the game, player guide and publishing plan to NYX…");
  if(projectId){setBusy(true);const file=new File([generated],fileName(next.title)+(isAdaptation?"-adaptation-prototype.html":(is3D?"-3d-prototype.html":".html")),{type:"text/html;charset=utf-8"});
   Promise.all([
    saveProjectAsset({projectId,studioId:"games",file,assetType:"document",metadata:{deliverableType:isAdaptation?"playable-html5-adaptation-prototype":(is3D?"playable-html5-3d-prototype":"playable-html5-game"),gameMode:next.mode,difficulty:next.difficulty,engine:isAdaptation?"NYX Branching Adaptation Engine":(is3D?"NYX WebGL 3D Starter":"NYX Canvas 2D"),standalone:true,prototypeOnly:isAdaptation||is3D,rightsReviewRequired:Boolean(projectSpec.adaptation?.rightsReviewRequired),createdFromChat:true,gameSpecVersion:projectSpec.schemaVersion,genres:projectSpec.genres,targetPlatforms:projectSpec.targetPlatforms,productionRunId:execution.productionRunId||null,studioExecutionId:execution.id,studioOperation:op.operation}}),
    saveGameSupportFiles({projectId,spec:projectSpec,assessment:buildAssessment,execution,onProjectSaved})
   ])
    .then(async ([asset])=>{await confirmStudioAssetHandoff(onProjectSaved,asset,execution.id);setStatus("Playable game prototype, player instructions and publishing plan saved to NYX Project Files.");})
    .catch(err=>{const reason=err.message||"Game generated but could not be saved. One or more supporting game files may also need to be checked.";setError(reason);onOperationFailed?.({studioId:"games",operation:op.operation,error:reason});})
    .finally(()=>setBusy(false));
  }else {const reason="No project is available to save the generated game.";setStatus(reason);onOperationFailed?.({studioId:"games",operation:op.operation,error:reason});}
 },[execution,projectId,onProjectSaved]);
 const save=async()=>{setError("");setStatus("");if(!projectId){setError("Send a message in this studio first so NYX can create your project.");return;}setBusy(true);try{const spec=createGameProjectSpec({title,brief:instructions,requires3D:dimension==="3d",sceneBlueprint:dimension==="3d"?scene:null,ageRating,adultGame:ageRating==="18+",contentDescriptors:maturityInput.contentDescriptors,scenes:maturityInput.scenes,targetPlatforms:["browser"]});const assessment=assessGameBuildRequirements(spec);const is3D=assessment.browser3DStarterAvailable;if(!is3D&&!assessment.browser2DStarterAvailable){setError("This game idea needs a different engine or gameplay system. Send the full idea through the NYX chatbox so its production blueprint and required adapters can be prepared.");setBusy(false);return;}const generated=applyGameMaturityGate(is3D?createGame3DHtml(options):createGameHtml(options),{...maturityInput,title});const file=new File([generated],name+(is3D?"-3d-prototype.html":".html"),{type:"text/html;charset=utf-8"});const [asset]=await Promise.all([saveProjectAsset({projectId,studioId:"games",file,assetType:"document",metadata:{deliverableType:is3D?"playable-html5-3d-prototype":"playable-html5-game",gameMode:mode,difficulty,engine:is3D?"NYX WebGL 3D Starter":"NYX Canvas 2D",standalone:true,prototypeOnly:is3D||assessment.requiresEngineAdapter,rightsReviewRequired:Boolean(spec.adaptation?.rightsReviewRequired),gameSpecVersion:spec.schemaVersion,targetPlatforms:spec.targetPlatforms}}),saveGameSupportFiles({projectId,spec,assessment,onProjectSaved})]);await confirmStudioAssetHandoff(onProjectSaved,asset);setStatus("Playable game prototype, player instructions and publishing plan saved to NYX Project Files.");}catch(err){setError(err.message||"NYX could not save the game and its supporting guides.");}finally{setBusy(false);}};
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
 <h2>Online multiplayer server</h2><p>Authenticated game rooms with server-checked membership, player slots, teams, late-join rules and private live broadcasts. Online play requires an internet connection and a signed-in NYX account. Live input relay is wired to the standard 2D canvas and the 3D exploration starter. The 3D starter supports orbit camera, jumping and remote avatar input; advanced genres still need dedicated adapters, and server-authoritative physics/load testing remain future gates.</p>
 <div className="nyx-game-grid"><div><label htmlFor="nyx-game-room-capacity">Room capacity</label><input id="nyx-game-room-capacity" type="number" min="2" value={roomCapacity} disabled={elasticCapacity} onChange={e=>setRoomCapacity(e.target.value)}/></div><div><label htmlFor="nyx-game-elastic">Capacity policy</label><select id="nyx-game-elastic" value={elasticCapacity?"elastic":"creator"} onChange={e=>setElasticCapacity(e.target.value==="elastic")}><option value="creator">Creator-defined</option><option value="elastic">Elastic (no NYX cap)</option></select></div></div>
 <button type="button" onClick={connectOnline}>Connect online</button><button type="button" className="primary" onClick={createOnlineRoom}>Create room</button>
 <label htmlFor="nyx-game-join-code">Join a room code</label><div className="nyx-game-grid"><input id="nyx-game-join-code" value={joinCode} onChange={e=>setJoinCode(e.target.value.toUpperCase())} placeholder="Enter room code"/><button type="button" onClick={joinOnlineRoom}>Join room</button></div>
 {roomCode&&<><div className="nyx-game-status">Room code: <strong>{roomCode}</strong></div><button type="button" className="primary" onClick={startOnlineGame}>Host: start game</button><button type="button" onClick={leaveOnlineRoom}>Leave room</button></>}
 <div className="nyx-game-status" role="status">{onlineStatus}</div>{roomState?.players&&<div className="nyx-game-status">Players connected: {roomState.players.filter(p=>p.connected&&p.role==="player").length} · Spectators: {roomState.players.filter(p=>p.role==="spectator").length} · Status: {roomState.status}</div>}{onlineError&&<div className="nyx-game-error" role="alert">{onlineError}</div>}
 <div style={{height:1,background:"#49365f",margin:"14px 0"}}/>
 <h2>Game production &amp; build preview</h2><p>Give NYX the game idea in chat or voice. It plans the full experience, creates the project specification, player guide and publishing plan, then builds a playable browser prototype when the requested mechanics fit the connected engine. Advanced 3D, large-world, multiplayer and native releases stay clearly marked as requiring their production adapters.</p>
 <label htmlFor="nyx-game-title">Game title</label><input id="nyx-game-title" value={title} onChange={e=>setTitle(e.target.value)}/>
 <div className="nyx-game-grid"><div><label htmlFor="nyx-game-dimension">World dimension</label><select id="nyx-game-dimension" value={dimension} onChange={e=>setDimension(e.target.value)}><option value="2d">2D</option><option value="3d">3D / WebGL</option></select></div><div><label htmlFor="nyx-game-mode">Game style</label><select id="nyx-game-mode" value={mode} onChange={e=>setMode(e.target.value)}>{GAME_MODES.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></div>
 <div><label htmlFor="nyx-game-difficulty">Difficulty</label><select id="nyx-game-difficulty" value={difficulty} onChange={e=>setDifficulty(e.target.value)}><option value="easy">Easy</option><option value="normal">Normal</option><option value="hard">Hard</option></select></div>
 <div><label htmlFor="nyx-game-player-color">Player colour</label><input id="nyx-game-player-color" type="color" value={playerColor} onChange={e=>setPlayerColor(e.target.value)}/></div><div><label htmlFor="nyx-game-goal-color">Target colour</label><input id="nyx-game-goal-color" type="color" value={goalColor} onChange={e=>setGoalColor(e.target.value)}/></div></div>
 {dimension==="3d"&&<><div style={{height:1,background:"#49365f",margin:"12px 0"}}/><h2>3D scene builder</h2><p>Build a small editable scene: choose a biome and lighting preset, add objects, then adjust their position and scale. These settings are embedded in the standalone WebGL prototype.</p><div className="nyx-game-grid"><div><label htmlFor="nyx-scene-biome">World biome</label><select id="nyx-scene-biome" value={scene.biome} onChange={e=>setScene(current=>({...current,biome:e.target.value}))}>{["plains","forest","highlands","wetlands","desert","snowfield","volcanic","alien"].map(item=><option key={item} value={item}>{item}</option>)}</select></div><div><label htmlFor="nyx-scene-lighting">Lighting mood</label><select id="nyx-scene-lighting" value={scene.lighting} onChange={e=>setScene(current=>({...current,lighting:e.target.value}))}>{["daylight","sunset","night","storm"].map(item=><option key={item} value={item}>{item}</option>)}</select></div><div><label htmlFor="nyx-scene-gravity">Gravity</label><input id="nyx-scene-gravity" type="number" min="0" max="50" step=".1" value={scene.gravity} onChange={e=>setScene(current=>({...current,gravity:Number(e.target.value)}))}/></div><div><label htmlFor="nyx-scene-add">Object library</label><select id="nyx-scene-add" value="" onChange={e=>{if(e.target.value){const next=addGameSceneObject(scene,e.target.value);setScene(next);setSelectedSceneObject(next.objects[next.objects.length-1]?.id||"");}}}><option value="">Add an object…</option>{GAME_3D_OBJECT_LIBRARY.map(item=><option key={item.type} value={item.type}>{item.label}</option>)}</select></div></div><label htmlFor="nyx-scene-object">Scene object</label><select id="nyx-scene-object" value={selectedSceneObject} onChange={e=>setSelectedSceneObject(e.target.value)}>{scene.objects.map(item=><option key={item.id} value={item.id}>{item.name} ({item.type})</option>)}</select>{scene.objects.filter(item=>item.id===selectedSceneObject).map(item=><div key={item.id}><div className="nyx-game-grid">{["x","y","z","scaleX","scaleY","scaleZ"].map(axis=><div key={axis}><label htmlFor={"nyx-scene-"+axis}>{axis}</label><input id={"nyx-scene-"+axis} type="number" step=".25" value={item[axis]} onChange={e=>setScene(current=>updateGameSceneObject(current,item.id,{[axis]:Number(e.target.value)}))}/></div>)}<div><label htmlFor="nyx-scene-color">Object colour</label><input id="nyx-scene-color" type="color" value={item.color} onChange={e=>setScene(current=>updateGameSceneObject(current,item.id,{color:e.target.value}))}/></div><div><label><input type="checkbox" checked={item.solid} onChange={e=>setScene(current=>updateGameSceneObject(current,item.id,{solid:e.target.checked}))}/> Solid collision</label></div><div><label><input type="checkbox" checked={item.interactive} onChange={e=>setScene(current=>updateGameSceneObject(current,item.id,{interactive:e.target.checked}))}/> Interactive</label></div></div><button type="button" onClick={()=>{setScene(current=>removeGameSceneObject(current,item.id));setSelectedSceneObject(scene.objects.find(o=>o.id!==item.id)?.id||"");}}>Remove selected object</button></div>)}<div className="nyx-game-status">{scene.objects.length} scene objects · Maximum 500 editable objects in this scene blueprint.</div></>}
 <div style={{height:1,background:"#49365f",margin:"14px 0"}}/>
 <h2>Mature content &amp; age access</h2>
 <p>Choose a rating and content warnings. Mature games receive a blocking self-attested entry screen in the playable build. This is not identity or legal age verification; check local law and store rules before release.</p>
 <div className="nyx-game-grid"><div><label htmlFor="nyx-game-age-rating">Game age rating</label><select id="nyx-game-age-rating" value={ageRating} onChange={e=>setAgeRating(e.target.value)}><option value="unrated">Unrated</option><option value="everyone">Everyone</option><option value="10+">10+</option><option value="13+">13+</option><option value="16+">16+</option><option value="18+">18+ / Adult</option></select></div><div><label htmlFor="nyx-game-content-descriptors">Content warnings (comma-separated)</label><input id="nyx-game-content-descriptors" value={contentDescriptors} onChange={e=>setContentDescriptors(e.target.value)} placeholder="nudity, sexual-themes, violence-and-gore"/></div></div>
 <label htmlFor="nyx-game-scene-ratings">Scene-level ratings (JSON array)</label><textarea id="nyx-game-scene-ratings" value={maturityScenesJson} onChange={e=>setMaturityScenesJson(e.target.value)} placeholder={'[{"id":"scene-2","ageRating":"18+","contentDescriptors":["sexual-themes"]}]'}/>
 <p>Use scene IDs from your story. Example: [{"id":"scene-2","ageRating":"18+","contentDescriptors":["sexual-themes"]}]. Invalid JSON is ignored until corrected.</p>
 <label htmlFor="nyx-game-instructions">Game instructions</label><textarea id="nyx-game-instructions" value={instructions} onChange={e=>setInstructions(e.target.value)}/>
 <button type="button" className="primary" onClick={()=>{setPreviewHtml(html);setPreview(true);}}>Preview playable game</button><button type="button" onClick={()=>download(dimension==="3d"?buildGame3DFile(options):buildGameFile(options),name+".html")}>Download HTML5 game</button><button type="button" className="primary" disabled={busy} onClick={save}>{busy?"Saving…":"Save game in NYX"}</button>
 {preview&&<iframe ref={gameFrameRef} className="nyx-game-preview" title={title+" playable preview"} sandbox="allow-scripts" srcDoc={previewHtml||html}/>} {error&&<div className="nyx-game-error" role="alert">{error}</div>}{status&&<div className="nyx-game-status" role="status">{status}</div>}
 </section>;
}
