import runtimeSource from "./Game2_5DSystems.js?raw";
import { validateGame2_5DBlueprint } from "./Game2_5DBlueprint.js";
import { validateGame2_5DProductionQuality } from "./Game2_5DProductionQuality.js";

function safeJson(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

export function createGame2_5DHtml(options = {}) {
  const blueprint = options.sceneBlueprint;
  const assetManifest = options.assetManifest || {};
  const validation = validateGame2_5DBlueprint(blueprint, assetManifest);
  if (!validation.ok) throw new Error("NYX 2.5D build blocked by scene validation: " + validation.errors.join(" "));
  const productionQuality = options.productionQuality === true ? validateGame2_5DProductionQuality(blueprint, assetManifest, { requiredWorldElements: options.requiredWorldElements || [] }) : null;
  if (productionQuality && !productionQuality.ok) throw new Error("NYX 2.5D production quality gate blocked this build: " + productionQuality.errors.join(" "));
  const gameInstanceId = String(options.gameInstanceId || options.title || "nyx-game").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100) || "nyx-game";
  const config = {
    title: String(options.title || "NYX 2.5D Game").slice(0, 100),
    instructions: String(options.instructions || "Explore the world, use the movement controls and complete the objectives.").slice(0, 1000),
    gameInstanceId,
    blueprint,
    assetManifest,
    validation,
    productionQuality
  };
  const runtime = runtimeSource.replace(/\r\n/g, "\n");
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="theme-color" content="#0b1018"><title>${config.title.replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch])}</title>
<style>
*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:#0b1018;color:#edf2f7;font:15px/1.45 system-ui,-apple-system,Segoe UI,sans-serif}
body{min-height:100vh;display:grid;place-items:center;padding:clamp(8px,2vw,24px)}main{width:min(100%,1280px);min-width:0;display:grid;gap:12px}
header{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}h1{font-size:clamp(18px,3vw,28px);margin:0;font-weight:750}#status{color:#b9c6d5;font-size:12px}
#stage{overflow:hidden;border:1px solid #344256;border-radius:14px;background:#080d14;box-shadow:0 16px 50px #0008}
canvas{display:block;width:100%;height:auto;aspect-ratio:16/9;touch-action:none}
#hud{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 12px;background:#111a26;border-top:1px solid #344256}
#objectives{display:flex;gap:8px 16px;flex-wrap:wrap;color:#c7d2df;font-size:12px}.objective.done{color:#8fe0b4}
.actions,#controls{display:flex;gap:8px;flex-wrap:wrap}#controls{justify-content:center}
button{min-width:48px;min-height:44px;padding:8px 14px;border:1px solid #52647b;border-radius:10px;background:#1b2a3c;color:#f8fafc;font-weight:650;touch-action:none}
button:active{background:#2b4664}button:focus-visible{outline:3px solid #9cc7ff;outline-offset:2px}
#instructions{margin:0;color:#aebdce;font-size:13px}@media(min-width:900px){#controls{justify-content:flex-end}}
</style></head><body><main>
<header><h1 id="title"></h1><span id="status" role="status">Preparing world…</span></header>
<section id="stage" aria-label="Playable 2.5D game"><canvas id="world" aria-label="2.5D game world"></canvas>
<div id="hud"><div id="objectives" aria-live="polite"></div><div class="actions"><button id="pause" type="button">Pause</button><button id="restart" type="button">Restart</button><button id="fullscreen" type="button">Full screen</button></div></div></section>
<p id="instructions"></p>
<div id="controls" aria-label="Touch game controls">
<button data-action="left" aria-label="Move left">←</button><button data-action="up" aria-label="Move deeper">Depth +</button><button data-action="down" aria-label="Move nearer">Depth −</button><button data-action="right" aria-label="Move right">→</button><button data-action="jump">Jump</button><button data-action="interact">Interact</button>
</div></main>
<script type="module">
${runtime}
const CONFIG=${safeJson(config)};
const canvas=document.querySelector("#world"),context=canvas.getContext("2d",{alpha:false});
const statusNode=document.querySelector("#status"),objectivesNode=document.querySelector("#objectives");
document.querySelector("#title").textContent=CONFIG.title;document.querySelector("#instructions").textContent=CONFIG.instructions;
canvas.width=CONFIG.blueprint.width||960;canvas.height=CONFIG.blueprint.height||540;
const audio=createGame2_5DAudioEngine({masterVolume:.8});
const scene=createGame2_5DScene({...CONFIG.blueprint,audio});
const assets=createGame2_5DAssetManager({onProgress:event=>{statusNode.textContent="Loading assets · "+event.loaded;}});
const playerId=CONFIG.blueprint.playerId;
const objectives=(CONFIG.blueprint.objectives||[]).map(item=>({...item,completed:false}));
const initialSave=scene.save(),initialObjectives=objectives.map(item=>({...item}));
const storageKey="nyx.game2_5d."+CONFIG.gameInstanceId,isEmbedded=window.parent!==window;
let paused=false,disposed=false,lastFrame=0,frameCount=0,lastProgress=0,lastInteract=false,restoreRequested=false,lastFootstepAt=-1;
const safePost=message=>{try{window.parent.postMessage(message,"*");}catch{}};
function setStatus(value){statusNode.textContent=String(value||"");}
function drawObjectives(){objectivesNode.replaceChildren();for(const item of objectives){const span=document.createElement("span");span.className="objective"+(item.completed?" done":"");span.textContent=(item.completed?"✓ ":"○ ")+String(item.title||item.description||item.id||"Objective");objectivesNode.appendChild(span);}}
function saveProgress(){if(disposed)return;const value=JSON.stringify({version:1,scene:scene.save(),objectives:objectives.map(item=>({...item}))});if(isEmbedded)safePost({type:"NYX_GAME_STORAGE_SAVE",key:storageKey,value});else{try{localStorage.setItem("nyx.game.save."+storageKey,value);}catch{setStatus("Progress could not be stored in this browser.");}}}
function restoreProgress(value){if(!value)return;try{const saved=JSON.parse(value);if(saved?.version!==1||!saved.scene)return;const result=scene.load(saved.scene);if(!result.ok){setStatus("Saved progress could not be restored.");return;}if(Array.isArray(saved.objectives)){for(const item of objectives){const restored=saved.objectives.find(candidate=>candidate.id===item.id);if(restored)item.completed=restored.completed===true;}}drawObjectives();setStatus("Progress restored.");}catch{setStatus("Saved progress is invalid; starting a new session.");}}
function requestRestore(){if(restoreRequested)return;restoreRequested=true;if(isEmbedded)safePost({type:"NYX_GAME_STORAGE_LOAD",key:storageKey});else{try{restoreProgress(localStorage.getItem("nyx.game.save."+storageKey));}catch{}}}
function completeObjective(id){let changed=false;for(const item of objectives){if(item.completed||String(item.targetId||"")!==String(id))continue;if(["interact","reach","collect","defeat","custom"].includes(String(item.type||"interact"))){item.completed=true;changed=true;}}if(changed){drawObjectives();saveProgress();}}
scene.on("interaction",event=>completeObjective(event.targetId));scene.on("object_removed",event=>completeObjective(event.objectId));
function updateObjectiveProximity(){const player=scene.getObject(playerId);if(!player)return;for(const item of objectives){if(item.completed||!["reach","collect"].includes(String(item.type||"")))continue;const target=scene.getObject(item.targetId);if(!target)continue;const radius=Math.max(8,Number(item.radius)||60);if(Math.hypot(target.x-player.x,target.y-player.y,(target.z-player.z)*.5)<=radius)completeObjective(item.targetId);}}
function resetGame(){scene.load(initialSave);for(let i=0;i<objectives.length;i++)objectives[i].completed=initialObjectives[i]?.completed||false;drawObjectives();paused=false;document.querySelector("#pause").textContent="Pause";setStatus("Game restarted.");saveProgress();}
scene.followCamera(playerId);const keyboard=scene.attachInput(window);
for(const button of document.querySelectorAll("[data-action]")){const action=button.dataset.action;const down=event=>{event.preventDefault();try{button.setPointerCapture?.(event.pointerId);}catch{}void audio.resume();scene.setInputState({[action]:true});};const up=event=>{event.preventDefault();scene.setInputState({[action]:false});};button.addEventListener("pointerdown",down);button.addEventListener("pointerup",up);button.addEventListener("pointercancel",up);button.addEventListener("lostpointercapture",up);}
window.addEventListener("keydown",()=>{void audio.resume();},{once:true});window.addEventListener("pointerdown",()=>{void audio.resume();},{once:true});
document.querySelector("#pause").addEventListener("click",()=>{paused=!paused;document.querySelector("#pause").textContent=paused?"Resume":"Pause";if(!paused)lastFrame=0;});
document.querySelector("#restart").addEventListener("click",resetGame);document.querySelector("#fullscreen").addEventListener("click",()=>document.querySelector("#stage").requestFullscreen?.());
window.addEventListener("message",event=>{if(event.source!==window.parent||!event.data)return;const message=event.data;if(message.type==="NYX_GAME_STORAGE_LOADED"&&message.key===storageKey)restoreProgress(message.value);if(message.type==="NYX_GAME_PAUSE"){paused=true;document.querySelector("#pause").textContent="Resume";}if(message.type==="NYX_GAME_RESUME"){paused=false;lastFrame=0;document.querySelector("#pause").textContent="Pause";}if(message.type==="NYX_GAME_RESTART")resetGame();});
async function loadAssets(){const imageAssets=Array.isArray(CONFIG.assetManifest.assets)?CONFIG.assetManifest.assets:[],audioAssets=Array.isArray(CONFIG.assetManifest.audioAssets)?CONFIG.assetManifest.audioAssets:[];const imageResults=await Promise.all(imageAssets.map(item=>assets.loadImage(item.id,item.source)));const audioResults=await Promise.all(audioAssets.map(item=>audio.loadSound(item.role||(Array.isArray(item.roles)?item.roles[0]:null)||item.id,item.source,{volume:item.volume??1,loop:item.loop===true})));const ambience=audioAssets.find(item=>item.role==="ambience"||(Array.isArray(item.roles)&&item.roles.includes("ambience")));if(ambience){const startAmbience=()=>{void audio.resume().then(()=>audio.play({name:"ambience",options:{loop:true,volume:ambience.volume??0.34}}));};window.addEventListener("pointerdown",startAmbience,{once:true});window.addEventListener("keydown",startAmbience,{once:true});}const failures=imageResults.filter(item=>!item.ok).length+audioResults.filter(item=>!item.ok).length;setStatus(failures?"World loaded with "+failures+" unavailable asset(s).":"World assets loaded.");}
function frame(timestamp){if(disposed)return;const delta=lastFrame?Math.min((timestamp-lastFrame)/1000,.05):1/60;lastFrame=timestamp;if(!paused){const input=scene.getInputState();if(input.interact&&!lastInteract){const result=scene.interact(playerId,Number(CONFIG.blueprint.interactionRadius)||90);if(!result.ok)setStatus("Nothing within interaction range.");}lastInteract=Boolean(input.interact);scene.update(delta);const liveInput=scene.getInputState();updateGame2_5DPlayerAnimation(scene,playerId,liveInput);const livePlayer=scene.getObject(playerId);if(livePlayer?.animation?.name==="walk"||livePlayer?.animation?.name==="run"){if(lastFootstepAt<0||scene.time-lastFootstepAt>=.38){scene.playSound("footstep",{objectId:playerId,volume:.24});lastFootstepAt=scene.time;}}else lastFootstepAt=-1;updateObjectiveProximity();const rendered=scene.renderToCanvas(context,{resolveAsset:assets.resolve,background:CONFIG.blueprint.background||"#080d14"});if(!rendered.ok)setStatus("Render error: "+rendered.reason);frameCount++;if(frameCount-lastProgress>=120){lastProgress=frameCount;const player=scene.getObject(playerId);safePost({type:"NYX_GAME_PROGRESS",payload:{version:1,dimension:"2.5d",frame:frameCount,time:scene.time,objectives:objectives.map(item=>({id:item.id,completed:item.completed})),player:player?{x:player.x,y:player.y,z:player.z}:null}});}}requestAnimationFrame(frame);}
drawObjectives();requestRestore();loadAssets().catch(error=>setStatus("Asset loading issue: "+String(error?.message||error)));requestAnimationFrame(frame);
const autosave=setInterval(saveProgress,10000);
window.addEventListener("pagehide",()=>{saveProgress();disposed=true;clearInterval(autosave);keyboard.detach();scene.dispose();audio.dispose();assets.clear();},{once:true});
</script></body></html>`;
}

export function buildGame2_5DFile(options = {}) {
  return new Blob([createGame2_5DHtml(options)], { type: "text/html;charset=utf-8" });
}
