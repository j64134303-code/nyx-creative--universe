import { SPECIALIZED_GAME_MODES, SPECIALIZED_GAME_MODE_IDS, createSpecializedGameHtml } from "./GameGenrePlayableEngines.js";
import { createPlatformerHtml } from "./GamePlatformerRuntime.js";
import { createInstructionDrivenGameHtml } from "./GameInstructionRuntime.js";
import { createSubwayEscapeGameHtml } from "./SubwayEscapeGame.js";
import { resolveGameGenreEngine, buildGameGenreRuntimeScript } from "./GameGenreEngineRuntime.js";
export { createSubwayEscapeGameHtml } from "./SubwayEscapeGame.js";
import { normalizeGameLocalPlayerCount, GAME_LOCAL_KEYMAPS } from "./GameLocalMultiplayer.js";
export { NYXGameRuntime, createGameEntity, intersectsAabb, NYX_GAME_RUNTIME_CAPABILITIES } from "./GameRuntime.js";
export { createMultiplayerSession, normalizeMultiplayerConfig, planMultiplayerTopology, NYX_MULTIPLAYER_LIMITS } from "./GameMultiplayerRuntime.js";

export const GAME_MODES = [
  { id:"collect", label:"Collect & avoid" },
  { id:"runner", label:"Endless runner" },
  { id:"topdown", label:"Top-down explorer" },
  { id:"platformer", label:"Platform jumper" },
  { id:"shooter", label:"2D arcade shooter" },
  { id:"survival", label:"2D survival" },
  { id:"custom", label:"Creator-directed original game" },
  ...SPECIALIZED_GAME_MODES
];

function safeText(value,max=100){return String(value||"").replace(/[<>]/g,"").trim().slice(0,max);}
function escapeHtml(value){return safeText(value,300).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");}

export function resolveGameEngineMode(mode = "collect") {
  const requested = String(mode || "collect").trim().toLowerCase();
  const supported = GAME_MODES.some(item => item.id === requested);
  return { supported, mode: requested, reason: supported ? null : `No built-in 2D gameplay engine is connected for genre/mode "${requested}". NYX must build or connect a matching engine adapter before generating a finished game.` };
}

function attachGenreEngineRuntime(html,genres,brief){
 const selected=[...new Set((Array.isArray(genres)?genres:[]).filter(Boolean))];
 if(!selected.length)return html;
 const descriptors=selected.map(resolveGameGenreEngine);
 const unsupported=descriptors.find(item=>!item.supported);
 if(unsupported)throw new Error(unsupported.reason);
 const primary=descriptors[0];
 const family=primary.family;
 const scriptConfig=JSON.stringify({family}).replace(/</g,"\\u003c");
 const bridge=`<script>(()=>{const C=${scriptConfig};const send=(action,payload={})=>window.dispatchEvent(new CustomEvent("nyx:game-action",{detail:{action,payload}}));const keyMap={
 platformer:{"ArrowLeft":"move-left","a":"move-left","ArrowRight":"move-right","d":"move-right"," ":"jump","ArrowUp":"jump","w":"jump","e":"collect"},
 horror:{"ArrowLeft":"move","a":"move","ArrowRight":"move","d":"move","Shift":"sprint","q":"hide","e":"inspect","f":"use-item"},
 survival:{"ArrowLeft":"move","a":"move","ArrowRight":"move","d":"move","e":"gather","c":"craft","f":"eat","r":"rest"},
 shooter:{"ArrowLeft":"move","a":"move","ArrowRight":"move","d":"move"," ":"fire","x":"fire","r":"reload","e":"take-cover"},
 racing:{"ArrowLeft":"steer-left","a":"steer-left","ArrowRight":"steer-right","d":"steer-right","ArrowUp":"accelerate","w":"accelerate","ArrowDown":"brake","s":"brake","Shift":"boost"," ":"checkpoint"},
 sports:{"ArrowLeft":"move","a":"move","ArrowRight":"move","d":"move","e":"pass"," ":"shoot","x":"tackle"},
 puzzle:{"e":"submit","z":"undo"," ":"select"},
 strategy:{"e":"end-turn","g":"gather","b":"build"},
 tactics:{"e":"end-turn","f":"attack"," ":"use-ability"},
 "tower-defense":{"e":"place-tower","u":"upgrade-tower"," ":"start-wave"},
 stealth:{"ArrowLeft":"move","a":"move","ArrowRight":"move","d":"move","Shift":"crouch","q":"hide","e":"interact"," ":"extract"},
 rhythm:{" ":"hit","Enter":"hit","ArrowUp":"hold","ArrowDown":"release"},
 management:{"b":"build","h":"harvest","t":"trade","r":"research"},
 board:{" ":"place","Enter":"place"},
 fighting:{"j":"light-attack","k":"heavy-attack","l":"block","Shift":"dodge"},
 investigation:{"e":"inspect","f":"link-evidence","g":"question","Enter":"accuse"},
 "escape-room":{"e":"inspect","f":"collect","r":"rotate","Enter":"unlock"},
 rpg:{"e":"interact","x":"attack","q":"accept-quest","i":"equip"},
 narrative:{"1":"choose","2":"choose","3":"choose","4":"choose","Enter":"choose"},
 party:{"1":"vote","2":"answer","3":"draw","Enter":"submit"},
 flight:{"ArrowUp":"pitch","ArrowDown":"pitch","ArrowLeft":"roll","ArrowRight":"roll","q":"yaw","e":"yaw","w":"throttle","s":"brake","l":"land"}
};const map=keyMap[C.family]||{};window.addEventListener("keydown",event=>{const action=map[event.key]||map[event.key.toLowerCase()];if(!action)return;const payload={};if(C.family==="horror"||C.family==="survival"||C.family==="shooter"||C.family==="stealth"||C.family==="rpg")payload.dx=(event.key==="ArrowLeft"||event.key.toLowerCase()==="a")?-1:1;if(C.family==="flight"&&(event.key==="ArrowUp"||event.key==="ArrowDown"))payload.value=event.key==="ArrowUp"?-1:1;if(C.family==="flight"&&(event.key==="ArrowLeft"||event.key==="ArrowRight"))payload.value=event.key==="ArrowLeft"?-1:1;if(C.family==="narrative")payload.choice="choice-"+event.key;if(C.family==="board")payload.cell=0;send(action,payload);});document.querySelectorAll("[data-key]").forEach(button=>button.addEventListener("pointerdown",()=>{const key=button.dataset.key;const action=key==="TouchLeft"?map["ArrowLeft"]||map.a:key==="TouchRight"?map["ArrowRight"]||map.d:key==="TouchUp"?map[" "]||map.ArrowUp:key==="TouchDown"?map.ArrowDown||map.s:null;if(action)send(action,{dx:key==="TouchLeft"?-1:key==="TouchRight"?1:0});}));document.getElementById("action")?.addEventListener("click",()=>send(C.family==="rhythm"?"hit":C.family==="horror"?"inspect":C.family==="escape-room"?"inspect":C.family==="investigation"?"inspect":"interact"));document.getElementById("attack")?.addEventListener("click",()=>send(C.family==="fighting"?"light-attack":C.family==="shooter"?"fire":"attack"));window.addEventListener("nyx:game-engine-state",event=>{const node=document.getElementById("nyx-engine-state");if(node){const state=event.detail?.states?.[0];node.textContent=state?"Engine: "+state.family+" · "+state.status+" · "+state.score+" pts":"Engine state updated";}});window.addEventListener("nyx:game-engine-error",event=>{const node=document.getElementById("nyx-engine-state");if(node)node.textContent="Engine error: "+event.detail.message;});const main=document.querySelector("main");if(main&&!document.getElementById("nyx-engine-state")){const node=document.createElement("div");node.id="nyx-engine-state";node.setAttribute("role","status");node.textContent="Genre engine initializing…";main.appendChild(node);}window.NYX_GAME_INPUT_BRIDGE_READY=true;window.NYX_GAME_INPUT_QA={keyboard:true,touchControls:document.querySelectorAll("button").length>0};}})();</script>`;
 const runtime=buildGameGenreRuntimeScript({genres:selected,brief,seed:1});
 return html.replace("</body>",runtime+bridge+"</body>");
}

export function createGameHtml({title="NYX Game",mode="collect",instructions="",playerColor="#a78bfa",goalColor="#fbbf24",difficulty="normal",localPlayers=1,levelCampaign=null,gameDesign={},brief="",creatorDirected=false,gameInstanceId="",genres=[],genreSystems={}}={}){
  const creatorBrief = String(brief || instructions || "");
  const gameTitle = String(title || "").toLowerCase();
  const briefText = creatorBrief.toLowerCase();
  // Keep the original creator brief available to the selected playable engine;
  // planner-compressed instructions must not erase setting, stakes, or objectives.
  const playerInstructions = [String(instructions || "").trim(), String(brief || "").trim()].filter(Boolean).join("\n\n");
  const hasSubwayEscapeTitle = gameTitle.includes("subway escape");
  const hasFullSubwayBrief = briefText.includes("subway") && briefText.includes("night shift") && briefText.includes("emergency exit");
  const briefGameTitle = creatorBrief.match(/\b(?:create|build|make|develop)\s+(.{2,90}?)\s+as\s+(?:a|an)\b/i)?.[1]?.trim();
  const genericGameTitle = /^(?:my nyx game|nyx game|game campaign|untitled game)$/i.test(String(title || "").trim());
  if (hasSubwayEscapeTitle || hasFullSubwayBrief) return createSubwayEscapeGameHtml({ title: genericGameTitle && briefGameTitle ? briefGameTitle : title, gameInstanceId });
  // Creator-directed builds use the instruction runtime for every 2D genre.
  // Genre labels describe the design intent; they must not select a preset scene.
  if (creatorDirected) {
    const requestedGenres=genres.length?genres:((genreSystems.genres||[]).length?genreSystems.genres:[mode]);
    if(!requestedGenres.length)throw new Error("Creator-directed games must declare a dedicated genre engine. No default template is available.");
    const html=createInstructionDrivenGameHtml({ title, instructions, brief:brief||instructions, gameDesign:{...gameDesign,genreEngineAdapters:requestedGenres.map(genre=>resolveGameGenreEngine(genre))}, levelCampaign, gameInstanceId });
    return attachGenreEngineRuntime(html,requestedGenres,brief||instructions);
  }
  const resolvedMode = resolveGameEngineMode(mode);
  if (!resolvedMode.supported) throw new Error(resolvedMode.reason);
  mode = resolvedMode.mode;
  if (mode === "custom") return createInstructionDrivenGameHtml({ title, instructions, brief:brief||instructions, gameDesign, levelCampaign, gameInstanceId });
  if (mode === "platformer") return attachGenreEngineRuntime(createPlatformerHtml({ title, instructions:playerInstructions, playerColor, levelCampaign }),genres.length?genres:["platformer"],brief||instructions);
  if (mode === "custom") throw new Error("Custom games must declare their dedicated genre engine. No default template is available.");
  if (SPECIALIZED_GAME_MODE_IDS.includes(mode)) {
    const html=createSpecializedGameHtml({ title, mode, instructions:playerInstructions, localPlayers });
    return attachGenreEngineRuntime(html,genres.length?genres:[mode],brief||instructions);
  }
  const config={
    title:escapeHtml(title)||"NYX Game",
    mode,
    instructions:escapeHtml(playerInstructions)||"Move with arrow keys or WASD. On touch screens, use the controls below.",
    playerColor:/^#[0-9a-f]{6}$/i.test(playerColor)?playerColor:"#a78bfa",
    goalColor:/^#[0-9a-f]{6}$/i.test(goalColor)?goalColor:"#fbbf24",
    difficulty:["easy","normal","hard"].includes(difficulty)?difficulty:"normal",
    localPlayers:normalizeGameLocalPlayerCount(localPlayers),
    localKeyMaps:GAME_LOCAL_KEYMAPS
  };
  const json=JSON.stringify(config).replace(/</g,"\\u003c");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${config.title}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0b0712;color:#f5eafa;font:15px system-ui;display:grid;min-height:100vh;place-items:center;padding:18px}
main{width:min(100%,760px);text-align:center}h1{font-size:clamp(22px,5vw,38px);margin:0 0 6px}p{color:#bcaacb;margin:0 0 12px}
canvas{width:100%;max-width:720px;aspect-ratio:16/9;background:#171021;border:1px solid #63477a;border-radius:16px;display:block;touch-action:none}
#status{margin:12px 0;font-weight:700}.controls{display:grid;grid-template-columns:repeat(3,58px);gap:6px;justify-content:center;margin:12px auto}
button{border:1px solid #73558c;background:#281b37;color:white;border-radius:10px;padding:12px;min-height:44px;font-size:16px}button:active{background:#65408b}
</style></head><body><main><h1>${config.title}</h1><p>${config.instructions}</p><canvas id="game" width="960" height="540" aria-label="Playable game"></canvas><div id="party" role="status">Offline local party: ${config.localPlayers} player(s) · gamepads supported</div><div id="status" role="status">Score: 0</div>
<div class="controls"><span></span><button data-key="TouchUp">↑</button><span></span><button data-key="TouchLeft">←</button><button data-key="TouchDown">↓</button><button data-key="TouchRight">→</button></div><button id="fire" type="button">Fire / Action</button><button id="restart">Restart</button></main>
<script>
(()=>{const C=${json},canvas=document.getElementById("game"),ctx=canvas.getContext("2d"),status=document.getElementById("status");
const W=canvas.width,H=canvas.height,keys=new Set(),difficulty=C.difficulty==="easy"?0.75:C.difficulty==="hard"?1.5:1;
let player,goal,score,ended,obstacles,platforms,coins,finish,frame,jumpQueued=false,shootQueued=false,bullets=[],health=3,lastHitFrame=0,paused=false,lastProgressFrame=0;const remotePlayers=new Map(),localParty=Array.from({length:Math.max(0,C.localPlayers-1)},(_,i)=>({id:i+2,x:W*.25+(i%3)*70,y:C.mode==="runner"||C.mode==="platformer"?H-35:H*.25+Math.floor(i/3)*65,r:17,vy:0,grounded:true,color:["#38bdf8","#fb7185","#a3e635","#f59e0b","#c084fc","#2dd4bf","#f472b6"][i%7],keys:new Set()}));let localNetworkId="";
function reset(){player={x:C.mode==="platformer"?195:W/2,y:C.mode==="runner"||C.mode==="platformer"?H-35:H/2,r:19,vx:0,vy:0,grounded:true};localParty.forEach((p,i)=>{p.x=W*.25+(i%3)*70;p.y=C.mode==="runner"||C.mode==="platformer"?H-35:H*.25+Math.floor(i/3)*65;p.vy=0;p.grounded=true;p.keys.clear();});jumpQueued=false;shootQueued=false;bullets=[];health=3;lastHitFrame=0;platforms=C.mode==="platformer"?[{x:100,y:445,width:190,height:16},{x:335,y:365,width:180,height:16},{x:560,y:285,width:180,height:16},{x:770,y:215,width:150,height:16}]:[];coins=C.mode==="platformer"?[{x:145,y:420,r:11,collected:false},{x:245,y:420,r:11,collected:false},{x:380,y:340,r:11,collected:false},{x:470,y:340,r:11,collected:false},{x:610,y:260,r:11,collected:false},{x:690,y:260,r:11,collected:false},{x:820,y:190,r:11,collected:false}]:[];finish=C.mode==="platformer"?{x:875,y:140,width:35,height:75}:null;goal={x:C.mode==="platformer"?850:W*.75,y:C.mode==="platformer"?190:C.mode==="runner"?H-145:H*.5,r:13};score=0;ended=false;paused=false;frame=0;obstacles=Array.from({length:C.mode==="collect"||C.mode==="platformer"?3:6},(_,i)=>({x:100+i*130,y:C.mode==="shooter"?40+(i*48)%220:90+(i*79)%350,r:13+((i*7)%10),vx:(i%2?1:-1)*difficulty*(1+i%3),vy:(i%3?1:-1)*difficulty}));status.textContent=C.mode==="platformer"?"Coins: 0/"+coins.length+" · Reach the flag after collecting every coin":C.mode==="shooter"||C.mode==="survival"?"Health: 3 · Score: 0":"Score: 0";}
function move(){
const input=readLocalInput(0);let x=input.x,y=input.y;
if(input.action){if(C.mode==="shooter")shootQueued=true;else jumpQueued=true;}
const speed=C.mode==="runner"?5.8:4.6;
if(C.mode==="runner"||C.mode==="platformer"){
 player.vx=C.mode==="runner"?0:x*speed;
 if(C.mode==="runner"){player.x+=speed*.65;if(player.x>W+20)player.x=-20;}
 else player.x+=player.vx;
 if(jumpQueued&&player.grounded){player.vy=-10;player.grounded=false;}
 jumpQueued=false;
 const previousY=player.y;player.grounded=false;
 player.vy=Math.min(14,player.vy+.42);
 player.y+=player.vy;
 if(C.mode==="platformer"&&player.vy>=0){for(const platform of platforms){const overlaps=player.x+player.r>platform.x&&player.x-player.r<platform.x+platform.width;if(overlaps&&previousY+player.r<=platform.y&&player.y+player.r>=platform.y){player.y=platform.y-player.r;player.vy=0;player.grounded=true;break;}}}
 if(player.y>H-35){player.y=H-35;player.vy=0;player.grounded=true;}
}else{
 player.vx=x*speed;player.vy=y*speed;player.x+=player.vx;player.y+=player.vy;
}
player.x=Math.max(player.r,Math.min(W-player.r,player.x));
player.y=Math.max(player.r,Math.min(H-player.r,player.y));
}
const gamepadNetworkKeys=new Set();function readLocalInput(index){const map=C.localKeyMaps[index]||{left:[],right:[],up:[],down:[],action:[]},playerKeys=index===0?keys:localParty[index-1]?.keys||new Set(),pad=navigator.getGamepads?.()[index],matches=values=>values.some(k=>playerKeys.has(k)&&!(index===0&&C.localPlayers>1&&(k.startsWith("Arrow")||k==="Enter")));let x=(matches(map.left)?-1:0)+(matches(map.right)?1:0),y=(matches(map.up)?-1:0)+(matches(map.down)?1:0),action=matches(map.action),padX=0,padY=0,padAction=false;if(pad){const ax=Number(pad.axes?.[0])||0,ay=Number(pad.axes?.[1])||0;if(Math.abs(ax)>.2)padX=ax>0?1:-1;if(Math.abs(ay)>.2)padY=ay>0?1:-1;if(pad.buttons?.[14]?.pressed)padX=-1;if(pad.buttons?.[15]?.pressed)padX=1;if(pad.buttons?.[12]?.pressed)padY=-1;if(pad.buttons?.[13]?.pressed)padY=1;padAction=Boolean(pad.buttons?.[0]?.pressed||pad.buttons?.[1]?.pressed);x=padX||x;y=padY||y;action=action||padAction;}if(index===0){const next=new Set();if(padX<0)next.add("ArrowLeft");if(padX>0)next.add("ArrowRight");if(padY<0)next.add("ArrowUp");if(padY>0)next.add("ArrowDown");if(padAction)next.add(" ");for(const key of gamepadNetworkKeys)if(!next.has(key))emitNetworkKey(key,false,"gamepad");for(const key of next)if(!gamepadNetworkKeys.has(key))emitNetworkKey(key,true,"gamepad");gamepadNetworkKeys.clear();next.forEach(key=>gamepadNetworkKeys.add(key));}return {x,y,action};}
function moveLocalPlayers(){const speed=C.mode==="runner"?5.8:4.6;for(let i=0;i<localParty.length;i++){const p=localParty[i],input=readLocalInput(i+1);if(C.mode==="runner"||C.mode==="platformer"){if(C.mode==="runner"){p.x+=speed*.65;if(p.x>W+20)p.x=-20;}else p.x+=input.x*speed;if(input.action&&p.grounded){p.vy=-10;p.grounded=false;}const previousY=p.y;p.grounded=false;p.vy=Math.min(14,p.vy+.42);p.y+=p.vy;if(C.mode==="platformer"&&p.vy>=0){for(const platform of platforms){const overlaps=p.x+p.r>platform.x&&p.x-p.r<platform.x+platform.width;if(overlaps&&previousY+p.r<=platform.y&&p.y+p.r>=platform.y){p.y=platform.y-p.r;p.vy=0;p.grounded=true;break;}}}if(p.y>H-35){p.y=H-35;p.vy=0;p.grounded=true;}}else{p.x=Math.max(p.r,Math.min(W-p.r,p.x+input.x*speed));p.y=Math.max(p.r,Math.min(H-p.r,p.y+input.y*speed));}if(input.action&&C.mode==="shooter"&&frame%8===0)bullets.push({x:p.x,y:p.y-p.r,r:5});}}
function moveRemotePlayers(){for(const remote of remotePlayers.values()){const k=remote.keys;const dx=(k.has("ArrowRight")||k.has("d")||k.has("D")?1:0)-(k.has("ArrowLeft")||k.has("a")||k.has("A")?1:0);const dy=(k.has("ArrowDown")||k.has("s")||k.has("S")?1:0)-(k.has("ArrowUp")||k.has("w")||k.has("W")?1:0);remote.x=Math.max(remote.r,Math.min(W-remote.r,remote.x+dx*3.2));remote.y=Math.max(remote.r,Math.min(H-remote.r,remote.y+dy*3.2));}}
function draw(){ctx.clearRect(0,0,W,H);ctx.fillStyle="#21172c";ctx.fillRect(0,0,W,H);ctx.strokeStyle="#352641";for(let x=0;x<W;x+=48){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}for(let y=0;y<H;y+=48){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
if(C.mode==="platformer"){ctx.fillStyle="#5b426d";for(const platform of platforms){ctx.fillRect(platform.x,platform.y,platform.width,platform.height);ctx.fillStyle="#b68ae8";ctx.fillRect(platform.x,platform.y,platform.width,4);ctx.fillStyle="#5b426d";}for(const coin of coins){if(coin.collected)continue;ctx.fillStyle="#fbbf24";ctx.beginPath();ctx.arc(coin.x,coin.y,coin.r,0,Math.PI*2);ctx.fill();ctx.strokeStyle="#fff0a8";ctx.lineWidth=3;ctx.stroke();}if(finish){ctx.fillStyle="#e9e1f4";ctx.fillRect(finish.x+7,finish.y,5,finish.height);ctx.fillStyle="#a78bfa";ctx.fillRect(finish.x+12,finish.y,24,18);}}
if(C.mode!=="shooter"&&C.mode!=="platformer"){ctx.fillStyle=C.goalColor;ctx.beginPath();ctx.arc(goal.x,goal.y,goal.r,0,Math.PI*2);ctx.fill();}
ctx.fillStyle=C.playerColor;ctx.beginPath();ctx.arc(player.x,player.y,player.r,0,Math.PI*2);ctx.fill();for(const local of localParty){ctx.fillStyle=local.color;ctx.beginPath();ctx.arc(local.x,local.y,local.r,0,Math.PI*2);ctx.fill();}for(const remote of remotePlayers.values()){ctx.fillStyle=remote.color;ctx.beginPath();ctx.arc(remote.x,remote.y,remote.r,0,Math.PI*2);ctx.fill();}
ctx.fillStyle=C.mode==="survival"?"#ef4444":"#fb7185";for(const o of obstacles){ctx.beginPath();ctx.arc(o.x,o.y,o.r,0,Math.PI*2);ctx.fill();}
ctx.fillStyle=C.goalColor;for(const b of bullets){ctx.beginPath();ctx.arc(b.x,b.y,b.r,0,Math.PI*2);ctx.fill();}
ctx.fillStyle="#fff";ctx.font="20px system-ui";ctx.fillText(C.mode==="platformer"?"Move with ← → / A D · Jump with ↑ / Space · Collect every coin and reach the flag.":C.mode==="shooter"?"Move and fire upward to stop incoming enemies.":C.mode==="survival"?"Collect supplies and avoid the creatures.":"Collect the glowing target. Avoid hazards.",22,34);}
function emitProgress(){if(frame-lastProgressFrame<120)return;lastProgressFrame=frame;window.parent.postMessage({type:"NYX_GAME_PROGRESS",payload:{version:1,dimension:"2d",score,health,ended,frame,player:{x:player.x,y:player.y},goal:{x:goal.x,y:goal.y},coins:coins.map(coin=>({x:coin.x,y:coin.y,r:coin.r,collected:coin.collected})),obstacles:obstacles.map(o=>({x:o.x,y:o.y,r:o.r,vx:o.vx,vy:o.vy})),localPlayers:localParty.map(p=>({x:p.x,y:p.y}))}},"*");}
function loop(){if(paused){draw();requestAnimationFrame(loop);return;}frame++;if(!ended){move();moveLocalPlayers();moveRemotePlayers();const party=[player,...localParty],hit=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)<a.r+b.r;
if(C.mode==="shooter"){
 if(shootQueued){bullets.push({x:player.x,y:player.y-player.r,r:5});shootQueued=false;}
 for(const o of obstacles)o.y+=2.1*difficulty;
 for(const b of bullets)b.y-=9;
 bullets=bullets.filter(b=>b.y>-12);
 for(let i=obstacles.length-1;i>=0;i--){const index=bullets.findIndex(b=>hit(b,obstacles[i]));if(index>=0){obstacles.splice(i,1);bullets.splice(index,1);score++;}}
 for(const o of obstacles){if(o.y>H+o.r){o.y=-o.r;o.x=40+Math.random()*(W-80);health--;}}
 if(obstacles.some(o=>party.some(member=>hit(member,o)))&&frame-lastHitFrame>45){health--;lastHitFrame=frame;}
 if(obstacles.length===0)obstacles=Array.from({length:6},(_,i)=>({x:70+i*145,y:-i*45,r:16,vx:0,vy:2*difficulty}));
 status.textContent="Health: "+health+" · Enemies stopped: "+score;
 if(health<=0){ended=true;status.textContent="Game over · Enemies stopped: "+score+" · Press Restart";}
}else if(C.mode==="survival"){
 for(const o of obstacles){const dx=player.x-o.x,dy=player.y-o.y,distance=Math.max(1,Math.hypot(dx,dy));o.x+=dx/distance*1.15*difficulty;o.y+=dy/distance*1.15*difficulty;}
 if(obstacles.some(o=>party.some(member=>hit(member,o)))&&frame-lastHitFrame>55){health--;lastHitFrame=frame;status.textContent="Health: "+health+" · Supplies: "+score;}
 if(party.some(member=>hit(member,goal))){score++;goal.x=55+Math.random()*(W-110);goal.y=55+Math.random()*(H-110);if(score%2===0)obstacles.push({x:Math.random()*W,y:Math.random()*H,r:17,vx:0,vy:0});status.textContent="Health: "+health+" · Supplies: "+score;}
 if(health<=0){ended=true;status.textContent="Survival ended · Supplies: "+score+" · Press Restart";}
}else if(C.mode==="platformer"){
 for(const o of obstacles){o.x+=o.vx;o.y+=o.vy;if(o.x<o.r||o.x>W-o.r)o.vx*=-1;if(o.y<o.r||o.y>H-o.r)o.vy*=-1;}
 for(const coin of coins){if(!coin.collected&&party.some(member=>hit(member,coin))){coin.collected=true;score++;}}
 status.textContent="Coins: "+score+"/"+coins.length+" · "+(coins.every(coin=>coin.collected)?"Reach the flag!":"Collect every coin");
 if(obstacles.some(o=>party.some(member=>hit(member,o)))&&frame-lastHitFrame>45){ended=true;status.textContent="Game over · Coins: "+score+"/"+coins.length+" · Press Restart";}
 const reachedFinish=finish&&party.some(member=>member.x+member.r>finish.x&&member.x-member.r<finish.x+finish.width&&member.y+member.r>finish.y&&member.y-member.r<finish.y+finish.height);
 if(reachedFinish){if(coins.every(coin=>coin.collected)){ended=true;status.textContent="Level complete! All "+coins.length+" coins collected. · Press Restart";}else{status.textContent="Collect all "+coins.length+" coins before reaching the flag ("+score+"/"+coins.length+").";}}
}else{
 for(const o of obstacles){if(C.mode!=="runner"){o.x+=o.vx;o.y+=o.vy;if(o.x<o.r||o.x>W-o.r)o.vx*=-1;if(o.y<o.r||o.y>H-o.r)o.vy*=-1;}else{o.x-=o.vx*2;if(o.x<0)o.x=W+o.r;}}
 if(party.some(member=>hit(member,goal))){score++;status.textContent="Score: "+score;goal.x=60+Math.random()*(W-120);goal.y=C.mode==="runner"?H-145:60+Math.random()*(H-120);if(score%3===0)obstacles.push({x:Math.random()*W,y:Math.random()*H,r:14,vx:2*difficulty,vy:-2*difficulty});}
 if(obstacles.some(o=>party.some(member=>hit(member,o)))){ended=true;status.textContent="Game over · Score: "+score+" · Press Restart";}
}}
emitProgress();draw();requestAnimationFrame(loop);}
window.addEventListener("message",e=>{if(e.source!==window.parent||!e.data)return;const m=e.data;if(m.type==="NYX_GAME_RESTORE_PROGRESS"){const p=m.payload;if(p?.version===1&&p.dimension==="2d"){if(p.player){player.x=Math.max(player.r,Math.min(W-player.r,Number.isFinite(Number(p.player.x))?Number(p.player.x):player.x));player.y=Math.max(player.r,Math.min(H-player.r,Number.isFinite(Number(p.player.y))?Number(p.player.y):player.y));}if(p.goal){goal.x=Math.max(goal.r,Math.min(W-goal.r,Number.isFinite(Number(p.goal.x))?Number(p.goal.x):goal.x));goal.y=Math.max(goal.r,Math.min(H-goal.r,Number.isFinite(Number(p.goal.y))?Number(p.goal.y):goal.y));}if(Array.isArray(p.coins))coins=p.coins.slice(0,20).map(coin=>({...coin,collected:coin.collected===true}));if(Array.isArray(p.obstacles)&&p.obstacles.length)obstacles=p.obstacles.slice(0,100).map(o=>({...o}));if(Array.isArray(p.localPlayers))p.localPlayers.slice(0,localParty.length).forEach((saved,i)=>{localParty[i].x=Math.max(localParty[i].r,Math.min(W-localParty[i].r,Number.isFinite(Number(saved.x))?Number(saved.x):localParty[i].x));localParty[i].y=Math.max(localParty[i].r,Math.min(H-localParty[i].r,Number.isFinite(Number(saved.y))?Number(saved.y):localParty[i].y));});score=Math.max(0,Number(p.score)||0);health=Math.max(0,Number(p.health)||0);ended=p.ended===true;frame=Math.max(0,Number(p.frame)||0);lastProgressFrame=frame;status.textContent="Restored · Score: "+score+" · Health: "+health;draw();}return;}if(m.type==="NYX_GAME_PAUSE"){paused=true;return;}if(m.type==="NYX_GAME_RESUME"){paused=false;return;}if(m.type==="NYX_GAME_RESTART"){reset();return;}if(m.type==="NYX_GAME_SET_LOCAL_ID"){localNetworkId=String(m.userId||"");return;}if(m.type==="NYX_GAME_REMOTE_LEAVE"){remotePlayers.delete(String(m.userId||""));return;}if(m.type==="NYX_GAME_REMOTE_INPUT"){const p=m.payload||{},id=String(p.userId||"");if(!id||id===localNetworkId)return;let remote=remotePlayers.get(id);if(!remote){remote={x:W*.25+remotePlayers.size*35,y:H*.5,r:16,keys:new Set(),color:["#38bdf8","#fb7185","#a3e635","#f59e0b","#c084fc"][remotePlayers.size%5]};remotePlayers.set(id,remote);}const input=p.input||{};if(Array.isArray(input.keys))remote.keys=new Set(input.keys.map(String));else if(input.key){if(input.pressed)remote.keys.add(input.key);else remote.keys.delete(input.key);}}});
function emitNetworkKey(key,pressed,source="keyboard"){if(source==="keyboard"&&C.localPlayers>1&&(key.startsWith("Arrow")||C.localKeyMaps.slice(1).some(map=>Object.values(map).some(values=>values.includes(key)))))return;const networkKey=({TouchUp:"ArrowUp",TouchDown:"ArrowDown",TouchLeft:"ArrowLeft",TouchRight:"ArrowRight",TouchAction:" "})[key]||key;window.parent.postMessage({type:"NYX_GAME_LOCAL_INPUT",key:networkKey,pressed},"*");}
window.addEventListener("keydown",e=>{if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"," "].includes(e.key))e.preventDefault();if(e.key===" "&&!keys.has(e.key)){if(C.mode==="shooter")shootQueued=true;else jumpQueued=true;}if(C.localPlayers===1&&["ArrowUp","w","W"].includes(e.key)&&!keys.has(e.key)&&C.mode!=="shooter")jumpQueued=true;keys.add(e.key);localParty.forEach((p,i)=>{const map=C.localKeyMaps[i+1];if(map&&Object.values(map).some(values=>values.includes(e.key)))p.keys.add(e.key);});emitNetworkKey(e.key,true);});
window.addEventListener("keyup",e=>{keys.delete(e.key);localParty.forEach(p=>p.keys.delete(e.key));emitNetworkKey(e.key,false);});
document.querySelectorAll("[data-key]").forEach(b=>{const key=b.dataset.key;b.addEventListener("pointerdown",e=>{e.preventDefault();if((key==="ArrowUp"||key==="TouchUp")&&C.mode!=="shooter")jumpQueued=true;keys.add(key);emitNetworkKey(key,true,"touch");});["pointerup","pointerleave","pointercancel"].forEach(n=>b.addEventListener(n,()=>{keys.delete(key);emitNetworkKey(key,false,"touch");}));});
document.getElementById("fire").hidden=C.mode!=="shooter";document.getElementById("fire").addEventListener("pointerdown",e=>{e.preventDefault();if(C.mode==="shooter")shootQueued=true;});
document.getElementById("restart").onclick=reset;reset();loop();})();
</script></body></html>`;
  return attachGenreEngineRuntime(html,genres.length?genres:[mode],brief||instructions);
}

export function buildGameFile(options){return new Blob([createGameHtml(options)],{type:"text/html;charset=utf-8"});}
