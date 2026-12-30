/**
 * NYX Rescue gameplay engine — a playable 2D rescue-and-extraction vertical slice.
 * This is a real starter implementation, not a claim of a full disaster simulation.
 */
const clean = (value, max = 180) => String(value ?? "").replace(/[<>\u0000-\u001f]/g, " ").trim().slice(0, max);
const escapeHtml = value => clean(value, 240).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function createRescueGameHtml({ title = "Rescue: Stormfront", instructions = "" } = {}) {
  const safeTitle = escapeHtml(title) || "Rescue: Stormfront";
  const safeInstructions = escapeHtml(instructions) || "Locate the stranded survivors, escort each one to the evacuation zone, and avoid the flood and fire hazards.";
  const config = JSON.stringify({ title: safeTitle, instructions: safeInstructions }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#17242a;color:#edf4ed;font:15px system-ui;padding:12px}main{max-width:960px;margin:auto}h1{margin:0;font-size:clamp(22px,5vw,36px)}p{color:#c7d5cf;line-height:1.45}canvas{display:block;width:100%;aspect-ratio:16/9;background:#243c3d;border:1px solid #78928a;border-radius:12px;touch-action:none}#objective,#status{padding:9px;margin:8px 0;background:#203238;border:1px solid #58746f;border-radius:9px}.controls{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin:12px 0}button{background:#345b57;color:#f4f6ec;border:1px solid #8da89b;border-radius:14px;padding:12px 17px;min-width:58px;min-height:48px;font-weight:750;touch-action:none}.controls .action{background:#9b5b36;border-color:#e5b17b;min-width:130px}.controls .restart{background:#34434a}
</style></head><body><main><h1>${safeTitle}</h1><p>${safeInstructions}</p><canvas id="rescue" width="960" height="540" tabindex="0" aria-label="Playable rescue mission"></canvas><div id="objective" role="status"></div><div id="status" role="status" aria-live="polite"></div><div class="controls"><button data-move="up" aria-label="Move up">UP</button><button data-move="left" aria-label="Move left">LEFT</button><button data-move="down" aria-label="Move down">DOWN</button><button data-move="right" aria-label="Move right">RIGHT</button><button class="action" id="interact">RESCUE / EVACUATE</button><button class="restart" id="restart">RESTART</button></div><p>Keyboard: WASD or arrow keys to move; E or Space to rescue / evacuate. On touch screens, hold the movement buttons.</p></main>
<script>
(()=> {
const C=${config},canvas=document.getElementById("rescue"),ctx=canvas.getContext("2d"),status=document.getElementById("status"),objective=document.getElementById("objective");
const W=canvas.width,H=canvas.height,keys=new Set(),moveKeys={up:["ArrowUp","w"],down:["ArrowDown","s"],left:["ArrowLeft","a"],right:["ArrowRight","d"]};
let player,survivors,hazards,following,frame,timeLeft,ended,won,score,lastSavedFrame=0;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function reset(){
 player={x:85,y:270,r:15,speed:3.1,health:100};survivors=[
 {id:"survivor-1",name:"Maya",x:320,y:135,r:13,rescued:false,evacuated:false,health:100},
 {id:"survivor-2",name:"Jonah",x:540,y:405,r:13,rescued:false,evacuated:false,health:100},
 {id:"survivor-3",name:"Amina",x:735,y:145,r:13,rescued:false,evacuated:false,health:100}
 ];hazards=[{x:410,y:265,r:66,phase:0,label:"FLOOD SURGE"},{x:655,y:330,r:54,phase:1,label:"FIRE"}];following=null;frame=0;timeLeft=2400;ended=false;won=false;score=0;lastSavedFrame=0;updateHud();draw();emit(true);
}
function updateHud(){
 const evacuated=survivors.filter(s=>s.evacuated).length,rescued=survivors.filter(s=>s.rescued).length;
 objective.textContent="Mission: evacuate all 3 survivors · Evacuated "+evacuated+"/3 · Rescued "+rescued+"/3";
 status.textContent=(ended?(won?"MISSION COMPLETE":"MISSION FAILED"):"Health "+Math.ceil(player.health)+"% · Time "+Math.ceil(timeLeft/60)+"s · "+(following?"Escorting "+survivors.find(s=>s.id===following)?.name:"No survivor with you"));
}
function emit(force=false){
 if(!force&&frame-lastSavedFrame<60)return;lastSavedFrame=frame;
 window.parent.postMessage({type:"NYX_GAME_PROGRESS",payload:{version:1,dimension:"2d",score,health:Math.max(0,Math.round(player.health)),ended,won,frame,specialistState:{mode:"rescue",player,survivors,hazards,following,timeLeft,score}}}, "*");
}
function finish(success,message){
 if(ended)return;ended=true;won=success;status.textContent=message;updateHud();emit(true);
}
function interact(){
 if(ended)return;
 if(following){
  if(player.x>820&&player.y>170&&player.y<375){
   const person=survivors.find(s=>s.id===following);if(person){person.evacuated=true;person.rescued=true;score+=100;following=null;}
   if(survivors.every(s=>s.evacuated))finish(true,"All survivors evacuated. The rescue mission is complete.");
   else {status.textContent="Survivor evacuated. Find the next person.";updateHud();emit(true);}
  }else{status.textContent="Escort the survivor to the marked evacuation zone on the east side.";emit(true);}
  return;
 }
 const target=survivors.filter(s=>!s.rescued&&!s.evacuated).sort((a,b)=>distance(player,a)-distance(player,b))[0];
 if(target&&distance(player,target)<62){target.rescued=true;following=target.id;status.textContent=target.name+" rescued. Escort them to the evacuation zone.";updateHud();emit(true);}
 else{status.textContent="Move close to a stranded survivor, then press RESCUE / EVACUATE.";emit(true);}
}
function draw(){
 ctx.clearRect(0,0,W,H);ctx.fillStyle="#29453f";ctx.fillRect(0,0,W,H);
 // damaged roads and water channels
 ctx.fillStyle="#4a5651";ctx.fillRect(0,245,W,54);ctx.fillRect(180,0,46,H);ctx.fillRect(770,0,40,H);
 ctx.strokeStyle="#c4c7a0";ctx.setLineDash([18,18]);ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(0,272);ctx.lineTo(W,272);ctx.stroke();ctx.setLineDash([]);
 ctx.fillStyle="#183b48";ctx.fillRect(0,0,145,H);ctx.fillRect(820,0,140,H);
 ctx.fillStyle="#e7d6a0";ctx.fillRect(835,180,92,195);ctx.strokeStyle="#f8e6ad";ctx.lineWidth=4;ctx.strokeRect(835,180,92,195);
 ctx.fillStyle="#1b2f35";ctx.font="bold 17px system-ui";ctx.fillText("EVACUATION",842,165);ctx.fillText("ZONE",862,397);
 hazards.forEach((h,i)=>{const pulse=1+Math.sin(frame/26+h.phase)*.08;ctx.fillStyle=i===0?"rgba(40,150,190,.32)":"rgba(231,91,47,.26)";ctx.beginPath();ctx.arc(h.x,h.y,h.r*pulse,0,Math.PI*2);ctx.fill();ctx.strokeStyle=i===0?"#69c7dc":"#f3a06c";ctx.lineWidth=3;ctx.stroke();ctx.fillStyle="#f5e9d2";ctx.font="bold 12px system-ui";ctx.fillText(h.label,h.x-h.r*.7,h.y-h.r-10);});
 survivors.forEach(s=>{if(s.evacuated)return;ctx.fillStyle=s.rescued?"#f0d58a":"#f2f0e4";ctx.beginPath();ctx.arc(s.x,s.y,s.r,0,Math.PI*2);ctx.fill();ctx.fillStyle="#243c3d";ctx.font="bold 11px system-ui";ctx.textAlign="center";ctx.fillText(s.name,s.x,s.y-20);if(s.rescued){ctx.strokeStyle="#f3d47b";ctx.lineWidth=3;ctx.beginPath();ctx.arc(s.x,s.y,22,0,Math.PI*2);ctx.stroke();}});
 ctx.textAlign="left";ctx.fillStyle="#e7c47a";ctx.beginPath();ctx.arc(player.x,player.y,player.r+4,0,Math.PI*2);ctx.fill();ctx.fillStyle="#243c3d";ctx.beginPath();ctx.arc(player.x,player.y,player.r,0,Math.PI*2);ctx.fill();ctx.fillStyle="#fff";ctx.fillRect(player.x-5,player.y-9,10,5);
 ctx.fillStyle="#13292c";ctx.fillRect(18,18,175,12);ctx.fillStyle="#df715e";ctx.fillRect(18,18,175*clamp(player.health/100,0,1),12);ctx.strokeStyle="#d7e1d7";ctx.strokeRect(18,18,175,12);
}
function tick(){
 if(!ended){frame++;timeLeft=Math.max(0,timeLeft-1);
  let dx=(keys.has("ArrowRight")||keys.has("d")?1:0)-(keys.has("ArrowLeft")||keys.has("a")?1:0),dy=(keys.has("ArrowDown")||keys.has("s")?1:0)-(keys.has("ArrowUp")||keys.has("w")?1:0);
  const mag=Math.hypot(dx,dy)||1;player.x=clamp(player.x+dx/mag*player.speed,22,938);player.y=clamp(player.y+dy/mag*player.speed,22,518);
  const hazard=hazards.find(h=>distance(player,h)<h.r+player.r);
  if(hazard)player.health=Math.max(0,player.health-.12);
  if(following){const person=survivors.find(s=>s.id===following);if(person){person.x+=(player.x-30-person.x)*.09;person.y+=(player.y+22-person.y)*.09;const danger=hazards.find(h=>distance(person,h)<h.r+person.r);if(danger)person.health=Math.max(0,person.health-.08);if(person.health<=0){person.rescued=false;following=null;status.textContent=person.name+" was lost in the hazard. Continue the rescue.";}}}
  if(player.health<=0)finish(false,"Rescue failed: your health was depleted.");
  else if(timeLeft<=0)finish(false,"Rescue failed: the evacuation window closed.");
  if(!ended){if(frame%30===0)updateHud();emit();}
 }
 draw();requestAnimationFrame(tick);
}
function restore(payload){
 const s=payload?.specialistState;if(payload?.version!==1||payload.dimension!=="2d"||s?.mode!=="rescue")return;
 if(s.player&&Number.isFinite(s.player.x)&&Number.isFinite(s.player.y))player={...player,...s.player,health:clamp(s.player.health,0,100)};
 if(Array.isArray(s.survivors)){const valid=new Set(survivors.map(x=>x.id));survivors=survivors.map(base=>{const saved=s.survivors.find(x=>x?.id===base.id&&valid.has(x.id));return saved?{...base,rescued:saved.rescued===true,evacuated:saved.evacuated===true,health:clamp(saved.health,0,100),x:clamp(saved.x,20,940),y:clamp(saved.y,20,520)}:base;});}
 following=survivors.some(x=>x.id===s.following&&x.rescued&&!x.evacuated)?s.following:null;
 timeLeft=clamp(s.timeLeft,0,2400);score=clamp(s.score,0,100000);frame=clamp(payload.frame,0,10000000);ended=payload.ended===true;won=payload.won===true;lastSavedFrame=frame;updateHud();emit(true);
}
document.addEventListener("keydown",e=>{if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"," "].includes(e.key))e.preventDefault();keys.add(e.key);if(e.key===" "||e.key.toLowerCase()==="e")interact();});
document.addEventListener("keyup",e=>keys.delete(e.key));
document.querySelectorAll("[data-move]").forEach(button=>{const direction=button.dataset.move;const key=moveKeys[direction][0];button.addEventListener("pointerdown",e=>{e.preventDefault();keys.add(key);button.setPointerCapture?.(e.pointerId)});const release=()=>keys.delete(key);button.addEventListener("pointerup",release);button.addEventListener("pointercancel",release);button.addEventListener("lostpointercapture",release);});
document.getElementById("interact").addEventListener("click",interact);
document.getElementById("restart").addEventListener("click",reset);
window.addEventListener("message",e=>{if(e.source!==window.parent||!e.data)return;if(e.data.type==="NYX_GAME_RESTORE_PROGRESS")restore(e.data.payload);if(e.data.type==="NYX_GAME_RESTART")reset();});
reset();requestAnimationFrame(tick);
})();
</script></body></html>`;
}
