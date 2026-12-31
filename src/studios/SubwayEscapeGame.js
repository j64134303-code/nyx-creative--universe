import { createGame2_5DScene } from "./Game2_5DSystems.js";
export function createSubwayEscapeGameHtml({ title = "Subway Escape: Night Shift", gameInstanceId = "" } = {}) {
  const safeTitle = String(title).replace(/[<>&"]/g, "");
  const storageKeySuffix = String(gameInstanceId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  const sceneProfile = createGame2_5DScene({ width: 960, height: 600, camera: { focalLength: 610, zoom: 1 }, layers: [{ id: "far", depth: 150, parallax: 0.42, visible: true }, { id: "world", depth: 0, parallax: 1, visible: true }, { id: "foreground", depth: -65, parallax: 1.08, visible: true }] }).snapshot();
  const sceneProfileJson = JSON.stringify(sceneProfile).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><title>${safeTitle}</title>
<style>
*{box-sizing:border-box}html,body{margin:0;background:#08090e;color:#eee;font:14px system-ui;overflow:hidden;touch-action:none}main{height:100dvh;min-height:500px;display:flex;flex-direction:column;padding:8px;gap:7px;max-width:1100px;margin:auto}header,#hud,#controls,.actions{display:flex;align-items:center;justify-content:space-between;gap:7px;flex-wrap:wrap}h1{font-size:20px;color:#e7d9b6;margin:0}.pill{background:#191a20;border:1px solid #444;border-radius:18px;padding:5px 9px;font-size:12px}#objective{color:#f4d78b;font-weight:700;font-size:12px}#stage{position:relative;flex:1;min-height:280px;border:1px solid #555;border-radius:9px;overflow:hidden}canvas{width:100%;height:100%;display:block;touch-action:none}#toast{position:absolute;top:10px;left:50%;transform:translateX(-50%);background:#111e;border:1px solid #86734d;padding:8px 12px;border-radius:8px;color:#ffe7a6;max-width:90%;text-align:center}button{background:#27282d;color:#f3ead7;border:1px solid #675c4c;border-radius:9px;padding:9px;min-height:40px;font-weight:650}.pad{display:grid;grid-template-columns:repeat(3,45px);grid-template-rows:repeat(2,40px);gap:4px}.pad button{font-size:18px;padding:2px}.up{grid-column:2}.left{grid-column:1;grid-row:2}.down{grid-column:2;grid-row:2}.right{grid-column:3;grid-row:2}#help{text-align:center;font-size:11px;color:#aaa}
</style></head><body><main><header><h1>${safeTitle}</h1><div id="hud"><span class="pill" id="health"></span><span class="pill" id="inventory"></span><span class="pill" id="save">Saved</span></div></header><div id="objective"></div><section id="stage"><canvas id="game" width="960" height="600"></canvas><div id="toast" hidden></div></section><div id="controls"><div class="pad"><button class="up" data-move="up">▲</button><button class="left" data-move="left">◀</button><button class="down" data-move="down">▼</button><button class="right" data-move="right">▶</button></div><div class="actions"><button id="attack">BATON / ATTACK</button><button id="interact">INTERACT</button><button id="pause">PAUSE</button><button id="restart">RESTART</button></div></div><div id="help">Move: WASD / arrows · Attack: Space · Interact: E · Find the SERVICE BATON, BRASS KEY and unlock the emergency exit.</div></main>
<script>(()=>{const createGame2_5DScene=profile=>{const state=JSON.parse(JSON.stringify(profile));const clamp=(v,a,b)=>Math.min(b,Math.max(a,Number.isFinite(Number(v))?Number(v):a));const layerFor=id=>state.layers.find(layer=>layer.id===id)||state.layers.find(layer=>layer.id==="world")||state.layers[0]||{depth:0,parallax:1};return{moveCamera(x,y,zoom=state.camera.zoom){state.camera.x=clamp(x,-1000000,1000000);state.camera.y=clamp(y,-1000000,1000000);state.camera.zoom=clamp(zoom,.05,20);},projectPoint(point={}){const layer=layerFor(point.layer||"world"),depth=clamp((Number(point.z)||0)+layer.depth,-state.camera.focalLength+1,100000),perspective=state.camera.focalLength/(state.camera.focalLength+depth),scale=perspective*state.camera.zoom;return{screen:{x:state.width/2+((Number(point.x)||0)-state.camera.x)*scale*layer.parallax,y:state.height/2+((Number(point.y)||0)-state.camera.y)*scale-depth*.12,scale}}}}};const sceneProfile=${sceneProfileJson};const c=document.getElementById("game"),x=c.getContext("2d"),W=960,H=600,K="nyx.subway-escape-night-shift.level1.v1${storageKeySuffix ? "." + storageKeySuffix : ""}",$=id=>document.getElementById(id),keys=new Set(),touch=new Set();let paused=false,won=false,frame=0,hitWait=0,attackWait=0,toastWait=0,last=0;
const walls=[{x:0,y:0,w:960,h:25},{x:0,y:575,w:960,h:25},{x:0,y:0,w:25,h:600},{x:935,y:0,w:25,h:600},{x:220,y:120,w:20,h:140},{x:220,y:360,w:20,h:140},{x:470,y:60,w:20,h:160},{x:470,y:340,w:20,h:180},{x:690,y:120,w:20,h:150},{x:690,y:380,w:20,h:130},{x:300,y:300,w:130,h:18},{x:530,y:250,w:120,h:18}];
const fresh=()=>({p:{x:95,y:470,r:13,s:2.7},g:{x:810,y:100,r:17,hp:4,alert:false,stun:0,patrol:0},key:{x:365,y:255,taken:false},baton:{x:130,y:390,taken:false},hasKey:false,hasBaton:false,hp:3,open:false,seconds:0});let S=fresh();
let storageLoaded=false;function say(t){$("toast").textContent=t;$("toast").hidden=false;toastWait=180}function save(){if(!storageLoaded)return;const value=JSON.stringify(S);try{localStorage.setItem(K,value);$("save").textContent="Progress saved"}catch(e){parent.postMessage({type:"NYX_GAME_STORAGE_SAVE",key:K,value},"*");$("save").textContent="Saving…"}}
function load(){try{const s=JSON.parse(localStorage.getItem(K)||"null");storageLoaded=true;if(!s||!s.p||!s.g)return false;S={...fresh(),...s};return true}catch(e){parent.postMessage({type:"NYX_GAME_STORAGE_LOAD",key:K},"*");return false}}
function reset(){S=fresh();paused=false;won=false;save();say("New shift. Find the baton and brass key.");}
function blocked(a,b,r){return walls.some(w=>a+r>w.x&&a-r<w.x+w.w&&b+r>w.y&&b-r<w.y+w.h)}
function move(o,dx,dy){if(!blocked(o.x+dx,o.y,o.r))o.x+=dx;if(!blocked(o.x,o.y+dy,o.r))o.y+=dy;o.x=Math.max(40,Math.min(920,o.x));o.y=Math.max(40,Math.min(560,o.y))}
function held(...a){return a.some(k=>keys.has(k)||touch.has(k))}function dist(a,b){return Math.hypot(a.x-b.x,a.y-b.y)}
function hud(){$("health").textContent="Health: "+("♥ ".repeat(S.hp))+("♡ ".repeat(3-S.hp));$("inventory").textContent="Inventory: "+[S.hasBaton?"Baton":"",S.hasKey?"Brass key":""].filter(Boolean).join(" + ");$("objective").textContent=won?"LEVEL 1 COMPLETE — YOU ESCAPED":S.hp<=0?"CAUGHT — Restart to try again":!S.hasBaton?"Objective: Find the service baton.":!S.hasKey?"Objective: Find the brass key and avoid the guard.":"Objective: Unlock the emergency exit."}
function interact(){if(dist(S.p,S.baton)<38&&!S.baton.taken){S.baton.taken=true;S.hasBaton=true;say("Service baton collected. You can fight back.");}else if(dist(S.p,S.key)<38&&!S.key.taken){S.key.taken=true;S.hasKey=true;say("Brass key collected. The emergency exit is unlocked.");}else if(dist(S.p,{x:890,y:520})<70){if(!S.hasKey){say("Exit locked. Find the brass key.");return}S.open=true;won=true;say("You escaped the night shift!")}else say("Nothing to interact with here.");save();hud()}
function attack(){if(!S.hasBaton){say("Find the service baton first.");return}if(attackWait>0)return;attackWait=30;if(dist(S.p,S.g)<65&&S.g.hp>0){S.g.hp--;S.g.stun=40;say(S.g.hp?"Baton strike! Guard stunned.":"Guard defeated. Reach the exit.");if(!S.g.hp){S.g.x=-100;S.g.y=-100}}else say("Move closer to the guard to strike.");save()}
function tick(dt){if(paused||won)return;let dx=(held("ArrowRight","d","D","right")?1:0)-(held("ArrowLeft","a","A","left")?1:0),dy=(held("ArrowDown","s","S","down")?1:0)-(held("ArrowUp","w","W","up")?1:0);if(dx&&dy){dx*=.707;dy*=.707}move(S.p,dx*S.p.s*dt,dy*S.p.s*dt);let g=S.g,d=dist(S.p,g);if(g.hp>0){if(g.stun>0)g.stun-=dt;else{if(d<320)g.alert=true;if(g.alert){let vx=(S.p.x-g.x)/(d||1),vy=(S.p.y-g.y)/(d||1);const chaseSpeed=d<120?2.05:1.65;move(g,vx*chaseSpeed*dt,vy*chaseSpeed*dt);if(d<30&&hitWait<=0){S.hp=Math.max(0,S.hp-1);hitWait=80;say(S.hp?"The guard hit you! Keep moving.":"You were caught. Restart the level.");if(!S.hp)paused=true}}else{g.patrol+=.015*dt;let tx=790+Math.cos(g.patrol)*48,ty=100+Math.sin(g.patrol)*36,q=Math.hypot(tx-g.x,ty-g.y)||1;move(g,(tx-g.x)/q*.65*dt,(ty-g.y)/q*.65*dt)}}}if(hitWait>0)hitWait-=dt;if(attackWait>0)attackWait-=dt;S.seconds+=dt/60;if(++frame>45){frame=0;save()}hud()}
function draw(){
const scene=createGame2_5DScene(sceneProfile);scene.moveCamera(S.p.x-480,S.p.y-300,1);
const project=(wx,wy,z=0,layer="world")=>scene.projectPoint({x:wx-480,y:wy-300,z:z+(300-wy)*.42,layer}).screen;
const polygon=(points,fill,stroke=null)=>{x.beginPath();points.forEach((p,i)=>i?x.lineTo(p.x,p.y):x.moveTo(p.x,p.y));x.closePath();x.fillStyle=fill;x.fill();if(stroke){x.strokeStyle=stroke;x.lineWidth=2;x.stroke();}};
const line=(a,b,color,width=2)=>{x.beginPath();x.moveTo(a.x,a.y);x.lineTo(b.x,b.y);x.strokeStyle=color;x.lineWidth=width;x.stroke();};
const box=(wx,wy,ww,wh,color,edge)=>{const a=project(wx,wy),b=project(wx+ww,wy),c=project(wx+ww,wy+wh),d=project(wx,wy+wh);polygon([a,b,c,d],color,edge);};
const person=(wx,wy,kind,alert=false,stun=0)=>{
 const p=project(wx,wy,-8,"world"),scale=Math.max(.42,Math.min(1.18,p.scale||1)),bob=Math.sin(Date.now()/105+(kind==="guard"?1.8:0))*1.8*scale;
 x.save();x.translate(p.x,p.y);
 x.fillStyle="rgba(0,0,0,.48)";x.beginPath();x.ellipse(0,7*scale,15*scale,6*scale,0,0,Math.PI*2);x.fill();
 const coat=kind==="player"?"#315e70":stun>0?"#b38d42":alert?"#8f242b":"#5d3037";
 x.strokeStyle="#17171b";x.lineWidth=5*scale;x.lineCap="round";
 x.beginPath();x.moveTo(-5*scale,1*scale);x.lineTo(-7*scale,13*scale+bob);x.moveTo(5*scale,1*scale);x.lineTo(7*scale,13*scale-bob);x.stroke();
 x.fillStyle=kind==="player"?"#1e2932":"#29242a";x.fillRect(-10*scale,-1*scale,20*scale,12*scale);
 x.fillStyle=coat;x.beginPath();x.moveTo(-9*scale,-15*scale);x.lineTo(9*scale,-15*scale);x.lineTo(12*scale,1*scale);x.lineTo(-12*scale,1*scale);x.closePath();x.fill();
 x.strokeStyle=coat;x.lineWidth=4*scale;x.beginPath();x.moveTo(-8*scale,-12*scale);x.lineTo(-14*scale,-2*scale);x.moveTo(8*scale,-12*scale);x.lineTo(14*scale,-2*scale);x.stroke();
 x.fillStyle=kind==="player"?"#bd9274":"#a87562";x.beginPath();x.ellipse(0,-22*scale+bob,7*scale,8*scale,0,0,Math.PI*2);x.fill();
 x.fillStyle="#19171a";x.beginPath();x.arc(0,-26*scale+bob,7*scale,Math.PI,Math.PI*2);x.fill();
 if(kind==="guard"){x.fillStyle=alert?"#ff3e35":"#d4c7aa";x.fillRect(-4*scale,-23*scale+bob,2*scale,1.5*scale);x.fillRect(2*scale,-23*scale+bob,2*scale,1.5*scale);}
 x.restore();
};
x.fillStyle="#05070c";x.fillRect(0,0,W,H);
const farL=project(25,45,180,"far"),farR=project(935,45,180,"far"),nearR=project(935,575,-80,"foreground"),nearL=project(25,575,-80,"foreground");
polygon([farL,farR,nearR,nearL],"#171b23","#333943");
polygon([project(210,65,100,"far"),project(750,65,100,"far"),project(750,560,-20),project(210,560,-20)],"#292b31","#55504a");
const platformNear=[project(215,278,-10),project(745,278,-10),project(745,355,-35),project(215,355,-35)];
polygon(platformNear,"#68645c","#a39a87");
polygon([project(220,278,-10),project(740,278,-10),project(740,291,-10),project(220,291,-10)],"#c3b79d");
for(let yy=85;yy<570;yy+=28){const a=project(228,yy),b=project(732,yy);line(a,b,yy%3?"rgba(190,184,166,.10)":"rgba(190,184,166,.18)",1);}
for(let xx=245;xx<735;xx+=34){const a=project(xx,65),b=project(xx,570);line(a,b,"rgba(190,184,166,.10)",1);}
for(let lane=0;lane<2;lane++){
 const y=115+lane*170, left=project(28,y,40,"far"),right=project(205,y,40,"far"),left2=project(28,y+75,-25,"foreground"),right2=project(205,y+75,-25,"foreground");
 polygon([left,right,right2,left2],"#080b12","#30343b");
 for(let sleeper=0;sleeper<12;sleeper++){const sy=y+4+sleeper*6,a=project(35,sy,0,"world"),b=project(198,sy,0,"world");line(a,b,"#494d55",Math.max(1,3*(project(35,sy).scale||.6)));}
 const rail1=project(38,y+12),rail2=project(198,y+12),rail3=project(38,y+48),rail4=project(198,y+48);line(rail1,rail2,"#9da2a8",3);line(rail3,rail4,"#9da2a8",3);
}
for(let i=0;i<8;i++){
 const y=65+i*58, left=project(225,y,30),right=project(735,y,30);
 line(left,right,"#41464f",3);
 const p1=project(235,y),p2=project(725,y);line(p1,p2,"rgba(8,10,14,.75)",1);
}
walls.forEach(w=>{const top=project(w.x,w.y,-4),right=project(w.x+w.w,w.y,-4),bottom=project(w.x+w.w,w.y+w.h,-4),left=project(w.x,w.y+w.h,-4);polygon([top,right,bottom,left],"#424751","#74777b");const cap=project(w.x,w.y,-12),cap2=project(w.x+w.w,w.y,-12);line(cap,cap2,"#9a9486",2);});
// Deep, unlit tunnel mouths and layered track corridors are projected into perspective.
const flicker=Math.sin(Date.now()/83)>.82?.2:(.58+Math.sin(Date.now()/210)*.15);
for(const light of [{x:130,y:80,r:100},{x:430,y:85,r:92},{x:720,y:95,r:88},{x:450,y:500,r:82}]){
 const p=project(light.x,light.y,10,"far"),r=light.r*(p.scale||.6);
 x.save();x.globalAlpha=flicker;const glow=x.createRadialGradient(p.x,p.y,2,p.x,p.y,r);glow.addColorStop(0,"rgba(238,224,181,.34)");glow.addColorStop(1,"rgba(238,224,181,0)");x.fillStyle=glow;x.fillRect(p.x-r,p.y-r,r*2,r*2);x.restore();
 x.fillStyle="#aaa087";x.fillRect(p.x-18*(p.scale||.6),p.y-4,36*(p.scale||.6),6);
}
const exit=project(890,520,-10,"foreground");box(760,455,160,110,"#343943","#666c75");x.fillStyle=S.open?"#4b9c69":"#8e3b40";x.fillRect(exit.x-10,exit.y-30,30,62);x.fillStyle="#eee";x.font="bold 12px system-ui";x.fillText("EMERGENCY EXIT",exit.x-120,exit.y-42);
if(!S.hasKey){x.fillStyle="#e6b54a";x.fillText("LOCKED · KEY REQUIRED",exit.x-120,exit.y-23);x.strokeStyle="#e6b54a";x.lineWidth=3;x.strokeRect(exit.x+1,exit.y-8,12,17);}
if(!S.baton.taken){const p=project(S.baton.x,S.baton.y,-10);x.save();x.translate(p.x,p.y);x.rotate(-.5);x.fillStyle="#bd914f";x.fillRect(-16*(p.scale||.6),-3,32*(p.scale||.6),6);x.restore();}
if(!S.key.taken){const p=project(S.key.x,S.key.y,-12);x.fillStyle="#d9aa35";x.beginPath();x.arc(p.x,p.y,6*(p.scale||.6),0,Math.PI*2);x.fill();x.fillRect(p.x+3,p.y-2,17*(p.scale||.6),4*(p.scale||.6));}
const actors=[{kind:"player",y:S.p.y,draw:()=>person(S.p.x,S.p.y,"player")},...(S.g.hp>0?[{kind:"guard",y:S.g.y,draw:()=>person(S.g.x,S.g.y,"guard",S.g.alert,S.g.stun)}]:[])].sort((a,b)=>a.y-b.y);actors.forEach(actor=>actor.draw());
if(S.g.hp>0){const p=project(S.g.x,S.g.y,-30);x.fillStyle="#171316";x.fillRect(p.x-17,p.y-38,34,4);x.fillStyle="#d64a48";x.fillRect(p.x-17,p.y-38,34*S.g.hp/4,4);x.fillStyle="#eee";x.font="10px system-ui";x.fillText(S.g.alert?"GUARD · HUNTING":"GUARD · PATROL",p.x-40,p.y-44);}
x.fillStyle="#c4b99e";x.font="bold 16px system-ui";x.fillText("PLATFORM 1 · NIGHT SERVICE",24,26);x.fillStyle="#8f969f";x.font="11px system-ui";x.fillText("ABANDONED STATION · STAFF ACCESS ONLY",24,H-12);
if(paused&&!won){x.fillStyle="#000a";x.fillRect(0,0,W,H);x.fillStyle="#fff";x.font="bold 34px system-ui";x.fillText(S.hp?"PAUSED":"CAUGHT",420,300)}if(won){x.fillStyle="#000b";x.fillRect(0,0,W,H);x.fillStyle="#f5dfa6";x.textAlign="center";x.font="bold 42px system-ui";x.fillText("YOU ESCAPED",480,290);x.font="18px system-ui";x.fillText("Subway Escape · Level 1 complete",480,330);x.textAlign="left"}
} function loop(t){let dt=Math.min(2,(t-last)/16.67||1);last=t;tick(dt);draw();if(toastWait>0&&!--toastWait)$("toast").hidden=true;requestAnimationFrame(loop)}
addEventListener("keydown",e=>{if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"," "].includes(e.key))e.preventDefault();keys.add(e.key);if(e.key===" ")attack();if(e.key.toLowerCase()==="e")interact();if(e.key.toLowerCase()==="p")paused=!paused});addEventListener("keyup",e=>keys.delete(e.key));
document.querySelectorAll("[data-move]").forEach(b=>{let k=b.dataset.move;b.addEventListener("pointerdown",e=>{e.preventDefault();touch.add(k);b.setPointerCapture?.(e.pointerId)});["pointerup","pointercancel","lostpointercapture"].forEach(n=>b.addEventListener(n,()=>touch.delete(k)))});
$("attack").onclick=attack;$("interact").onclick=interact;$("pause").onclick=()=>{paused=!paused;say(paused?"Paused":"Back in the station")};$("restart").onclick=()=>{if(confirm("Restart Level 1 and replace this save?"))reset()};addEventListener("message",e=>{if(e.source!==parent||!e.data||e.data.key!==K)return;if(e.data.type==="NYX_GAME_STORAGE_LOADED"){try{const s=JSON.parse(e.data.value||"null");if(s&&s.p&&s.g){S={...fresh(),...s};say("Saved game restored. Continue your night shift.")}else say("Find the service baton, brass key and emergency exit.");storageLoaded=true;hud()}catch{storageLoaded=true;}}if(e.data.type==="NYX_GAME_STORAGE_SAVED")$("save").textContent="Progress saved";if(e.data.type==="NYX_GAME_STORAGE_ERROR")$("save").textContent="Save unavailable"});addEventListener("beforeunload",save);
if(load())say("Saved game restored. Continue your night shift.");else say("Find the service baton, brass key and emergency exit.");hud();requestAnimationFrame(loop)
})();</script></body></html>`;
}