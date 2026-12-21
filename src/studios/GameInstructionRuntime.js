const safe=(value,max=180)=>String(value??"").replace(/[\u0000-\u001f<>]/g," ").trim().slice(0,max);
const list=(value)=>Array.isArray(value)?value:[];
const clamp=(n,min,max)=>Math.max(min,Math.min(max,Number.isFinite(Number(n))?Number(n):min));
const color=(value,fallback)=>/^#[0-9a-f]{6}$/i.test(String(value||""))?value:fallback;
function inferBriefEntities(brief=""){
 const rules=[
  ["enemy",/\b(guard|monster|zombie|alien|creature|killer|bandit|soldier|robot|wolf|shark|dinosaur|predator)s?\b/gi],
  ["item",/\b(key|keys|file|files|clue|clues|weapon|weapons|ammo|medicine|fuel|artifact|treasure|flare|evidence|coin|coins|map|tool)s?\b/gi],
  ["goal",/\b(exit|gate|portal|rescue boat|safe house|base|checkpoint|finish line|escape pod)s?\b/gi],
  ["npc",/\b(survivor|witness|villager|civilian|doctor|prisoner|captain|child|person)s?\b/gi],
  ["hazard",/\b(trap|fire|lava|mine|laser|spikes|storm|toxic gas|waterfall)s?\b/gi]
 ];
 const entities=[],seen=new Set();
 for(const [kind,re] of rules)for(const match of String(brief).matchAll(re)){
  const name=match[0].replace(/s$/i,""),key=kind+":"+name.toLowerCase();if(seen.has(key))continue;seen.add(key);
  const i=entities.length;entities.push({id:"brief-"+i,name:name[0].toUpperCase()+name.slice(1),kind,x:110+(i%6)*145,y:100+Math.floor(i/6)*170});
 }
 return entities;
}
function inferBriefObjectives(brief=""){
 const matches=[...String(brief).matchAll(/\b(collect|find|rescue|unlock|escape|investigate|defeat|protect|deliver|reach|repair|recover|survive|discover|activate|disable|destroy|build|explore|question|inspect)\b[^.!?;]{0,90}/gi)];
 return matches.map(match=>match[0].trim()).slice(0,12);
}
export function normalizeInstructionGameDesign(input={},brief=""){
 const raw=input.gameDesign||input.design||input.worldDesign||input;
 const sourceEntities=list(raw.entities||raw.objects||raw.props);
 const entities=(sourceEntities.length?sourceEntities:inferBriefEntities(brief)).slice(0,160).map((item,i)=>({
  id:safe(item.id||"entity-"+i,64)||"entity-"+i,name:safe(item.name||item.label||item.type||"Object",64),
  kind:["enemy","item","goal","hazard","npc","door","switch","cover","decoration"].includes(item.kind||item.type)?(item.kind||item.type):"decoration",
  x:clamp(item.x??(100+(i%8)*100),20,940),y:clamp(item.y??(110+Math.floor(i/8)*75),60,500),
  w:clamp(item.width??item.w??(item.kind==="enemy"?34:42),12,180),h:clamp(item.height??item.h??(item.kind==="enemy"?34:42),12,180),
  color:color(item.color,item.kind==="enemy"?"#e45b73":item.kind==="item"?"#f2c14e":item.kind==="goal"?"#55d6a5":"#8a769f"),
  interaction:safe(item.interaction||item.action||"",120),solid:item.solid===true
 }));
 const suppliedObjectives=list(raw.objectives||raw.missions);
 const objectives=(suppliedObjectives.length?suppliedObjectives.map((v,i)=>safe(typeof v==="string"?v:v?.description||v?.title||"Objective "+(i+1),180)).filter(Boolean):inferBriefObjectives(brief)).slice(0,12);
 const mechanics=list(raw.mechanics||raw.coreMechanics).map(v=>safe(v,100)).filter(Boolean).slice(0,20);
 return {world:safe(raw.world||raw.environment||raw.setting||brief.slice(0,140)||"Creator-designed world",180),
  player:safe(raw.player?.name||raw.playerName||"Player",64),playerColor:color(raw.player?.color||raw.playerColor,"#a78bfa"),
  entities,objectives:objectives.length?objectives:["Explore the world and complete its objective."],
  mechanics,description:safe(raw.description||brief,1200),camera:["top-down","side","arena"].includes(raw.camera)?raw.camera:"top-down",
  lives:clamp(raw.lives??3,1,20),timeLimit:clamp(raw.timeLimit??0,0,3600)};
}
export function createInstructionDrivenGameHtml({title="NYX Original Game",instructions="",brief="",gameDesign={},levelCampaign=null}={}){
 const design=normalizeInstructionGameDesign(gameDesign,brief||instructions);
 const config=JSON.stringify({title:safe(title,140),instructions:safe(instructions||design.description||"Explore, interact and complete the objectives.",260),design,levelCampaign}).replace(/</g,"\\u003c");
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safe(title,140)}</title><style>*{box-sizing:border-box}body{margin:0;background:#0b0712;color:#f5eafa;font:15px system-ui;display:grid;place-items:center;min-height:100vh;padding:12px}main{width:min(100%,960px)}h1{font-size:clamp(20px,4vw,32px);margin:4px 0}p{color:#c2b2d0;margin:4px 0 12px}canvas{width:100%;aspect-ratio:16/9;background:#171021;border:1px solid #63477a;border-radius:12px;display:block;touch-action:none}#status,#objective{padding:8px;margin:6px 0;background:#1b1425;border-radius:8px}.controls{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin:10px}button{background:#342344;color:white;border:1px solid #795c91;border-radius:9px;padding:12px;min-width:48px;min-height:44px}button:active{background:#68438a}</style></head><body><main><h1>${safe(title,140)}</h1><p id="world"></p><p>${safe(instructions||design.description||"Explore, interact and complete the objectives.",260)}</p><canvas id="game" width="960" height="540" aria-label="Instruction-driven 2D game"></canvas><div id="objective" role="status"></div><div id="status" role="status"></div><div class="controls"><button data-key="up">↑</button><button data-key="left">←</button><button data-key="down">↓</button><button data-key="right">→</button><button id="action">Interact / Action</button><button id="restart">Restart</button></div></main><script>(()=>{const C=${config},D=C.design,clamp=(n,min,max)=>Math.max(min,Math.min(max,Number.isFinite(Number(n))?Number(n):min)),canvas=document.getElementById("game"),ctx=canvas.getContext("2d"),status=document.getElementById("status"),objective=document.getElementById("objective"),keys=new Set(),campaign=(C.levelCampaign&&Array.isArray(C.levelCampaign.levels)&&C.levelCampaign.levels.length?C.levelCampaign:{levels:[{id:"level-001",title:"Level 1",objective:D.objectives[0],environment:D.world,enemies:[],mechanics:[],rewards:[]}],activeLevelId:"level-001"});let player,entities,completed,health,ended,frame=0,action=false,levelIndex=Math.max(0,campaign.levels.findIndex(level=>level.id===campaign.activeLevelId)),objectives=[...D.objectives],campaignCompleted=[];const STORAGE_KEY="nyx-game-progress:"+C.title;
document.getElementById("world").textContent="World: "+D.world+" · "+D.camera+" view";
function saveProgress(){const data={player:{x:player.x,y:player.y},entities:entities.map(e=>({id:e.id,x:e.x,y:e.y,active:e.active})),completed:[...completed],health,ended,frame,levelIndex,campaignCompleted:[...campaignCompleted]};try{localStorage.setItem(STORAGE_KEY,JSON.stringify(data));}catch{}window.dispatchEvent(new CustomEvent("NYX_GAME_PROGRESS",{detail:data}));}
function restoreProgress(data){try{data=data||JSON.parse(localStorage.getItem(STORAGE_KEY)||"null");if(!data)return false;if(data.player){player.x=clamp(data.player.x,16,944);player.y=clamp(data.player.y,16,524);}if(Number.isInteger(data.levelIndex)&&data.levelIndex>=0&&data.levelIndex<campaign.levels.length){levelIndex=data.levelIndex;applyCampaignLevel();}if(Array.isArray(data.campaignCompleted))campaignCompleted=[...data.campaignCompleted];if(Array.isArray(data.completed))completed=new Set(data.completed);if(Array.isArray(data.entities))for(const saved of data.entities){const entity=entities.find(e=>e.id===saved.id);if(entity){entity.x=clamp(saved.x,20,940);entity.y=clamp(saved.y,60,500);entity.active=saved.active!==false;}}health=clamp(data.health,0,D.lives);ended=data.ended===true;frame=clamp(data.frame,0,1e9);updateHud();window.dispatchEvent(new CustomEvent("NYX_GAME_PROGRESS_RESTORED",{detail:data}));return true;}catch{return false;}}
function applyCampaignLevel(){const level=campaign.levels[levelIndex]||campaign.levels[0];objectives=[String(level.objective||D.objectives[0]||"Complete the level objective.")];document.getElementById("world").textContent="World: "+String(level.environment||D.world)+" · "+String(level.title||("Level "+(levelIndex+1)))+" ("+(levelIndex+1)+"/"+campaign.levels.length+")";entities=D.entities.map(e=>({...e,active:true}));for(const [i,name] of (Array.isArray(level.enemies)?level.enemies:[]).entries())entities.push({id:"campaign-enemy-"+level.id+"-"+i,name:String(name),kind:"enemy",x:600+(i%3)*85,y:130+Math.floor(i/3)*90,w:34,h:34,color:"#e45b73",active:true});completed=new Set();}function finishCampaignLevel(){const level=campaign.levels[levelIndex];if(level&&!campaignCompleted.includes(level.id))campaignCompleted.push(level.id);if(levelIndex+1<campaign.levels.length){levelIndex++;applyCampaignLevel();player.x=70;player.y=270;health=D.lives;updateHud();saveProgress();return;}ended=true;updateHud();saveProgress();}function reset(restore=true){player={x:70,y:270,r:15,speed:3.5,color:D.playerColor};health=D.lives;ended=false;frame=0;campaignCompleted=[];applyCampaignLevel();if(restore)restoreProgress();updateHud();}
function updateHud(){const done=completed.size;objective.textContent="Level "+(levelIndex+1)+"/"+campaign.levels.length+" · "+done+"/"+objectives.length+" · "+(objectives[Math.min(done,objectives.length-1)]||"Level complete");status.textContent="Health: "+health+" · Campaign levels completed: "+campaignCompleted.length+" · "+(ended?"Campaign finished":"Explore and interact");}
function near(a,b){return Math.hypot(a.x-(b.x+b.w/2),a.y-(b.y+b.h/2))<a.r+Math.max(b.w,b.h)/2+22;}
function interact(){let target=entities.filter(e=>e.active&&["item","goal","npc","door","switch"].includes(e.kind)).find(e=>near(player,e));if(target){target.active=false;completed.add(target.id);updateHud();if(completed.size>=objectives.length)finishCampaignLevel();else saveProgress();}}
function tick(){if(ended)return;frame++;let dx=(keys.has("ArrowRight")||keys.has("d")||keys.has("right")?1:0)-(keys.has("ArrowLeft")||keys.has("a")||keys.has("left")?1:0),dy=(keys.has("ArrowDown")||keys.has("s")||keys.has("down")?1:0)-(keys.has("ArrowUp")||keys.has("w")||keys.has("up")?1:0);let len=Math.hypot(dx,dy)||1;player.x=Math.max(16,Math.min(944,player.x+dx/len*player.speed));player.y=Math.max(16,Math.min(524,player.y+dy/len*player.speed));
for(const e of entities){if(!e.active||e.kind!=="enemy")continue;let vx=player.x-(e.x+e.w/2),vy=player.y-(e.y+e.h/2),d=Math.hypot(vx,vy)||1;if(d<220){e.x+=vx/d*.65;e.y+=vy/d*.65;}if(d<player.r+e.w/2&&frame%45===0){health--;if(health<=0)ended=true;updateHud();}}
if(action){interact();action=false;}if(frame%20===0)saveProgress();draw();requestAnimationFrame(tick);}
function draw(){ctx.clearRect(0,0,960,540);ctx.fillStyle="#21182c";ctx.fillRect(0,0,960,540);ctx.strokeStyle="#342943";for(let x=0;x<960;x+=48){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,540);ctx.stroke();}for(let y=0;y<540;y+=48){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(960,y);ctx.stroke();}
for(const e of entities){if(!e.active)continue;ctx.fillStyle=e.color;ctx.fillRect(e.x,e.y,e.w,e.h);ctx.fillStyle="#fff";ctx.font="12px system-ui";ctx.fillText(e.name,e.x,e.y-5);}
ctx.fillStyle=player.color;ctx.beginPath();ctx.arc(player.x,player.y,player.r,0,Math.PI*2);ctx.fill();if(ended){ctx.fillStyle="#000a";ctx.fillRect(0,0,960,540);ctx.fillStyle="#fff";ctx.font="bold 34px system-ui";ctx.textAlign="center";ctx.fillText(health>0?"Campaign complete":"Game over",480,270);ctx.textAlign="left";}}
window.addEventListener("keydown",e=>{keys.add(e.key);if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"," "].includes(e.key))e.preventDefault();if(e.key===" "||e.key==="Enter")action=true;});window.addEventListener("keyup",e=>keys.delete(e.key));document.querySelectorAll("[data-key]").forEach(b=>{const k=b.dataset.key;b.addEventListener("pointerdown",e=>{e.preventDefault();keys.add(k)});["pointerup","pointercancel","pointerleave"].forEach(t=>b.addEventListener(t,()=>keys.delete(k)));});document.getElementById("action").onclick=()=>{action=true};window.addEventListener("NYX_GAME_RESTORE_PROGRESS",event=>restoreProgress(event.detail));document.getElementById("restart").onclick=()=>{try{localStorage.removeItem(STORAGE_KEY);}catch{}reset(false);saveProgress();};reset(true);draw();requestAnimationFrame(tick);})();</script></body></html>`;
}
