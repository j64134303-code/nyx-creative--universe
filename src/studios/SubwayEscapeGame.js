export function createSubwayEscapeGameHtml({ title = "Subway Escape: Night Shift", gameInstanceId = "" } = {}) {
  const safeTitle = String(title).replace(/[<>&"]/g, "");
  const storageKeySuffix = String(gameInstanceId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><title>${safeTitle}</title>
<style>
*{box-sizing:border-box}html,body{margin:0;background:radial-gradient(ellipse at 50% 0%,#1b2a3a 0%,#101521 48%,#090b13 100%);color:#eee;font:14px system-ui;overflow:hidden;touch-action:none}main{height:100dvh;min-height:500px;display:flex;flex-direction:column;padding:8px;gap:7px;max-width:1100px;margin:auto}header,#hud,#controls,.actions{display:flex;align-items:center;justify-content:space-between;gap:7px;flex-wrap:wrap}h1{font-size:20px;color:#e7d9b6;margin:0}.pill{background:#191a20;border:1px solid #444;border-radius:18px;padding:5px 9px;font-size:12px}#objective{color:#f7cb72;font-weight:700;font-size:12px}#stage{position:relative;flex:1;min-height:280px;border:1px solid #54758a;box-shadow:0 0 26px #28617a44;border-radius:9px;overflow:hidden}canvas{width:100%;height:100%;display:block;touch-action:none}#toast{position:absolute;top:10px;left:50%;transform:translateX(-50%);background:#111e;border:1px solid #86734d;padding:8px 12px;border-radius:8px;color:#ffe7a6;max-width:90%;text-align:center}button{background:linear-gradient(145deg,#29475a,#263b4b);color:#f3f4ff;border:1px solid #78a3ad;border-radius:9px;padding:9px;min-height:40px;font-weight:650}.pad{display:grid;grid-template-columns:repeat(3,45px);grid-template-rows:repeat(2,40px);gap:4px}.pad button{font-size:10px;font-weight:800;letter-spacing:.04em;padding:2px;min-width:52px}.up{grid-column:2}.left{grid-column:1;grid-row:2}.down{grid-column:2;grid-row:2}.right{grid-column:3;grid-row:2}#help{text-align:center;font-size:11px;color:#aaa}
</style></head><body><main><header><h1>${safeTitle}</h1><div id="hud"><span class="pill" id="health"></span><span class="pill" id="inventory"></span><span class="pill" id="save">Saved</span></div></header><div id="objective"></div><section id="stage"><canvas id="game" width="960" height="600"></canvas><div id="toast" hidden></div></section><div id="controls"><div class="pad"><button class="up" data-move="up">UP</button><button class="left" data-move="left">LEFT</button><button class="down" data-move="down">DOWN</button><button class="right" data-move="right">RIGHT</button></div><div class="actions"><button id="attack">BATON / ATTACK</button><button id="interact">INTERACT</button><button id="pause">PAUSE</button><button id="restart">RESTART</button></div></div><div id="help">Move with the on-screen UP, LEFT, DOWN and RIGHT buttons or WASD · Attack: Space · Interact: E · Find the brass key to unlock the exit.</div><details><summary>How to Play</summary><p>Explore the abandoned station, collect the service baton and brass key, avoid the guard, and unlock the emergency exit. Use UP, LEFT, DOWN and RIGHT or WASD to move. Press E or tap INTERACT near an item. Use Space or BATON / ATTACK only when the guard is close. Pause, restart, and resume your saved shift from this screen.</p></details></main>
<script>(()=>{const c=document.getElementById("game"),x=c.getContext("2d"),W=1800,H=1200,VW=960,VH=600,K="nyx.subway-escape-night-shift.level1.v1${storageKeySuffix ? "." + storageKeySuffix : ""}",$=id=>document.getElementById(id),keys=new Set(),touch=new Set();let paused=false,won=false,frame=0,hitWait=0,attackWait=0,toastWait=0,last=0;
const walls=[{x:0,y:0,w:W,h:24},{x:0,y:H-24,w:W,h:24},{x:0,y:0,w:24,h:H},{x:W-24,y:0,w:24,h:H},{x:24,y:390,w:146,h:22},{x:315,y:390,w:465,h:22},{x:945,y:390,w:415,h:22},{x:1525,y:390,w:251,h:22},{x:24,y:790,w:146,h:22},{x:315,y:790,w:465,h:22},{x:945,y:790,w:415,h:22},{x:1525,y:790,w:251,h:22},{x:580,y:24,w:22,h:76},{x:580,y:245,w:22,h:285},{x:580,y:635,w:22,h:285},{x:580,y:1025,w:22,h:151},{x:1160,y:24,w:22,h:76},{x:1160,y:245,w:22,h:285},{x:1160,y:635,w:22,h:285},{x:1160,y:1025,w:22,h:151},{x:260,y:500,w:90,h:20},{x:850,y:500,w:110,h:20},{x:1390,y:500,w:100,h:20},{x:260,y:930,w:110,h:20},{x:850,y:930,w:120,h:20},{x:1390,y:930,w:110,h:20}];
const fresh=()=>({p:{x:110,y:145,r:13,s:2.7},g:{x:1600,y:610,r:17,hp:4,alert:false,stun:0,patrol:0,lastKnown:{x:110,y:145}},crewLog:{x:800,y:145,taken:false},baton:{x:250,y:610,taken:false},fuse:{x:250,y:1010,taken:false},powerSwitch:{x:470,y:1010},card:{x:1450,y:145,taken:false},key:{x:900,y:610,taken:false},eli:{x:1450,y:1010,rescued:false},exit:{x:1680,y:1080},hidingSpot:{x:1020,y:610},hasLog:false,hasFuse:false,powerOn:false,hasCard:false,hasKey:false,hasBaton:false,eliRescued:false,hiding:false,hp:3,open:false,seconds:0});let S=fresh();
let storageLoaded=false;const embedded=window.parent!==window;function say(t){$("toast").textContent=t;$("toast").hidden=false;toastWait=180}function save(){if(!storageLoaded)return;const value=JSON.stringify(S);if(embedded){parent.postMessage({type:"NYX_GAME_STORAGE_SAVE",key:K,value},"*");$("save").textContent="Saving…";return}try{localStorage.setItem(K,value);$("save").textContent="Progress saved"}catch(e){$("save").textContent="Save unavailable"}}
function load(){if(embedded){parent.postMessage({type:"NYX_GAME_STORAGE_LOAD",key:K},"*");return false}try{const s=JSON.parse(localStorage.getItem(K)||"null");storageLoaded=true;if(!s||!s.p||!s.g)return false;S={...fresh(),...s};return true}catch(e){storageLoaded=true;return false}}
function reset(){S=fresh();paused=false;won=false;save();say("New shift. Find the baton and brass key.");}
function blocked(a,b,r){return walls.some(w=>a+r>w.x&&a-r<w.x+w.w&&b+r>w.y&&b-r<w.y+w.h)}
function move(o,dx,dy){if(!blocked(o.x+dx,o.y,o.r))o.x+=dx;if(!blocked(o.x,o.y+dy,o.r))o.y+=dy;o.x=Math.max(40,Math.min(W-40,o.x));o.y=Math.max(40,Math.min(H-40,o.y))}
function held(...a){return a.some(k=>keys.has(k)||touch.has(k))}function dist(a,b){return Math.hypot(a.x-b.x,a.y-b.y)}
function hud(){$("health").textContent="Health: "+("♥ ".repeat(S.hp))+("♡ ".repeat(3-S.hp));$("inventory").textContent="Inventory: "+[S.hasLog?"Crew log":"",S.hasBaton?"Baton":"",S.hasFuse?"Fuse":"",S.powerOn?"Power restored":"",S.hasCard?"Access card":"",S.hasKey?"Brass key":""].filter(Boolean).join(" · ");$("objective").textContent=won?"LEVEL 1 COMPLETE — YOU ESCAPED":S.hp<=0?"CAUGHT — Restart to try again":!S.hasLog?"Objective: Investigate the missing night crew and find the crew log.":!S.hasBaton?"Objective: Find the service baton on Platform 1.":!S.hasFuse?"Objective: Find a fuse in the power room.":!S.powerOn?"Objective: Restore emergency power.":!S.hasCard?"Objective: Retrieve the control-room access card.":!S.hasKey?"Objective: Find the brass key on Platform 4.":!S.eliRescued?"Objective: Rescue Eli from the service tunnel.":"Objective: Reach the emergency exit with Eli."}
function interact(){
 if(dist(S.p,S.crewLog)<42&&!S.crewLog.taken){S.crewLog.taken=true;S.hasLog=true;say("Crew log recovered. Eli's last entry points to Platform 4.");}
 else if(dist(S.p,S.baton)<42&&!S.baton.taken){S.baton.taken=true;S.hasBaton=true;say("Service baton collected. Keep it for emergencies.");}
 else if(dist(S.p,S.fuse)<42&&!S.fuse.taken){S.fuse.taken=true;S.hasFuse=true;say("Industrial fuse collected. The power room can be restored.");}
 else if(dist(S.p,S.powerSwitch)<58){if(!S.hasFuse)say("The emergency switch needs a replacement fuse.");else if(!S.powerOn){S.powerOn=true;say("Emergency power restored. Lights are on — and the guard is more alert.");}else say("Emergency power is already online.");}
 else if(dist(S.p,S.card)<45&&!S.card.taken){if(!S.powerOn)say("The control-room cabinet is sealed without power.");else{S.card.taken=true;S.hasCard=true;say("Control-room access card recovered.");}}
 else if(dist(S.p,S.key)<42&&!S.key.taken){S.key.taken=true;S.hasKey=true;say("Brass key recovered from Platform 4.");}
 else if(dist(S.p,S.eli)<58&&!S.eli.rescued){if(!S.hasCard||!S.hasLog||!S.powerOn)say("Eli is trapped behind the service access door. You need the crew log, power and access card.");else{S.eli.rescued=true;S.eliRescued=true;S.seconds+=20;say("Eli rescued. The detour cost time, but he can identify the incident.");}}
 else if(dist(S.p,S.exit)<78){if(!S.hasKey||!S.powerOn||!S.eliRescued){say("Exit locked. Restore power, find the brass key and rescue Eli.");}else{S.open=true;won=true;say("You escaped with Eli and the crew evidence.");}}
 else say("Search this area. Check the crew log, service rooms and marked hiding places.");
 save();hud();
}
function hide(){if(S.hiding){S.hiding=false;say("You leave the hiding place.");}else if(dist(S.p,S.hidingSpot)<70){S.hiding=true;S.g.lastKnown={x:S.p.x,y:S.p.y};say("You are hidden. Stay quiet while the guard searches.");}else say("Move to a marked HIDING SPACE before hiding.");save();hud();}
function attack(){if(!S.hasBaton){say("The service baton is in the Platform 1 area.");return}if(attackWait>0)return;attackWait=30;if(dist(S.p,S.g)<65&&S.g.hp>0){S.g.hp--;S.g.stun=42;say(S.g.hp?"Baton strike. The guard is stunned — escape or hide.":"The guard is down for now. Reach the exit.");if(!S.g.hp){S.g.x=-100;S.g.y=-100}}else say("The baton is a last resort. Get closer to the guard.");save();}
function tick(dt){
 if(paused||won)return;
 let dx=(held("ArrowRight","d","D","right")?1:0)-(held("ArrowLeft","a","A","left")?1:0),dy=(held("ArrowDown","s","S","down")?1:0)-(held("ArrowUp","w","W","up")?1:0);
 if(dx&&dy){dx*=.707;dy*=.707}
 if(!S.hiding)move(S.p,dx*S.p.s*dt,dy*S.p.s*dt);
 const g=S.g,d=dist(S.p,g);
 if(g.hp>0){
  if(g.stun>0)g.stun-=dt;
  else if(S.hiding){
   const target=g.lastKnown||S.p,q=dist(g,target)||1;
   if(q>18)move(g,(target.x-g.x)/q*1.1*dt,(target.y-g.y)/q*1.1*dt);
   else if(frame%180===0){g.alert=false;g.patrol+=1;}
  }else{
   if(d<390){g.alert=true;g.lastKnown={x:S.p.x,y:S.p.y};}
   if(g.alert){
    const vx=(S.p.x-g.x)/(d||1),vy=(S.p.y-g.y)/(d||1),speed=S.powerOn?2.45:(d<120?2.05:1.65);
    move(g,vx*speed*dt,vy*speed*dt);
    if(d<30&&hitWait<=0){S.hp=Math.max(0,S.hp-1);hitWait=80;say(S.hp?"The guard hit you. Break line of sight or hide.":"You were caught. Restart the shift.");if(!S.hp)paused=true;}
   }else{
    g.patrol+=.015*dt;const tx=1510+Math.cos(g.patrol)*85,ty=600+Math.sin(g.patrol)*55,q=Math.hypot(tx-g.x,ty-g.y)||1;
    move(g,(tx-g.x)/q*.75*dt,(ty-g.y)/q*.75*dt);
   }
  }
 }
 if(hitWait>0)hitWait-=dt;if(attackWait>0)attackWait-=dt;
 S.seconds+=dt/60;
 if(++frame>45){frame=0;save();}
 hud();
}
function draw(){
x.fillStyle="#0b1421";x.fillRect(0,0,W,H);const ambient=x.createLinearGradient(0,0,W,H);ambient.addColorStop(0,"#14283a");ambient.addColorStop(.55,"#1b1d2c");ambient.addColorStop(1,"#202e3c");x.fillStyle=ambient;x.fillRect(0,0,W,H);
// Deep, unlit tunnel mouths frame the abandoned platform.
x.fillStyle="#080b12";x.fillRect(28,55,178,490);x.fillRect(754,55,178,390);
for(let lane=0;lane<3;lane++){const y=105+lane*155;x.fillStyle="#171c25";x.fillRect(35,y,165,7);x.fillRect(35,y+18,165,4);x.fillStyle="#292e38";for(let sleeper=0;sleeper<9;sleeper++)x.fillRect(42+sleeper*18,y-8,5,42);x.strokeStyle="#4a515d";x.lineWidth=3;x.beginPath();x.moveTo(38,y-12);x.lineTo(198,y-12);x.moveTo(38,y+31);x.lineTo(198,y+31);x.stroke();}
x.fillStyle="#263547";x.fillRect(205,35,550,530);x.fillStyle="#263345";x.fillRect(225,55,510,490);
for(let xx=235;xx<735;xx+=42){for(let yy=62;yy<540;yy+=38){x.strokeStyle=((xx+yy)%3)?"#3c5362":"#465563";x.lineWidth=1;x.strokeRect(xx,yy,42,38);}}
x.fillStyle="#63576a";x.fillRect(220,284,520,7);x.fillStyle="#303a43";x.fillRect(220,291,520,24);x.fillStyle="#e2a95c";x.fillRect(220,282,520,3);
x.fillStyle="#d4a75b";for(let i=0;i<22;i++)x.fillRect(225+i*23,315,12,4);
x.fillStyle="#c4b99e";x.font="bold 17px system-ui";x.fillText("PLATFORM 1 · NIGHT SERVICE",250,48);x.fillStyle="#8f969f";x.font="12px system-ui";x.fillText("ABANDONED STATION · STAFF ACCESS ONLY",340,552);
walls.forEach(w=>{x.fillStyle="#484e58";x.fillRect(w.x,w.y,w.w,w.h);x.fillStyle="#77736d";x.fillRect(w.x,w.y,w.w,4);});
// Broken fluorescent fixtures flicker and briefly reveal the tunnel edges.
const flicker=Math.sin(Date.now()/83)>.82?.20:(.72+Math.sin(Date.now()/210)*.16);
for(const light of [{x:130,y:80,r:82},{x:430,y:85,r:76},{x:720,y:95,r:72},{x:450,y:500,r:68}]){
x.save();x.globalAlpha=flicker;const glow=x.createRadialGradient(light.x,light.y,3,light.x,light.y,light.r);glow.addColorStop(0,"rgba(110,218,231,.32)");glow.addColorStop(.55,"rgba(88,155,191,.13)");glow.addColorStop(1,"rgba(230,218,173,0)");x.fillStyle=glow;x.fillRect(light.x-light.r,light.y-light.r,light.r*2,light.r*2);x.restore();x.fillStyle="#718b9c";x.fillRect(light.x-17,light.y-3,34,6);x.fillStyle="#9be6ed";x.fillRect(light.x-11,light.y-2,22,3);
}
x.fillStyle="#263e50";x.fillRect(760,455,160,110);x.fillStyle=S.open?"#39b879":"#d44758";x.fillRect(875,480,38,85);x.fillStyle="#eee";x.fillText("EMERGENCY EXIT",770,445);
if(!S.hasKey){x.fillStyle="#e6b54a";x.font="bold 12px system-ui";x.fillText("LOCKED · KEY REQUIRED",772,466);x.strokeStyle="#e6b54a";x.lineWidth=3;x.strokeRect(886,510,15,19);x.beginPath();x.arc(893,508,6,Math.PI,0);x.stroke();}
if(!S.baton.taken){x.save();x.translate(S.baton.x,S.baton.y);x.rotate(-.5);x.fillStyle="#bd914f";x.fillRect(-20,-4,40,8);x.restore();x.fillStyle="#e8d4a4";x.fillText("SERVICE BATON",85,420)}
if(!S.key.taken){x.fillStyle="#d9aa35";x.beginPath();x.arc(S.key.x,S.key.y,8,0,7);x.fill();x.fillRect(S.key.x+4,S.key.y-2,25,4);x.fillRect(S.key.x+22,S.key.y-2,4,9);x.fillStyle="#e8d4a4";x.fillText("BRASS KEY",335,235)}
x.fillStyle="#68e0d2";x.beginPath();x.arc(S.p.x,S.p.y,S.p.r,0,7);x.fill();
if(S.g.hp>0){x.fillStyle=S.g.stun>0?"#f2c46d":"#c43e61";x.beginPath();x.arc(S.g.x,S.g.y,S.g.r,0,7);x.fill();x.fillStyle="#f0a0a0";x.fillRect(S.g.x-18,S.g.y-28,36,4);x.fillStyle="#db5050";x.fillRect(S.g.x-18,S.g.y-28,36*S.g.hp/4,4);x.fillStyle="#eee";x.fillText(S.g.alert?"GUARD · HUNTING":"GUARD · PATROL",S.g.x-45,S.g.y-35)}
if(paused&&!won){x.fillStyle="#000a";x.fillRect(0,0,W,H);x.fillStyle="#fff";x.font="bold 34px system-ui";x.fillText(S.hp?"PAUSED":"CAUGHT",420,300)}if(won){x.fillStyle="#000b";x.fillRect(0,0,W,H);x.fillStyle="#f5dfa6";x.textAlign="center";x.font="bold 42px system-ui";x.fillText("YOU ESCAPED",480,290);x.font="18px system-ui";x.fillText("Subway Escape · Level 1 complete",480,330);x.textAlign="left"}
}function loop(t){let dt=Math.min(2,(t-last)/16.67||1);last=t;tick(dt);draw();if(toastWait>0&&!--toastWait)$("toast").hidden=true;requestAnimationFrame(loop)}
addEventListener("keydown",e=>{if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"," "].includes(e.key))e.preventDefault();keys.add(e.key);if(e.key===" ")attack();if(e.key.toLowerCase()==="e")interact();if(e.key.toLowerCase()==="p")paused=!paused});addEventListener("keyup",e=>keys.delete(e.key));
document.querySelectorAll("[data-move]").forEach(b=>{let k=b.dataset.move;b.addEventListener("pointerdown",e=>{e.preventDefault();touch.add(k);b.setPointerCapture?.(e.pointerId)});["pointerup","pointercancel","lostpointercapture"].forEach(n=>b.addEventListener(n,()=>touch.delete(k)))});
$("attack").onclick=attack;$("interact").onclick=interact;$("pause").onclick=()=>{paused=!paused;say(paused?"Paused":"Back in the station")};$("restart").onclick=()=>{if(confirm("Restart Level 1 and replace this save?"))reset()};addEventListener("message",e=>{if(e.source!==parent||!e.data||e.data.key!==K)return;if(e.data.type==="NYX_GAME_STORAGE_LOADED"){try{const s=JSON.parse(e.data.value||"null");if(s&&s.p&&s.g){S={...fresh(),...s};say("Saved game restored. Continue your night shift.")}else say("Find the service baton, brass key and emergency exit.");storageLoaded=true;hud()}catch{storageLoaded=true;}}if(e.data.type==="NYX_GAME_STORAGE_SAVED")$("save").textContent="Progress saved";if(e.data.type==="NYX_GAME_STORAGE_ERROR")$("save").textContent="Save unavailable"});addEventListener("beforeunload",save);
if(load())say("Saved game restored. Continue your night shift.");else say("Find the service baton, brass key and emergency exit.");hud();requestAnimationFrame(loop)
})();</script></body></html>`;
}