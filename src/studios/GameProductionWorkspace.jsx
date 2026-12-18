import React, { useEffect, useMemo, useRef, useState } from "react";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";
import { listProjectAssets, saveProjectAsset } from "./ProjectAssets";
import { buildGameFile, createGameHtml, GAME_MODES } from "./GameStudioEngine";
import { GAME_GENRES, createGameProjectManifest } from "./GameStudioCapabilities.js";
import { supabase } from "../lib/supabase.js";

function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);}
function fileName(value){return String(value||"nyx-game").normalize("NFKD").replace(/[^a-z0-9_-]+/gi,"-").replace(/^-+|-+$/g,"").slice(0,65)||"nyx-game";}
function onlinePlayerIds(channel){return Object.entries(channel.presenceState()).map(([id,items])=>({id,joinedAt:Number(items?.[0]?.joinedAt)||0})).sort((a,b)=>a.joinedAt-b.joinedAt||a.id.localeCompare(b.id)).map(item=>item.id);}
export default function GameProductionWorkspace({projectId,onProjectSaved,onOperationCompleted,onOperationFailed,execution}){
 const handledExecution=useRef("");
 const gameFrameRef=useRef(null),onlineSessionRef=useRef(null);
 const [title,setTitle]=useState("My NYX Game"),[mode,setMode]=useState("collect"),[genre,setGenre]=useState("adventure"),[instructions,setInstructions]=useState("Move with arrow keys or WASD. Collect the glowing target and avoid hazards."),[difficulty,setDifficulty]=useState("normal"),[playerColor,setPlayerColor]=useState("#a78bfa"),[goalColor,setGoalColor]=useState("#fbbf24"),[players,setPlayers]=useState(1),[groupMode,setGroupMode]=useState("solo"),[roomCode,setRoomCode]=useState(""),[playerName,setPlayerName]=useState("Player");
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState(""),[preview,setPreview]=useState(false),[previewHtml,setPreviewHtml]=useState(""),[onlineSession,setOnlineSession]=useState(null);
 const options=useMemo(()=>({title,mode,instructions,difficulty,playerColor,goalColor,players,groupMode}),[title,mode,instructions,difficulty,playerColor,goalColor,players,groupMode]);
 const html=useMemo(()=>createGameHtml(options),[options]),name=fileName(title);
 const manifest=useMemo(()=>createGameProjectManifest({title,prompt:instructions,genreIds:[genre],targetPlatforms:["web"],players:groupMode==="solo"?"single":groupMode,scope:"prototype"}),[title,instructions,genre,groupMode]);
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
  const requestedPlayers=Math.max(1,Math.min(4,Number(p.players)||1)); const requestedGroupMode=["solo","local-coop","online"].includes(p.groupMode)?p.groupMode:(requestedPlayers>1?"local-coop":"solo"); const next={title:String(p.title||title),mode:String(p.mode||p.gameMode||mode),instructions:String(p.instructions||p.mechanics||instructions),difficulty:String(p.difficulty||difficulty),playerColor,goalColor,players:requestedPlayers,groupMode:requestedGroupMode};
  const executionGenre=GAME_GENRES.some(item=>item.id===p.genre)?p.genre:genre;
  if(executionGenre!==genre)setGenre(executionGenre);
  const executionManifest=createGameProjectManifest({title:next.title,prompt:next.instructions,genreIds:[executionGenre],targetPlatforms:["web"],players:next.groupMode==="solo"?"single":next.groupMode,scope:"prototype"});
  const validMode=GAME_MODES.some(item=>item.id===next.mode)?next.mode:"collect";
  next.mode=validMode;setTitle(next.title);setMode(next.mode);setInstructions(next.instructions);setDifficulty(next.difficulty);setPlayers(next.players);setGroupMode(next.groupMode);
  const exportGroupMode=next.groupMode==="online"?"local-coop":next.groupMode;const generated=buildGameFile({...next,groupMode:exportGroupMode});setPreviewHtml(generated);setPreview(true);setStatus(next.groupMode==="online"?"Offline co-op build saved. Start an online room below to play across devices.":"Playable game generated from your chat instruction. Saving it to NYX…");
  if(projectId){setBusy(true);const file=new File([generated],fileName(next.title)+".html",{type:"text/html;charset=utf-8"});
   saveProjectAsset({projectId,studioId:"games",file,assetType:"document",metadata:{deliverableType:"playable-html5-game",gameMode:next.mode,gameGenre:executionGenre,gameManifest:executionManifest,difficulty:next.difficulty,players:next.players,groupMode:exportGroupMode,onlineRoomPrototype:next.groupMode==="online",engine:"NYX Canvas 2D",standalone:true,createdFromChat:true,productionRunId:execution.productionRunId||null,studioExecutionId:execution.id,studioOperation:op.operation}})
    .then(async asset=>{await confirmStudioAssetHandoff(onProjectSaved, asset,execution.id);setStatus("Playable game generated from chat and saved to NYX Project Files.");})
    .catch(err=>{const reason=err.message||"Game generated but could not be saved.";setError(reason);onOperationFailed?.({studioId:"games",operation:op.operation,error:reason});})
    .finally(()=>setBusy(false));
  }else {const reason="No project is available to save the generated game.";setStatus(reason);onOperationFailed?.({studioId:"games",operation:op.operation,error:reason});}
 },[execution,projectId,onProjectSaved]);
 const connectOnlineRoom=async(kind)=>{setError("");try{const code=(kind==="create"?Math.random().toString(36).slice(2,8):roomCode).toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,8);if(code.length<4)throw new Error("Enter a room code with at least four characters.");if(onlineSessionRef.current)await onlineSessionRef.current.channel.unsubscribe();const playerId=globalThis.crypto?.randomUUID?.()||("p"+Math.random().toString(36).slice(2));const channel=supabase.channel("nyx-game-room:"+code,{config:{broadcast:{self:false},presence:{key:playerId}}});channel.on("broadcast",{event:"player-input"},({payload})=>{if(payload?.playerId!==playerId)gameFrameRef.current?.contentWindow?.postMessage({type:"nyx-game-remote-input",playerIndex:payload.playerIndex,x:payload.x,y:payload.y,action:payload.action},"*");});channel.on("broadcast",{event:"game-snapshot"},({payload})=>{if(payload?.snapshot)gameFrameRef.current?.contentWindow?.postMessage({type:"nyx-game-apply-snapshot",snapshot:payload.snapshot},"*");});channel.on("presence",{event:"sync"},()=>{const ids=onlinePlayerIds(channel);const index=ids.indexOf(playerId);if(index>=0&&index<4){gameFrameRef.current?.contentWindow?.postMessage({type:"nyx-game-set-player-index",playerIndex:index},"*");if(index>0){const hostPresence=channel.presenceState()[ids[0]]?.[0],hostConfig=hostPresence?.gameConfig;if(hostConfig){setTitle(hostConfig.title||"Online NYX Game");setMode(hostConfig.mode||"collect");setInstructions(hostConfig.instructions||"Play together.");setDifficulty(hostConfig.difficulty||"normal");setPreviewHtml(createGameHtml({...hostConfig,players:4,groupMode:"online"}));setPreview(true);}}setStatus("Online room "+code+" · "+ids.length+"/4 players · "+(index===0?"You are host.":"Connected as player "+(index+1)+"."));}else if(index>=4){setError("This room already has four players.");}});channel.subscribe(async statusValue=>{if(statusValue==="SUBSCRIBED"){await channel.track({playerName:String(playerName||"Player").slice(0,24),joinedAt:Date.now(),gameConfig:{title,mode,instructions,difficulty,playerColor,goalColor,seed:1}});const session={channel,playerId,roomCode:code};onlineSessionRef.current=session;setOnlineSession(session);setRoomCode(code);setGroupMode("online");setPlayers(4);const onlineOptions={...options,players:4,groupMode:"online"};const generated=createGameHtml(onlineOptions);setPreviewHtml(generated);setPreview(true);setStatus("Connected to online room "+code+". Waiting for players; maximum four.");}else if(statusValue==="CHANNEL_ERROR"||statusValue==="TIMED_OUT"){setError("Could not connect to the online room. Check your connection and try again.");}});}catch(err){setError(err.message||"Could not create the online game room.");}};
 const leaveOnlineRoom=async()=>{const session=onlineSessionRef.current;if(session){await session.channel.unsubscribe();onlineSessionRef.current=null;setOnlineSession(null);setGroupMode(players>1?"local-coop":"solo");setStatus("Left the online room.");}};
 useEffect(()=>{const receive=event=>{if(event.source!==gameFrameRef.current?.contentWindow)return;const session=onlineSessionRef.current;if(!session)return;const ids=onlinePlayerIds(session.channel);const playerIndex=ids.indexOf(session.playerId);if(playerIndex<0||playerIndex>3)return;if(event.data?.type==="nyx-game-player-input"){session.channel.send({type:"broadcast",event:"player-input",payload:{playerId:session.playerId,playerIndex,x:event.data.x,y:event.data.y,action:!!event.data.action}});}else if(event.data?.type==="nyx-game-state-snapshot"&&playerIndex===0){session.channel.send({type:"broadcast",event:"game-snapshot",payload:{snapshot:event.data.snapshot}});}};window.addEventListener("message",receive);return()=>window.removeEventListener("message",receive);},[]);
 useEffect(()=>()=>{const session=onlineSessionRef.current;if(session)session.channel.unsubscribe();},[]);
 const save=async()=>{setError("");setStatus("");if(!projectId){setError("Send a message in this studio first so NYX can create your project.");return;}setBusy(true);try{const file=new File([buildGameFile(groupMode==="online"?{...options,groupMode:"local-coop"}:options)],name+".html",{type:"text/html;charset=utf-8"});const asset=await saveProjectAsset({projectId,studioId:"games",file,assetType:"document",metadata:{deliverableType:"playable-html5-game",gameMode:mode,gameGenre:genre,gameManifest:manifest,difficulty,players,groupMode:groupMode==="online"?"local-coop":groupMode,onlineRoomPrototype:groupMode==="online",engine:"NYX Canvas 2D",standalone:true}});await confirmStudioAssetHandoff(onProjectSaved, asset);setStatus("Playable game saved to NYX Project Files.");}catch(err){setError(err.message||"NYX could not save the game.");}finally{setBusy(false);}};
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
 <h2>Game production</h2><p>Build a playable 2D browser game, test it here, then download a standalone HTML game or save it into NYX.</p>
 <label htmlFor="nyx-game-title">Game title</label><input id="nyx-game-title" value={title} onChange={e=>setTitle(e.target.value)}/>
 <div className="nyx-game-grid"><div><label htmlFor="nyx-game-mode">Game style</label><select id="nyx-game-mode" value={mode} onChange={e=>setMode(e.target.value)}>{GAME_MODES.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></div>
 <div><label htmlFor="nyx-game-genre">Game genre</label><select id="nyx-game-genre" value={genre} onChange={e=>setGenre(e.target.value)}>{GAME_GENRES.map(item=><option key={item.id} value={item.id}>{item.label}{item.status==="planned"?" · design profile":""}</option>)}</select></div>
 <div><label htmlFor="nyx-game-players">Players</label><select id="nyx-game-players" value={players} onChange={e=>{const n=Number(e.target.value);setPlayers(n);setGroupMode(n>1?"local-coop":"solo");}}><option value={1}>1 player</option><option value={2}>2 players</option><option value={3}>3 players</option><option value={4}>4 players</option></select></div><div><label htmlFor="nyx-game-difficulty">Difficulty</label><select id="nyx-game-difficulty" value={difficulty} onChange={e=>setDifficulty(e.target.value)}><option value="easy">Easy</option><option value="normal">Normal</option><option value="hard">Hard</option></select></div>
 <div><label htmlFor="nyx-game-player-color">Player colour</label><input id="nyx-game-player-color" type="color" value={playerColor} onChange={e=>setPlayerColor(e.target.value)}/></div><div><label htmlFor="nyx-game-goal-color">Target colour</label><input id="nyx-game-goal-color" type="color" value={goalColor} onChange={e=>setGoalColor(e.target.value)}/></div></div>
 <label htmlFor="nyx-game-instructions">Game instructions</label><textarea id="nyx-game-instructions" value={instructions} onChange={e=>setInstructions(e.target.value)}/><p className="nyx-game-status">Genre planning supports {GAME_GENRES.length} categories. The current playable runtime remains a 2D Canvas prototype; genres marked “design profile” do not yet have dedicated mechanics. Offline co-op supports up to four players on one device. Online rooms connect up to four players across devices through realtime inputs and host snapshots; this is a casual-play prototype, not competitive-grade netcode, and requires internet.</p>
 <div className="nyx-game-grid"><div><label htmlFor="nyx-game-player-name">Online player name</label><input id="nyx-game-player-name" value={playerName} onChange={e=>setPlayerName(e.target.value)} maxLength={24}/></div><div><label htmlFor="nyx-game-room-code">Room code</label><input id="nyx-game-room-code" value={roomCode} onChange={e=>setRoomCode(e.target.value.toUpperCase())} placeholder="Enter friend’s code" maxLength={8}/></div></div><button type="button" onClick={()=>connectOnlineRoom("create")} disabled={!!onlineSession}>Create online room</button><button type="button" onClick={()=>connectOnlineRoom("join")} disabled={!!onlineSession}>Join online room</button>{onlineSession&&<button type="button" onClick={()=>navigator.clipboard?.writeText(roomCode)}>Copy room code</button>}{onlineSession&&<button type="button" onClick={leaveOnlineRoom}>Leave room</button>}<button type="button" className="primary" onClick={()=>{setGroupMode(players>1?"local-coop":"solo");setPreviewHtml(createGameHtml({...options,groupMode:players>1?"local-coop":"solo"}));setPreview(true);}}>Preview offline game</button><button type="button" onClick={()=>download(buildGameFile(groupMode==="online"?{...options,groupMode:"local-coop"}:options),name+".html")}>Download HTML5 game</button><button type="button" className="primary" disabled={busy} onClick={save}>{busy?"Saving…":"Save game in NYX"}</button>
 {preview&&<iframe ref={gameFrameRef} className="nyx-game-preview" title={title+" playable preview"} sandbox="allow-scripts" srcDoc={previewHtml||html} onLoad={()=>{const session=onlineSessionRef.current;if(session){const ids=onlinePlayerIds(session.channel);const playerIndex=ids.indexOf(session.playerId);if(playerIndex>=0)gameFrameRef.current?.contentWindow?.postMessage({type:"nyx-game-set-player-index",playerIndex},"*");}}}/>}
 {error&&<div className="nyx-game-error" role="alert">{error}</div>}{status&&<div className="nyx-game-status" role="status">{status}</div>}
 </section>;
}
