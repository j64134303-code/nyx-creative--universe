/**
 * NYX HTML5 Game Runtime — Level 1 engine foundation.
 * Self-contained browser runtime: fixed-step simulation, input abstraction,
 * collision helpers, enemy steering, projectiles, pickups, particles,
 * progression, pause/restart, responsive canvas and touch controls.
 * This is a 2D runtime with prototype realtime room input/state sync; it does not claim 3D or competitive-grade server authority.
 */
export const GAME_MODES = [
  { id:"collect", label:"Collect & avoid" },
  { id:"runner", label:"Endless runner" },
  { id:"topdown", label:"Top-down explorer" },
  { id:"platformer", label:"Platform jumper" },
  { id:"arena", label:"Arena combat" },
  { id:"puzzle", label:"Grid puzzle" },
  { id:"racing", label:"Top-down racing" }
];

const safeText=(value,max=120)=>String(value??"").replace(/[<>]/g,"").trim().slice(0,max);
const escapeHtml=value=>safeText(value,300).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));

export function createGameHtml({title="NYX Game",mode="collect",instructions="",playerColor="#a78bfa",goalColor="#fbbf24",difficulty="normal",seed=1,players=1,groupMode="solo"}={}) {
 const config={
  title:escapeHtml(title)||"NYX Game",
  mode:GAME_MODES.some(item=>item.id===mode)?mode:"collect",
  instructions:escapeHtml(instructions)||"Explore, complete objectives and avoid danger.",
  playerColor:/^#[0-9a-f]{6}$/i.test(playerColor)?playerColor:"#a78bfa",
  goalColor:/^#[0-9a-f]{6}$/i.test(goalColor)?goalColor:"#fbbf24",
  difficulty:["easy","normal","hard"].includes(difficulty)?difficulty:"normal",
  seed:Number.isFinite(Number(seed))?Number(seed):1,
  players:Math.max(1,Math.min(4,Number(players)||1)),
  groupMode:["solo","local-coop","online"].includes(groupMode)?groupMode:"solo"
 };
 const json=JSON.stringify(config).replace(/</g,"\\u003c");
 return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><meta name="theme-color" content="#0b0712"><title>${config.title}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0b0712;color:#f5eafa;font:15px system-ui;display:grid;min-height:100vh;place-items:center;padding:14px}main{width:min(100%,900px);text-align:center}h1{font-size:clamp(22px,5vw,38px);margin:0 0 5px}p{color:#bcaacb;margin:0 0 10px}canvas{width:100%;aspect-ratio:16/9;background:#171021;border:1px solid #63477a;border-radius:14px;display:block;touch-action:none}#status{margin:10px 0;font-weight:700;min-height:24px}.bar{display:flex;gap:8px;justify-content:center;flex-wrap:wrap}.controls{display:grid;grid-template-columns:repeat(3,54px);gap:5px;justify-content:center;margin:10px auto}.controls button,button{border:1px solid #73558c;background:#281b37;color:white;border-radius:10px;padding:10px;min-height:42px;font-size:15px;touch-action:none}.controls button:active,button:active{background:#65408b}.hint{font-size:12px;color:#9e8cab}
</style></head><body><main><h1>${config.title}</h1><p>${config.instructions}</p><canvas id="game" width="960" height="540" aria-label="Playable NYX game"></canvas><div id="status" role="status" aria-live="polite">Loading game…</div>
<div class="bar"><button id="pause">Pause</button><button id="restart">Restart</button></div>
<div class="controls" aria-label="Player one touch controls"><span></span><button data-key="w">P1 ↑</button><span></span><button data-key="a">←</button><button data-key="s">↓</button><button data-key="d">→</button></div><div class="controls" aria-label="Player two touch controls"><span></span><button data-key="ArrowUp">P2 ↑</button><span></span><button data-key="ArrowLeft">←</button><button data-key="ArrowDown">↓</button><button data-key="ArrowRight">→</button></div><div class="bar"><button data-key=" ">P1 Action / Jump</button><button data-key="Enter">P2 Action / Jump</button></div><p class="hint" id="hint">P1 WASD · P2 arrows · P3 TFGH · P4 IJKL</p></main>
<script>
(()=>{"use strict";
const C=${json},canvas=document.getElementById("game"),ctx=canvas.getContext("2d"),status=document.getElementById("status"),hint=document.getElementById("hint");
const W=canvas.width,H=canvas.height,keys=new Set(),TAU=Math.PI*2,PLAYER_COLORS=[C.playerColor,"#38bdf8","#fb923c","#4ade80"];
const difficulty=C.difficulty==="easy"?.78:C.difficulty==="hard"?1.35:1;
let state,previous=0,accumulator=0,raf=0,paused=false,actionQueued=false,seed=(C.seed>>>0)||1,localPlayerIndex=0,remoteInputs={};
function random(){seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;}
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const overlap=(a,b)=>distance(a,b)<(a.r||0)+(b.r||0);
function entity(x,y,r,extra={}){return {x,y,r,...extra};}
function setStatus(message){status.textContent=message;}
function reset(){
 seed=(C.seed>>>0)||1;paused=false;actionQueued=false;
 const p=entity(C.mode==="platformer"?100:W/2,C.mode==="platformer"?H-65:H/2,16,{vx:0,vy:0,grounded:false,hp:3,invulnerable:0,angle:0,id:0});
 const players=Array.from({length:C.players},(_,i)=>i===0?p:entity(C.mode==="platformer"?100+i*48:W/2+(i%2?1:-1)*(70+Math.floor(i/2)*45),C.mode==="platformer"?H-65:H/2+(i%2?1:-1)*65,16,{vx:0,vy:0,grounded:false,hp:3,invulnerable:0,angle:0,id:i}));
 state={player:p,players,score:0,level:1,lives:3,frame:0,lastPuzzleMove:0,time:0,ended:false,won:false,goal:null,enemies:[],obstacles:[],platforms:[],bullets:[],enemyBullets:[],particles:[],pickups:[],trackOffset:0,lap:0,checkpoint:0,moveCount:0};
 const count=C.mode==="collect"?4:C.mode==="runner"?5:C.mode==="arena"?5:3;
 state.obstacles=Array.from({length:count},(_,i)=>entity(110+i*145,100+(i*83)%330,13+(i%3)*4,{vx:(i%2?1:-1)*(.8+i%3)*difficulty,vy:(i%3?1:-1)*(.6+i%2)*difficulty}));
 state.goal=entity(C.mode==="platformer"?850:W*.76,C.mode==="platformer"?H-160:H*.5,14);
 if(C.mode==="platformer")state.platforms=[{x:35,y:470,w:205},{x:275,y:395,w:170},{x:490,y:325,w:170},{x:700,y:250,w:200},{x:0,y:520,w:960}];
 if(C.mode==="arena")state.enemies=Array.from({length:count},(_,i)=>entity(130+i*145,100+(i%2)*300,15,{hp:2, speed:(.8+random())*difficulty,fire:80+Math.floor(random()*100)}));
 if(C.mode==="puzzle"){state.goal=null;state.grid={cols:12,rows:7,cell:54,ox:156,oy:81,tiles:Array.from({length:84},()=>random()<.19?1:0)};state.grid.tiles[0]=0;state.grid.tiles[36]=0;state.grid.tiles[47]=0;p.x=183;p.y=108;p.r=17;state.puzzleTarget=entity(777,405,17);}
 if(C.mode==="racing"){p.x=480;p.y=430;p.r=13;p.angle=-Math.PI/2;state.obstacles=Array.from({length:8},(_,i)=>entity(250+(i%4)*150,70+Math.floor(i/4)*190,18,{vx:0,vy:0}));state.goal=entity(480,75,22);}
 if(C.mode==="runner"){p.x=160;p.y=H-80;p.r=17;state.goal=entity(W+500,H-80,12);state.obstacles=Array.from({length:5},(_,i)=>entity(W+160+i*190,H-45-(i%2)*40,16,{vx:0,vy:0}));}
 updateHud();
}
function updateHud(){const extra=C.mode==="arena"?" · Team HP "+state.players.reduce((n,p)=>n+p.hp,0):C.mode==="racing"?" · Laps "+state.lap:"";setStatus("Score: "+state.score+" · Level "+state.level+" · Players "+state.players.length+extra+(paused?" · Paused":""));}
function burst(x,y,color="#fbbf24",n=12){for(let i=0;i<n;i++){const a=random()*TAU,s=1+random()*4;state.particles.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:22+random()*20,color});}}
function moveVector(index=0){if(C.groupMode==="online"&&index!==localPlayerIndex){const remote=remoteInputs[index]||{x:0,y:0};return{x:remote.x||0,y:remote.y||0};}const controlIndex=C.groupMode==="online"?0:index;const maps=[["a","d","w","s"],["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"],["f","h","t","g"],["j","l","i","k"]];const m=maps[controlIndex]||maps[0];let x=0,y=0;if(keys.has(m[0]))x--;if(keys.has(m[1]))x++;if(keys.has(m[2]))y--;if(keys.has(m[3]))y++;const l=Math.hypot(x,y)||1;return{x:x/l,y:y/l};}
function spawnLevel(){state.level++;state.obstacles=Array.from({length:Math.min(14,3+state.level*2)},()=>entity(45+random()*(W-90),55+random()*(H-110),10+random()*9,{vx:(random()-.5)*3*difficulty,vy:(random()-.5)*3*difficulty}));state.goal=entity(60+random()*(W-120),60+random()*(H-120),14);state.enemies=C.mode==="arena"?Array.from({length:Math.min(12,3+state.level)},()=>entity(60+random()*(W-120),60+random()*(H-120),15,{hp:2+Math.floor(state.level/3),speed:(.8+random())*difficulty,fire:60+random()*100})):state.enemies;burst(state.goal.x,state.goal.y,"#a78bfa",28);updateHud();}
function damagePlayer(p=state.player){if(p.invulnerable>0||p.hp<=0)return;p.hp--;p.invulnerable=90;burst(p.x,p.y,"#fb7185",18);if(state.players.every(player=>player.hp<=0)){state.ended=true;setStatus("Team defeated · Score "+state.score+" · Press Restart");}else updateHud();}
function movePlayer(dt,p=state.player,index=0){
 const v=moveVector(index),actionPressed=C.groupMode==="online"?(index===localPlayerIndex?(actionQueued||keys.has(" ")||keys.has("Enter")):!!remoteInputs[index]?.action):(index===0?(actionQueued||keys.has(" ")):index===1?keys.has("Enter"):index===2?keys.has("r"):keys.has("u")),speed=(C.mode==="runner"?0:C.mode==="racing"?3.7:4.1)*difficulty;
 if(C.mode==="platformer"){
  p.vx=v.x*speed;p.x+=p.vx;const wasY=p.y,wasGrounded=p.grounded;if(actionPressed&&wasGrounded){p.vy=-10.5;p.grounded=false;}p.grounded=false;p.vy=Math.min(13,p.vy+.42*dt);p.y+=p.vy*dt; 
  for(const q of state.platforms)if(p.vy>=0&&p.x+p.r>q.x&&p.x-p.r<q.x+q.w&&wasY+p.r<=q.y&&p.y+p.r>=q.y){p.y=q.y-p.r;p.vy=0;p.grounded=true;}
  if(p.y>H+50)damagePlayer(p);
 }else if(C.mode==="runner"){
  p.y+=v.y*speed*dt;p.x=160+Math.sin(state.time*.001)*15;
  if(actionPressed&&p.y>=H-55){p.vy=-11;}p.vy=Math.min(12,p.vy+.48*dt);p.y+=p.vy*dt;if(p.y>H-38){p.y=H-38;p.vy=0;}
 }else if(C.mode==="racing"){
  if(v.x||v.y){p.angle=Math.atan2(v.y,v.x);p.x+=v.x*speed*dt;p.y+=v.y*speed*dt;}
  p.x=clamp(p.x,190,770);p.y=clamp(p.y,25,H-25);
 }else if(C.mode==="puzzle"){
  if(actionQueued&&state.frame%7===0){const cell=54,g=state.grid;let gx=Math.round((p.x-g.ox)/cell),gy=Math.round((p.y-g.oy)/cell);gx=clamp(gx,0,g.cols-1);gy=clamp(gy,0,g.rows-1);const dir=moveVector();gx=clamp(gx+Math.round(dir.x),0,g.cols-1);gy=clamp(gy+Math.round(dir.y),0,g.rows-1);if(!g.tiles[gy*g.cols+gx]){p.x=g.ox+gx*cell;p.y=g.oy+gy*cell;state.moveCount++;}}
 }else{p.x+=v.x*speed*dt;p.y+=v.y*speed*dt;}
 if(C.mode!=="platformer"&&C.mode!=="runner"&&C.mode!=="racing"&&C.mode!=="puzzle"){p.x=clamp(p.x,p.r,W-p.r);p.y=clamp(p.y,p.r,H-p.r);}
 if(p.invulnerable>0)p.invulnerable-=dt;
 actionQueued=false;
}
function updateArena(dt){
 for(const p of state.players){const fire=C.groupMode==="online"?(p.id===localPlayerIndex?(keys.has(" ")||keys.has("Enter")):!!remoteInputs[p.id]?.action):(p.id===0?keys.has(" "):p.id===1?keys.has("Enter"):p.id===2?keys.has("r"):keys.has("u"));if(fire&&state.frame%9===0){const nearest=state.enemies.reduce((best,e)=>!best||distance(p,e)<distance(p,best)?e:best,null);const a=nearest?Math.atan2(nearest.y-p.y,nearest.x-p.x):p.angle;state.bullets.push(entity(p.x,p.y,5,{vx:Math.cos(a)*8,vy:Math.sin(a)*8,life:90,owner:p.id}));}}
 for(const e of state.enemies){const target=state.players.filter(player=>player.hp>0).sort((a,b)=>distance(e,a)-distance(e,b))[0]||state.player;const dx=target.x-e.x,dy=target.y-e.y,d=Math.hypot(dx,dy)||1;e.x+=dx/d*e.speed*dt*.65;e.y+=dy/d*e.speed*dt*.65;e.fire-=dt;if(e.fire<=0){e.fire=100+random()*65;state.enemyBullets.push(entity(e.x,e.y,5,{vx:dx/d*3.2,vy:dy/d*3.2,life:160}));}for(const player of state.players)if(overlap(player,e))damagePlayer(player);}
 for(const b of state.bullets){b.x+=b.vx*dt;b.y+=b.vy*dt;b.life-=dt;for(const e of state.enemies)if(e.hp>0&&overlap(b,e)){e.hp--;b.life=0;burst(e.x,e.y);if(e.hp<=0){state.score+=100;burst(e.x,e.y,"#fb7185",20);}}}
 for(const b of state.enemyBullets){b.x+=b.vx*dt;b.y+=b.vy*dt;b.life-=dt;for(const player of state.players)if(overlap(player,b)){b.life=0;damagePlayer(player);}}
 state.bullets=state.bullets.filter(b=>b.life>0&&b.x>-20&&b.x<W+20&&b.y>-20&&b.y<H+20);state.enemyBullets=state.enemyBullets.filter(b=>b.life>0&&b.x>-20&&b.x<W+20&&b.y>-20&&b.y<H+20);state.enemies=state.enemies.filter(e=>e.hp>0);
 if(!state.enemies.length&&!state.ended){state.score+=250;spawnLevel();}
}
function update(dt){
 state.frame+=dt;state.time+=dt*16.67;state.players.forEach((p,index)=>movePlayer(dt,p,index));actionQueued=false;
 if(C.mode==="arena")updateArena(dt);
 if(C.mode==="runner"){for(const o of state.obstacles){o.x-=5.2*difficulty*dt;if(o.x<-30){o.x=W+random()*300;o.y=H-38-random()*90;}for(const player of state.players)if(overlap(player,o))damagePlayer(player);}state.score+=Math.floor(dt*2);}
 else if(C.mode==="racing"){
  const p=state.player;ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.angle);ctx.fillStyle=C.playerColor;ctx.fillRect(-17,-10,34,20);ctx.fillStyle="#fff";ctx.fillRect(4,-7,7,14);ctx.restore();
  for(const o of state.obstacles){o.y+=3.2*difficulty*dt;if(o.y>H+25){o.y=-25;o.x=240+random()*480;state.score+=10;}}
  if(state.frame%120<dt){state.lap++;updateHud();}
  for(const player of state.players)if(state.obstacles.some(o=>overlap(player,o)))damagePlayer(player);
 }else if(C.mode==="puzzle"){
  if(actionQueued)state.moveCount++;
  if(state.players.some(player=>overlap(player,state.puzzleTarget))){state.score+=100;state.puzzleTarget.x=state.grid.ox+Math.floor(random()*12)*54;state.puzzleTarget.y=state.grid.oy+Math.floor(random()*7)*54;updateHud();}
 }else if(C.mode!=="arena"){
  for(const o of state.obstacles){o.x+=o.vx*dt;o.y+=o.vy*dt;if(o.x<o.r||o.x>W-o.r)o.vx*=-1;if(o.y<o.r||o.y>H-o.r)o.vy*=-1;if(overlap(state.player,o))damagePlayer();}
  if(state.goal&&state.players.some(player=>overlap(player,state.goal))){state.score+=100;burst(state.goal.x,state.goal.y);spawnLevel();}
 }
 for(const q of state.pickups)if(state.players.some(player=>overlap(player,q))){q.taken=true;state.score+=25;burst(q.x,q.y);}
 state.pickups=state.pickups.filter(q=>!q.taken);
 for(const p of state.particles){p.x+=p.vx*dt;p.y+=p.vy*dt;p.life-=dt;}
 state.particles=state.particles.filter(p=>p.life>0);
 if(state.frame%10<dt)updateHud();
}
function draw(){
 ctx.clearRect(0,0,W,H);ctx.fillStyle="#171021";ctx.fillRect(0,0,W,H);
 ctx.strokeStyle="#30233c";ctx.lineWidth=1;for(let x=0;x<W;x+=48){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}for(let y=0;y<H;y+=48){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
 if(C.mode==="platformer"){for(const q of state.platforms){ctx.fillStyle="#614777";ctx.fillRect(q.x,q.y,q.w,13);ctx.fillStyle="#b68ae8";ctx.fillRect(q.x,q.y,q.w,3);}}
 if(C.mode==="puzzle"){const g=state.grid;for(let y=0;y<g.rows;y++)for(let x=0;x<g.cols;x++){ctx.fillStyle=g.tiles[y*g.cols+x]?"#4a365d":"#241a30";ctx.fillRect(g.ox+x*54,g.oy+y*54,49,49);}}
 if(C.mode==="racing"){ctx.fillStyle="#292334";ctx.fillRect(175,0,610,H);ctx.strokeStyle="#e8d59a";ctx.setLineDash([28,24]);ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(480,0);ctx.lineTo(480,H);ctx.stroke();ctx.setLineDash([]);for(const o of state.obstacles){ctx.fillStyle="#fb7185";ctx.fillRect(o.x-15,o.y-20,30,40);}}
 if(state.goal){ctx.fillStyle=C.goalColor;ctx.beginPath();ctx.arc(state.goal.x,state.goal.y,state.goal.r,0,TAU);ctx.fill();}
 if(state.puzzleTarget){ctx.fillStyle=C.goalColor;ctx.fillRect(state.puzzleTarget.x-12,state.puzzleTarget.y-12,24,24);}
 for(const o of state.obstacles){if(C.mode==="racing")continue;ctx.fillStyle="#fb7185";ctx.beginPath();ctx.arc(o.x,o.y,o.r,0,TAU);ctx.fill();}
 for(const e of state.enemies){ctx.fillStyle="#f97316";ctx.beginPath();ctx.arc(e.x,e.y,e.r,0,TAU);ctx.fill();ctx.fillStyle="#fff";ctx.fillRect(e.x-10,e.y-e.r-9,20,3);ctx.fillStyle="#86efac";ctx.fillRect(e.x-10,e.y-e.r-9,20*Math.max(0,e.hp/3),3);}
 for(const b of [...state.bullets,...state.enemyBullets]){ctx.fillStyle=state.bullets.includes(b)?"#fde68a":"#fb7185";ctx.beginPath();ctx.arc(b.x,b.y,b.r,0,TAU);ctx.fill();}
 for(const q of state.pickups){ctx.fillStyle="#86efac";ctx.beginPath();ctx.arc(q.x,q.y,q.r,0,TAU);ctx.fill();}
 for(const p of state.particles){ctx.globalAlpha=Math.max(0,p.life/35);ctx.fillStyle=p.color;ctx.fillRect(p.x,p.y,4,4);}ctx.globalAlpha=1;
 if(C.mode!=="racing"){for(const p of state.players){ctx.globalAlpha=p.invulnerable>0&&Math.floor(state.frame/5)%2===0?.35:1;ctx.fillStyle=PLAYER_COLORS[p.id]||C.playerColor;ctx.beginPath();ctx.arc(p.x,p.y,p.r,0,TAU);ctx.fill();ctx.globalAlpha=1;ctx.fillStyle="#fff";ctx.font="12px system-ui";ctx.fillText("P"+(p.id+1),p.x-9,p.y-22);}}
 ctx.fillStyle="#fff";ctx.font="16px system-ui";ctx.fillText(C.mode==="arena"?"SPACE: fire · Defeat all enemies":C.mode==="platformer"?"WASD / arrows: move · UP / SPACE: jump":C.mode==="puzzle"?"Move one tile at a time toward the glowing goal":C.mode==="racing"?"Steer around the track and avoid traffic":"Collect goals, avoid hazards and survive",18,27);
 if(paused||state.ended){ctx.fillStyle="#09060dcc";ctx.fillRect(0,0,W,H);ctx.fillStyle="#fff";ctx.textAlign="center";ctx.font="bold 38px system-ui";ctx.fillText(state.ended?"GAME OVER":"PAUSED",W/2,H/2);ctx.font="18px system-ui";ctx.fillText("Press "+(state.ended?"Restart":"P or Pause to resume"),W/2,H/2+34);ctx.textAlign="left";}
}
function frameLoop(now){raf=requestAnimationFrame(frameLoop);if(C.groupMode==="online"&&(state.frame%12<1||actionQueued)){const v=moveVector(localPlayerIndex);window.parent.postMessage({type:"nyx-game-player-input",x:v.x,y:v.y,action:actionQueued||keys.has(" ")||keys.has("Enter")},"*");}if(C.groupMode==="online"&&localPlayerIndex===0&&state.frame%30<1){const snapshot={frame:state.frame,time:state.time,score:state.score,level:state.level,ended:state.ended,players:state.players,enemies:state.enemies,obstacles:state.obstacles,bullets:state.bullets,enemyBullets:state.enemyBullets,goal:state.goal,puzzleTarget:state.puzzleTarget,lap:state.lap,moveCount:state.moveCount};window.parent.postMessage({type:"nyx-game-state-snapshot",snapshot},"*");}if(!previous)previous=now;const elapsed=Math.min(.05,(now-previous)/1000);previous=now;if(!paused&&!state.ended){accumulator+=elapsed*60;while(accumulator>=1){update(1);accumulator-=1;}}draw();}
function togglePause(){if(state.ended)return;paused=!paused;updateHud();}
window.addEventListener("keydown",e=>{if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"," "].includes(e.key))e.preventDefault();if((e.key===" "||e.key==="Enter")&&!keys.has(e.key))actionQueued=true;if(e.key.toLowerCase()==="p")togglePause();keys.add(e.key);});
window.addEventListener("keyup",e=>keys.delete(e.key));
window.addEventListener("message",event=>{if(event.source!==window.parent)return;const data=event.data||{};if(data.type==="nyx-game-set-player-index"&&Number.isInteger(data.playerIndex))localPlayerIndex=clamp(data.playerIndex,0,C.players-1);if(data.type==="nyx-game-remote-input"&&Number.isInteger(data.playerIndex)&&data.playerIndex!==localPlayerIndex)remoteInputs[data.playerIndex]={x:clamp(Number(data.x)||0,-1,1),y:clamp(Number(data.y)||0,-1,1),action:!!data.action};if(data.type==="nyx-game-apply-snapshot"&&data.snapshot&&C.groupMode==="online"){const snapshot=data.snapshot;Object.assign(state,snapshot);if(Array.isArray(snapshot.players))state.player=state.players[0]||state.player;updateHud();}});
document.querySelectorAll("[data-key]").forEach(b=>{const k=b.dataset.key;b.addEventListener("pointerdown",e=>{e.preventDefault();keys.add(k);if(k==="w"||k===" ")actionQueued=true;});["pointerup","pointerleave","pointercancel"].forEach(n=>b.addEventListener(n,()=>keys.delete(k)));});
document.getElementById("restart").addEventListener("click",()=>{reset();});document.getElementById("pause").addEventListener("click",togglePause);
hint.textContent=C.mode==="arena"?"Move: WASD / arrows · Fire: Space / Enter · Pause: P":C.mode==="platformer"?"Move: WASD / arrows · Jump: Up / Space · Pause: P":"Move: WASD / arrows · Action: Space · Pause: P";
reset();raf=requestAnimationFrame(frameLoop);
window.addEventListener("beforeunload",()=>cancelAnimationFrame(raf));
})();
</script></body></html>`;
}

export function buildGameFile(options){return new Blob([createGameHtml(options)],{type:"text/html;charset=utf-8"});}
