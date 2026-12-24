/**
 * NYX genre-specific playable browser engines.
 * These are real small vertical slices, not claims of full commercial genre engines.
 */
export const SPECIALIZED_GAME_MODES = Object.freeze([
  { id: "racing", label: "Racing & driving", genreFamilies: ["racing", "kart-racing", "street-racing", "vehicle-simulation"] },
  { id: "puzzle", label: "Puzzle & logic", genreFamilies: ["puzzle", "logic-puzzle", "match-three", "tile-puzzle"] },
  { id: "tower-defense", label: "Tower defense", genreFamilies: ["tower-defense", "tower-offense", "strategy"] },
  { id: "stealth", label: "Stealth & infiltration", genreFamilies: ["stealth", "heist", "immersive-sim"] },
  { id: "tactical", label: "Turn-based tactics", genreFamilies: ["tactical-strategy", "turn-based-strategy", "wargame"] },
  { id: "rhythm", label: "Rhythm & music", genreFamilies: ["rhythm", "rhythm-action", "dance", "karaoke"] },
  { id: "management", label: "Management & economy", genreFamilies: ["management", "tycoon", "city-builder", "business-simulation", "farming"] },
  { id: "board", label: "Board & turn-based games", genreFamilies: ["board-game", "tabletop", "dice-game", "turn-based"] },
  { id: "fighting", label: "Fighting & duels", genreFamilies: ["fighting", "beat-em-up", "arena-combat"] },
  { id: "horror", label: "Horror survival", genreFamilies: ["horror", "survival-horror", "psychological-horror", "slasher-horror", "paranormal-horror", "cosmic-horror", "found-footage-horror", "analog-horror", "asymmetric-horror"] },
  { id: "adventure", label: "Adventure exploration", genreFamilies: ["adventure", "exploration", "adventure-puzzle"] },
  { id: "survival", label: "Wilderness survival", genreFamilies: ["survival", "wilderness-survival", "survival-adventure"] },
  { id: "investigation", label: "Detective & case investigation", genreFamilies: ["mystery", "detective", "thriller-mystery", "mystery-thriller", "detective-thriller", "investigation", "crime-thriller"] },
  { id: "thriller", label: "Thriller & pursuit", genreFamilies: ["thriller", "serial-killer-thriller"] },
  { id: "role-playing", label: "Role-playing & quests", genreFamilies: ["role-playing", "rpg", "jrpg", "action-rpg"] },
  { id: "rescue", label: "Disaster rescue", genreFamilies: ["rescue-adventure", "disaster-rescue", "rescue"] },
  { id: "city-builder", label: "City-building simulation", genreFamilies: ["city-builder", "city-building", "city-building-simulation"] },
  { id: "escape-room", label: "Escape room & environmental puzzles", genreFamilies: ["escape-room", "point-and-click", "environmental-puzzle"] }
]);

export const SPECIALIZED_GAME_MODE_IDS = Object.freeze(SPECIALIZED_GAME_MODES.map(mode => mode.id));

export function createSolvablePuzzleTiles(random = Math.random, shuffleMoves = 120) {
  const tiles = Array.from({ length: 16 }, (_, index) => ({ v: index === 15 ? 0 : index + 1 }));
  let empty = 15;
  let previous = -1;
  const moves = Math.max(0, Math.min(1000, Math.floor(Number(shuffleMoves) || 0)));
  for (let step = 0; step < moves; step += 1) {
    const candidates = [
      empty % 4 > 0 ? empty - 1 : -1,
      empty % 4 < 3 ? empty + 1 : -1,
      empty >= 4 ? empty - 4 : -1,
      empty < 12 ? empty + 4 : -1
    ].filter(index => index >= 0 && index !== previous);
    const sample = Number(random());
    const choice = Math.max(0, Math.min(candidates.length - 1, Math.floor((Number.isFinite(sample) ? sample : 0) * candidates.length)));
    const next = candidates[choice];
    [tiles[empty], tiles[next]] = [tiles[next], tiles[empty]];
    previous = empty;
    empty = next;
  }
  return tiles;
}

const clean = (value, max = 100) => String(value ?? "").replace(/[<>\u0000-\u001f]/g, "").trim().slice(0, max);
const escapeHtml = value => clean(value, 300).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

import { normalizeGameLocalPlayerCount } from "./GameLocalMultiplayer.js";


function createInvestigationGameHtml({ title = "The Last Alibi", instructions = "" } = {}) {
  const safeTitle = escapeHtml(title) || "The Last Alibi";
  const safeInstructions = escapeHtml(instructions) || "Explore the case, collect evidence, question suspects and make your final deduction.";
  const data = {
    locations: [
      { id:"crime", name:"The Crime Scene", intro:"A storm traps everyone inside Blackthorn Manor. The victim, Elias Vale, was found in his locked study.", clues:[
        ["broken-watch","A stopped watch","The watch stopped at 9:20, but rainwater inside it suggests it was damaged earlier."],
        ["muddy-print","A muddy footprint","The print is narrow and has a small crescent cut in the heel."],
        ["torn-note","A torn note","Only the words 'north stair' and 'before the bell' remain."]
      ]},
      { id:"lab", name:"The Forensics Room", intro:"The first tests are ready. Small details are beginning to contradict the witnesses.", clues:[
        ["ink","Blue-black ink","The note was written with archival ink used in the manor's private office."],
        ["fiber","Silver thread","A silver thread caught on the study latch matches the lining of a formal coat."]
      ]},
      { id:"library", name:"The Old Library", intro:"A hidden panel behind the atlas reveals a route between the library and the study.", clues:[
        ["hidden-key","A duplicate key","The key has fresh wax in its teeth and fits the study's old lock."],
        ["ledger","A missing ledger page","A payment was made to erase a debt the night before the murder."]
      ]}
    ],
    suspects: [
      {id:"mara",name:"Mara Vale — the sister",statement:"I was in the conservatory from nine until the bell. I never entered the study.",detail:"She says she never entered the study, but her silver-threaded coat was repaired this morning."},
      {id:"owen",name:"Owen Price — the solicitor",statement:"I was in the library reviewing the estate papers. Elias was alive when I left.",detail:"The ledger shows Owen had a financial reason to silence Elias. His shoes do not match the footprint."},
      {id:"celia",name:"Celia Hart — the housekeeper",statement:"I locked the east corridor after serving tea. I heard the study clock chime.",detail:"Celia knows the old service passages, but the watch was already damaged before the chime."},
      {id:"drake",name:"Dr. Drake — the physician",statement:"I was in the west wing. I examined the body only after it was discovered.",detail:"The medical notes establish the victim was unconscious before the final bell."},
      {id:"silas",name:"Silas Reed — the groundskeeper",statement:"I was outside securing the gates during the storm.",detail:"Silas's boots are broad. The narrow print with the crescent heel cut belongs to someone else."}
    ]
  };
  const payload = JSON.stringify({mode:"investigation",title:safeTitle,instructions:safeInstructions,...data}).replace(/</g,"\\u003c");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#172b2b;color:#f4edf8;font:15px system-ui;padding:16px}main{max-width:900px;margin:auto}h1{font-size:clamp(24px,5vw,38px);margin:0}p{color:#c4b5d0;line-height:1.5}.eyebrow{color:#77c7b0;text-transform:uppercase;letter-spacing:.14em;font-size:11px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px}.panel{background:#203a36;border:1px solid #63877a;border-radius:12px;padding:13px;margin:10px 0}.actions{display:flex;flex-wrap:wrap;gap:8px}button,select{background:#315b52;color:#fff;border:1px solid #83a58f;border-radius:9px;padding:11px 13px;min-height:44px;font:inherit}button:disabled{opacity:.45}.primary{background:#315b52}button:focus-visible,select:focus-visible{outline:3px solid #77c7b0;outline-offset:2px}.clue{border-left:3px solid #83cbb5;padding:8px 10px;margin:8px 0;background:#263e3a}.muted{color:#c2d4ce}.status{font-weight:700;color:#e4f2e8}.hidden{display:none}
</style></head><body><main><div class="eyebrow">NYX interactive case file</div><h1>${safeTitle}</h1><p id="instructions">${safeInstructions}</p><div class="panel"><div class="grid"><div><span class="muted">Case progress</span><div id="progress" class="status">0 / 7 clues</div></div><div><span class="muted">Investigation status</span><div id="status" class="status">Case open</div></div></div></div>
<section class="panel"><h2>1. Choose where to investigate</h2><canvas id="caseMap" width="800" height="180" aria-label="Case location map" style="width:100%;height:auto;background:#172b2b;border:1px solid #63877a;border-radius:10px"></canvas><p class="muted">Keyboard: press 1, 2 or 3 to visit a location.</p><div id="locations" class="actions"></div><p id="locationText"></p><div id="clues"></div></section>
<section class="panel"><h2>2. Examine the suspects</h2><div id="suspects" class="grid"></div></section>
<section class="panel"><h2>3. Build your deduction</h2><p>Use the evidence and witness statements. You need at least four clues before making an accusation.</p><label for="culprit">Who committed the murder?</label><br><select id="culprit"><option value="">Choose a suspect</option></select><br><label for="motive">What was the motive?</label><br><select id="motive"><option value="">Choose a motive</option><option value="inheritance">Inheritance and money</option><option value="blackmail">A secret being exposed</option><option value="revenge">Revenge</option></select><div class="actions"><button id="accuse" class="primary">Make final accusation</button><button id="restart">Restart case</button></div><p id="ending" class="status" aria-live="polite"></p></section>
</main><script>
(()=>{const D=${payload},found=new Set(),visited=new Set(),interviewed=new Set();const $=id=>document.getElementById(id);const locations=$("locations"),clues=$("clues"),suspects=$("suspects"),culprit=$("culprit"),map=$("caseMap"),ctx=map.getContext("2d");let ended=false,currentLocation="crime",solved=false,frame=0,lastSavedAt=0;\nfunction drawMap(){ctx.clearRect(0,0,800,180);ctx.strokeStyle="#668b78";ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(135,90);ctx.lineTo(400,90);ctx.lineTo(665,90);ctx.stroke();D.locations.forEach((loc,i)=>{const x=135+i*265;ctx.fillStyle=visited.has(loc.id)?"#9ac9b5":"#34554b";ctx.beginPath();ctx.arc(x,90,24,0,Math.PI*2);ctx.fill();ctx.fillStyle="#fff";ctx.font="bold 16px system-ui";ctx.textAlign="center";ctx.fillText(String(i+1),x,96);ctx.font="13px system-ui";ctx.fillText(loc.name,x,145)});requestAnimationFrame(drawMap)};drawMap();document.addEventListener("keydown",e=>{if(["1","2","3"].includes(e.key))visit(D.locations[Number(e.key)-1]);});
D.locations.forEach(loc=>{const b=document.createElement("button");b.textContent=loc.name;b.addEventListener("pointerdown",()=>{});b.onclick=()=>visit(loc);locations.appendChild(b)});
D.suspects.forEach(s=>{const o=document.createElement("option");o.value=s.id;o.textContent=s.name;culprit.appendChild(o);const card=document.createElement("article");card.className="panel";const h=document.createElement("h3");h.textContent=s.name;const p=document.createElement("p");p.textContent=s.statement;const d=document.createElement("p");d.className="muted";d.textContent="Interview detail is locked until you question this suspect.";const b=document.createElement("button");b.textContent="Question suspect";b.onclick=()=>{interviewed.add(s.id);d.textContent=s.detail;b.disabled=true;b.textContent="Interview recorded";update();emitProgress(true)};card.append(h,p,d,b);suspects.appendChild(card)});
function emitProgress(force=false){
 if(!force&&Date.now()-lastSavedAt<1800)return;
 lastSavedAt=Date.now();
 window.parent.postMessage({type:"NYX_GAME_PROGRESS",payload:{version:1,dimension:"2d",score:found.size,health:3,ended,won:solved,frame,specialistState:{mode:"investigation",found:[...found],visited:[...visited],interviewed:[...interviewed],currentLocation,culprit:culprit.value,motive:$("motive").value,ending:$("ending").textContent,solved}}},"*");
}
function restoreProgress(payload){
 if(!payload||payload.version!==1||payload.dimension!=="2d"||!payload.specialistState||payload.specialistState.mode!=="investigation")return;
 const state=payload.specialistState,validClues=new Set(D.locations.flatMap(loc=>loc.clues.map(clue=>clue[0]))),validLocations=new Set(D.locations.map(loc=>loc.id)),validSuspects=new Set(D.suspects.map(suspect=>suspect.id));
 found.clear();(Array.isArray(state.found)?state.found:[]).filter(id=>validClues.has(id)).forEach(id=>found.add(id));
 visited.clear();(Array.isArray(state.visited)?state.visited:[]).filter(id=>validLocations.has(id)).forEach(id=>visited.add(id));
 interviewed.clear();(Array.isArray(state.interviewed)?state.interviewed:[]).filter(id=>validSuspects.has(id)).forEach(id=>interviewed.add(id));
 currentLocation=validLocations.has(state.currentLocation)?state.currentLocation:"crime";
 if(validSuspects.has(state.culprit))culprit.value=state.culprit;
 if(["inheritance","blackmail","revenge"].includes(state.motive))$("motive").value=state.motive;
 ended=state.ended===true||payload.ended===true;solved=state.solved===true||payload.won===true;frame=Math.max(0,Math.floor(Number(payload.frame)||0));
 D.suspects.forEach(s=>{const card=[...suspects.children].find(node=>node.querySelector("h3")?.textContent===s.name);if(!card)return;const detail=card.querySelector(".muted"),button=card.querySelector("button");if(interviewed.has(s.id)){detail.textContent=s.detail;button.disabled=true;button.textContent="Interview recorded";}});
 const loc=D.locations.find(item=>item.id===currentLocation);if(loc){const wasEnded=ended;ended=false;visit(loc);ended=wasEnded;}
 $("ending")&&($("ending").textContent=typeof state.ending==="string"?state.ending:"");
 $("status")&&($("status").textContent=ended?"Case closed":found.size>=4?"Evidence ready for deduction":"Case open");
 $("accuse").disabled=found.size<4||ended;
 emitProgress(true);
}
function update(){const progressLabel=$("progress"),statusLabel=$("status"),accuseButton=$("accuse");if(progressLabel)progressLabel.textContent=found.size+" / 7 clues";if(statusLabel)statusLabel.textContent=ended?"Case closed":found.size>=4?"Evidence ready for deduction":"Case open";if(accuseButton)accuseButton.disabled=found.size<4||ended}
function visit(loc){if(ended)return;currentLocation=loc.id;visited.add(loc.id);const locationLabel=$("locationText");if(locationLabel)locationLabel.textContent=loc.intro;clues.replaceChildren();loc.clues.forEach(([id,name,desc])=>{const box=document.createElement("div");box.className="clue";const h=document.createElement("strong");h.textContent=name;const p=document.createElement("p");p.textContent=desc;const b=document.createElement("button");b.textContent=found.has(id)?"Evidence collected":"Collect evidence";b.disabled=found.has(id);b.onclick=()=>{found.add(id);b.textContent="Evidence collected";b.disabled=true;update();emitProgress(true)};box.append(h,p,b);clues.appendChild(box)});update();emitProgress(true)}
$("accuse").onclick=()=>{if(found.size<4||ended)return;const who=culprit.value,motive=$("motive").value;ended=true;if(who==="mara"&&motive==="blackmail"&&found.has("fiber")&&found.has("hidden-key")){solved=true;$("ending").textContent="CASE SOLVED — Mara used the hidden passage and duplicate key after Elias threatened to expose the secret. Your evidence supports the accusation."}else if(who==="owen"&&motive==="inheritance"){$("ending").textContent="WRONG ACCUSATION — The financial motive is real, but the physical evidence contradicts Owen's alibi. The case remains unresolved."}else{$("ending").textContent="INCONCLUSIVE — Your accusation does not fit the full evidence. Restart and compare the clues before deciding."}$("accuse").disabled=true;$("status")&&($("status").textContent="Case closed");emitProgress(true)};
culprit.addEventListener("change",()=>emitProgress(true));$("motive").addEventListener("change",()=>emitProgress(true));
$("restart").onclick=()=>location.reload();
window.addEventListener("message",event=>{if(event.source!==window.parent||!event.data)return;if(event.data.type==="NYX_GAME_RESTORE_PROGRESS")restoreProgress(event.data.payload);if(event.data.type==="NYX_GAME_RESTART")location.reload();});
visit(D.locations[0]);update();emitProgress(true);window.setInterval(()=>{frame++;emitProgress(false)},2000);
})();
</script></body></html>`;
}


function createHorrorGameHtml({ title = "The Quiet House", instructions = "" } = {}) {
  const safeTitle = escapeHtml(title) || "The Quiet House";
  const safeInstructions = escapeHtml(instructions) || "Find three keys, manage your flashlight and escape the house. Hide when the creature gets close.";
  const config = JSON.stringify({ title: safeTitle, instructions: safeInstructions }).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title>
<style>*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at 18% 8%,#24394b 0%,#121827 42%,#090b13 100%);color:#f5edf8;font:15px system-ui;padding:14px}main{max-width:900px;margin:auto}h1{margin:0;color:#f1e7ff}.muted{color:#a9c4d0}canvas{width:100%;height:auto;background:linear-gradient(145deg,#172536,#111521 55%,#201528);border:1px solid #648398;border-radius:12px;touch-action:none;display:block;box-shadow:0 0 28px #28556b55}button{background:linear-gradient(145deg,#29475a,#263e3a);color:#fff;border:1px solid #78a3ad;border-radius:9px;padding:11px 14px;min-height:44px;font:inherit;margin:3px}button:focus-visible{outline:3px solid #f2c36b;outline-offset:2px}.hud{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}.stat{background:linear-gradient(135deg,#1c3442,#203a36);border:1px solid #52798a;padding:8px 12px;border-radius:9px;color:#e9f7f4}.controls{display:flex;flex-wrap:wrap;justify-content:center;gap:4px}</style></head><body><main><p class="muted">NYX HORROR SURVIVAL · 2D</p><h1>${safeTitle}</h1><p id="instructions" class="muted">${safeInstructions}</p><div class="hud"><div class="stat" id="keys">Keys: 0 / 3</div><div class="stat" id="battery">Flashlight: 100%</div><div class="stat" id="noise">Noise: quiet</div><div class="stat" id="threat">Threat: distant</div></div><canvas id="game" width="900" height="520" aria-label="Horror survival game"></canvas><p id="status" role="status">Find the keys. Stay quiet.</p><div class="controls"><button data-action="up">Up</button><button data-action="left">Left</button><button data-action="down">Down</button><button data-action="right">Right</button><button data-action="flashlight">Flashlight on/off</button><button data-action="hide">Hide / emerge</button><button data-action="interact">Interact / escape</button><button id="restart">Restart</button></div></main>
<script>
(()=>{const C=${config},canvas=document.getElementById("game"),ctx=canvas.getContext("2d"),$=id=>document.getElementById(id),keys=new Set();const W=900,H=520;let player,monster,items,battery,noise,hidden,flashlight,ended,won,frame,lastSaved=0;
const walls=[{x:0,y:0,w:900,h:18},{x:0,y:502,w:900,h:18},{x:0,y:0,w:18,h:520},{x:882,y:0,w:18,h:520},{x:180,y:18,w:18,h:180},{x:180,y:300,w:18,h:202},{x:360,y:18,w:18,h:170},{x:360,y:290,w:18,h:212},{x:550,y:18,w:18,h:190},{x:550,y:320,w:18,h:182},{x:730,y:18,w:18,h:170},{x:730,y:300,w:18,h:110},{x:730,y:470,w:18,h:32}];
function reset(){player={x:70,y:70,r:12};monster={x:810,y:440,r:16};items=[{x:275,y:90,got:false},{x:455,y:420,got:false},{x:815,y:250,got:false}];battery=100;noise=0;hidden=false;flashlight=true;ended=false;won=false;frame=0;update();draw();save(true)}
function update(){const keyLabel=$("keys"),batteryLabel=$("battery"),noiseLabel=$("noise"),threatLabel=$("threat");if(keyLabel)keyLabel.textContent="Keys: "+items.filter(i=>i.got).length+" / 3";if(batteryLabel)batteryLabel.textContent="Flashlight: "+Math.max(0,Math.floor(battery))+"%";if(noiseLabel)noiseLabel.textContent="Noise: "+(noise>65?"LOUD":noise>25?"noticeable":"quiet");const d=Math.hypot(player.x-monster.x,player.y-monster.y);if(threatLabel)threatLabel.textContent="Threat: "+(d<100?"near":d<230?"approaching":"distant");}
function save(force){if(!force&&Date.now()-lastSaved<1200)return;lastSaved=Date.now();parent.postMessage({type:"NYX_GAME_PROGRESS",payload:{version:1,dimension:"2d",score:items.filter(i=>i.got).length,health:1,ended,won,frame,specialistState:{mode:"horror",player:{x:player.x,y:player.y},monster:{x:monster.x,y:monster.y},items:items.map(i=>({x:i.x,y:i.y,got:i.got})),battery,noise,hidden,flashlight,ended,won}}},"*")}
function restore(p){const s=p&&p.specialistState;if(!s||s.mode!=="horror"||p.version!==1||p.dimension!=="2d")return;player={x:Math.max(30,Math.min(870,Number(s.player?.x)||70)),y:Math.max(30,Math.min(490,Number(s.player?.y)||70)),r:12};monster={x:Math.max(30,Math.min(870,Number(s.monster?.x)||810)),y:Math.max(30,Math.min(490,Number(s.monster?.y)||440)),r:16};if(Array.isArray(s.items)&&s.items.length===3)items=s.items.map((i,n)=>({x:[275,455,815][n],y:[90,420,250][n],got:i.got===true}));battery=Math.max(0,Math.min(100,Number(s.battery)||0));noise=Math.max(0,Math.min(100,Number(s.noise)||0));hidden=s.hidden===true;flashlight=s.flashlight===true;ended=s.ended===true||p.ended===true;won=s.won===true||p.won===true;frame=Math.max(0,Number(p.frame)||0);$("status").textContent=won?"YOU ESCAPED — the house is behind you.":ended?"CAUGHT — the creature found you.":"Progress restored. Keep moving.";update();draw();save(true)}
function blocked(x,y){return walls.some(w=>x+player.r>w.x&&x-player.r<w.x+w.w&&y+player.r>w.y&&y-player.r<w.y+w.h)}
function move(dx,dy){if(ended||hidden)return;const nx=player.x+dx,ny=player.y+dy;if(!blocked(nx,player.y))player.x=nx;if(!blocked(player.x,ny))player.y=ny;if(dx||dy)noise=Math.min(100,noise+1.8);for(const item of items)if(!item.got&&Math.hypot(player.x-item.x,player.y-item.y)<24){item.got=true;$("status").textContent="A key found. The creature heard something…";noise=Math.min(100,noise+18);save(true)}if(items.every(i=>i.got)&&player.x>820&&player.y>430){ended=true;won=true;$("status").textContent="YOU ESCAPED — all keys found.";save(true)}update()}
function draw(){ctx.clearRect(0,0,W,H);const floor=ctx.createLinearGradient(0,0,W,H);floor.addColorStop(0,"#182d3a");floor.addColorStop(.52,"#171d2b");floor.addColorStop(1,"#263e3a");ctx.fillStyle=floor;ctx.fillRect(0,0,W,H);for(let gx=24;gx<W;gx+=48){for(let gy=24;gy<H;gy+=48){ctx.fillStyle=((gx+gy)/48)%2?"rgba(90,151,166,.09)":"rgba(174,119,179,.07)";ctx.fillRect(gx,gy,44,44)}}ctx.strokeStyle="#6b9a8b";ctx.lineWidth=2;walls.forEach((w,i)=>{ctx.fillStyle=i%2?"#354153":"#293c4b";ctx.fillRect(w.x,w.y,w.w,w.h);ctx.fillStyle="#6a7d8c";ctx.fillRect(w.x,w.y,w.w,4);ctx.fillStyle="#9b6d83";ctx.fillRect(w.x+w.w-4,w.y,4,w.h)});ctx.save();ctx.shadowColor="#ffcb69";ctx.shadowBlur=20;ctx.fillStyle="#ffc96b";items.forEach(i=>{if(!i.got){ctx.beginPath();ctx.arc(i.x,i.y,8,0,Math.PI*2);ctx.fill()}});ctx.restore();const pulse=.72+Math.sin(frame*.12)*.28;ctx.save();ctx.shadowColor="#ff315d";ctx.shadowBlur=24*pulse;ctx.fillStyle="#b72e54";ctx.beginPath();ctx.arc(monster.x,monster.y,monster.r,0,Math.PI*2);ctx.fill();ctx.fillStyle="#ffb2a5";ctx.beginPath();ctx.arc(monster.x-5,monster.y-3,3,0,Math.PI*2);ctx.arc(monster.x+5,monster.y-3,3,0,Math.PI*2);ctx.fill();ctx.restore();ctx.save();ctx.shadowColor="#61e4d3";ctx.shadowBlur=18;ctx.fillStyle=hidden?"#8c9ba5":"#72e1d0";ctx.beginPath();ctx.arc(player.x,player.y,player.r,0,Math.PI*2);ctx.fill();ctx.restore();ctx.fillStyle="#ffd58a";ctx.font="bold 14px system-ui";ctx.fillText("EXIT",824,485);ctx.fillStyle="#83c7dc";ctx.fillRect(28,28,140,5);ctx.fillStyle="#83cbb5";ctx.fillRect(28,38,72,3);if(hidden){ctx.fillStyle="rgba(5,8,15,.82)";ctx.fillRect(0,0,W,H);ctx.fillStyle="#e9f6ff";ctx.fillText("HIDDEN — creature cannot see you",330,28)}else{const g=ctx.createRadialGradient(player.x,player.y,12,player.x,player.y,flashlight?190:70);g.addColorStop(0,flashlight?"rgba(255,221,155,.12)":"rgba(85,117,151,.05)");g.addColorStop(.45,flashlight?"rgba(102,190,206,.07)":"rgba(0,0,0,.36)");g.addColorStop(1,"rgba(3,5,12,.90)");ctx.fillStyle=g;ctx.fillRect(0,0,W,H)}}
function step(){if(!ended){frame++;if(flashlight)battery=Math.max(0,battery-.035);if(battery===0)flashlight=false;noise=Math.max(0,noise-.12);if(!hidden){const d=Math.hypot(player.x-monster.x,player.y-monster.y),speed=noise>55?1.65:1.05;if(d>10){monster.x+=(player.x-monster.x)/d*speed;monster.y+=(player.y-monster.y)/d*speed}if(d<player.r+monster.r+2){ended=true;$("status").textContent="CAUGHT — the creature found you. Restart to try again.";save(true)}}update();draw();save(false)}requestAnimationFrame(step)}
function action(a){if(a==="up")move(0,-16);if(a==="down")move(0,16);if(a==="left")move(-16,0);if(a==="right")move(16,0);if(a==="flashlight"&&!ended){flashlight=!flashlight&&battery>0;save(true)}if(a==="hide"&&!ended){hidden=!hidden;noise=Math.max(0,noise-10);$("status").textContent=hidden?"You are hiding. Wait for the creature to pass.":"You emerge from hiding.";save(true)}if(a==="interact"&&items.every(i=>i.got)&&player.x>760&&player.y>400&&!ended){ended=true;won=true;$("status").textContent="YOU ESCAPED — all keys found.";save(true)}draw();update()}
document.querySelectorAll("[data-action]").forEach(b=>b.addEventListener("click",()=>action(b.dataset.action)));document.addEventListener("keydown",e=>{const map={ArrowUp:"up",w:"up",ArrowDown:"down",s:"down",ArrowLeft:"left",a:"left",ArrowRight:"right",d:"right",f:"flashlight",e:"interact",h:"hide"};const a=map[e.key];if(a){e.preventDefault();action(a)}});$("restart").onclick=reset;addEventListener("message",e=>{if(e.source===parent&&e.data?.type==="NYX_GAME_RESTORE_PROGRESS")restore(e.data.payload);if(e.source===parent&&e.data?.type==="NYX_GAME_RESTART")reset()});reset();requestAnimationFrame(step)})();
</script></body></html>`;
}


function createEscapeRoomGameHtml({ title = "The Locked Observatory", instructions = "" } = {}) {
  const safeTitle = escapeHtml(title) || "The Locked Observatory";
  const safeInstructions = escapeHtml(instructions) || "Search each room, collect useful objects, uncover the hidden code and escape.";
  const payload = JSON.stringify({ mode: "escape-room" }).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#172b2b;color:#edf4ed;font:15px system-ui;padding:16px}main{max-width:850px;margin:auto}h1{font-size:clamp(24px,5vw,36px);margin:0}p{color:#c6b7d1;line-height:1.5}.panel{background:#203a36;border:1px solid #63877a;border-radius:12px;padding:14px;margin:12px 0}.row{display:flex;gap:8px;flex-wrap:wrap}button,input{background:#315b52;color:white;border:1px solid #83a58f;border-radius:9px;padding:11px 13px;min-height:44px;font:inherit}button:disabled{opacity:.45}.primary{background:#315b52}.muted{color:#aa9bb7}.status{color:#e4f2e8;font-weight:700;min-height:24px}.item{display:inline-block;background:#34554b;border:1px solid #63877a;border-radius:20px;padding:6px 10px;margin:3px}
</style></head><body><main><div class="muted">NYX ESCAPE ROOM · 3 CONNECTED ROOMS</div><h1>${safeTitle}</h1><p>${safeInstructions}</p>
<section class="panel"><div class="row"><strong id="roomName">The Study</strong><span class="muted" id="roomCount">Room 1 of 3</span></div><p id="description">A brass key is hidden somewhere in this study. The observatory door is sealed.</p><div id="objects" class="row"></div></section>
<section class="panel"><strong>Inventory</strong><div id="inventory"><span class="muted">Empty</span></div><p id="clue" class="muted">Clue notebook: no clues yet.</p></section>
<section class="panel"><strong>Navigation</strong><div class="row"><button id="study">Study</button><button id="hall" disabled>Hallway</button><button id="lab" disabled>Observatory</button></div></section>
<section class="panel"><strong>Combination lock</strong><p>Enter the four-digit code discovered with the UV lens.</p><div class="row"><input id="code" inputmode="numeric" maxlength="4" placeholder="4-digit code" aria-label="Four digit code"><button id="unlock" class="primary">Unlock exit</button></div><p id="status" class="status" aria-live="polite">Find the key and the hidden code.</p><button id="restart">Restart room</button></section>
<script>
(()=>{const D=${payload};const $=id=>document.getElementById(id);let room="study",items=[],clues=[],hallUnlocked=false,labUnlocked=false,solved=false,ended=false;
const roomData={
study:{name:"The Study",description:"A brass key is hidden somewhere in this study. The observatory door is sealed.",objects:[["painting","Inspect the painting"],["desk","Search the desk"]]},
hall:{name:"The Hallway",description:"The key opens the hallway cabinet. A strange symbol is etched into the wall.",objects:[["cabinet","Open the cabinet"],["wall","Inspect the wall"]]},
lab:{name:"The Observatory",description:"The telescope points toward a locked exit. A final code is required.",objects:[["telescope","Examine the telescope"],["exit","Inspect the exit"]]}
};
function emit(){window.parent.postMessage({type:"NYX_GAME_PROGRESS",payload:{version:1,dimension:"2d",score:items.length+clues.length,health:1,ended,won:solved,specialistState:{mode:"escape-room",room,items:[...items],clues:[...clues],hallUnlocked,labUnlocked,solved,ended}}},"*")}
function render(){const data=roomData[room];$("roomName").textContent=data.name;$("description").textContent=data.description;$("roomCount").textContent="Room "+({study:1,hall:2,lab:3}[room])+" of 3";$("hall").disabled=!hallUnlocked;$("lab").disabled=!labUnlocked;$("inventory").innerHTML=items.length?items.map(x=>'<span class="item">'+x+'</span>').join(""):'<span class="muted">Empty</span>';$("clue").textContent="Clue notebook: "+(clues.length?clues.join(" · "):"no clues yet.");$("objects").replaceChildren();data.objects.forEach(([id,label])=>{const b=document.createElement("button");b.textContent=label;b.disabled=ended||((id==="painting"&&items.includes("brass key"))||(id==="desk"&&items.includes("UV lens"))||(id==="cabinet"&&!(items.includes("brass key")&&items.includes("UV lens")))||(id==="wall"&&(!items.includes("UV lens")||clues.includes("Code order: 3-1-4-2")))||(id==="telescope"&&!clues.includes("Code order: 3-1-4-2")));b.onclick=()=>interact(id);$("objects").append(b)});$("unlock").disabled=ended||solved; if(ended){$("status").textContent=solved?"ESCAPED — You solved the observatory lock!":"Room closed";} }
function interact(id){if(ended)return;let message="";
if(id==="painting"){items.push("brass key");hallUnlocked=true;message="Behind the painting you found a brass key. The hallway door clicks open."}
if(id==="desk"){items.push("UV lens");message="The desk contains a UV lens. A note says: 'The stars reveal what ink conceals.'"}
if(id==="cabinet"&&items.includes("brass key")){if(!labUnlocked){labUnlocked=true;message="The key opens the cabinet. The observatory passage is now accessible."}else message="The cabinet is already open."}
if(id==="wall"&&items.includes("UV lens")){if(!clues.includes("Code order: 3-1-4-2"))clues.push("Code order: 3-1-4-2");labUnlocked=true;message="The UV lens reveals four glowing numbers: 3 · 1 · 4 · 2."}
if(id==="telescope"&&clues.includes("Code order: 3-1-4-2"))message="The telescope confirms the star sequence: 3142.";
if(id==="exit")message="A four-digit combination lock guards the exit.";
$("status").textContent=message||"Nothing new found.";render();emit()}
$("study").onclick=()=>{room="study";render();emit()};$("hall").onclick=()=>{if(hallUnlocked){room="hall";render();emit()}};$("lab").onclick=()=>{if(labUnlocked){room="lab";render();emit()}};
$("unlock").onclick=()=>{if(room!=="lab"||!clues.includes("Code order: 3-1-4-2")){$("status").textContent="You need to reach the observatory and reveal the code first.";return}if($("code").value.trim()==="3142"){solved=true;ended=true;$("status").textContent="ESCAPED — You solved the observatory lock!";render();emit()}else $("status").textContent="Incorrect code. Recheck your clue notebook."};
$("restart").onclick=()=>location.reload();
function restore(p){const s=p?.specialistState;if(!s||s.mode!=="escape-room"||p.version!==1||p.dimension!=="2d")return;items=["brass key","UV lens"].filter(x=>Array.isArray(s.items)&&s.items.includes(x));clues=["Code order: 3-1-4-2"].filter(x=>Array.isArray(s.clues)&&s.clues.includes(x));hallUnlocked=s.hallUnlocked===true;labUnlocked=s.labUnlocked===true;solved=s.solved===true;ended=s.ended===true;room=["study","hall","lab"].includes(s.room)?s.room:"study";render();emit()}
window.addEventListener("message",e=>{if(e.source===window.parent&&e.data?.type==="NYX_GAME_RESTORE_PROGRESS")restore(e.data.payload);if(e.source===window.parent&&e.data?.type==="NYX_GAME_RESTART")location.reload()});render();emit();
})();
</script></main></body></html>`;
}


function createAdditionalGenreGameHtml({ title = "NYX Game", mode, instructions = "", brief = "", gameInstanceId = "" } = {}) {
  const safeTitle = escapeHtml(title) || "NYX Game";
  const safeInstructions = escapeHtml(instructions) || escapeHtml(brief).slice(0, 220) || "Use the on-screen controls or WASD. Complete the mission objectives.";
  const storageKeySuffix = String(gameInstanceId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  const storageKey = "nyx.genre." + mode + ".v1" + (storageKeySuffix ? "." + storageKeySuffix : "");
  const config = JSON.stringify({ title: safeTitle, mode, instructions: safeInstructions, brief: escapeHtml(brief).slice(0, 12000), storageKey }).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><title>${safeTitle}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#101a1e;color:#f2f5ee;font:15px system-ui;padding:12px}main{max-width:900px;margin:auto}h1{font-size:clamp(22px,5vw,34px);margin:0}p{color:#c2d4ce}canvas{width:100%;height:auto;display:block;border:1px solid #68817c;border-radius:12px;touch-action:none;background:#172b2b}.hud,.controls{display:flex;gap:7px;flex-wrap:wrap;justify-content:center;margin:10px 0}.hud span{background:#203a36;border:1px solid #63877a;border-radius:8px;padding:7px 10px}button{background:#315b52;color:white;border:1px solid #83a58f;border-radius:9px;padding:10px 13px;min-height:44px;font:inherit}button:focus-visible{outline:3px solid #f2c36b}
</style></head><body><main><h1>${safeTitle}</h1><p>${safeInstructions}</p><div class="hud"><span id="objective"></span><span id="status" role="status"></span></div><canvas id="game" width="900" height="520" aria-label="${mode} game"></canvas><div class="controls" id="controls"></div><div class="controls"><button data-move="up">UP</button><button data-move="left">LEFT</button><button data-move="down">DOWN</button><button data-move="right">RIGHT</button><button id="action">INTERACT</button><button id="restart">RESTART</button></div></main>
<script>
(()=>{const C=${config},K=C.storageKey,canvas=document.getElementById("game"),ctx=canvas.getContext("2d"),$=id=>document.getElementById(id),keys=new Set(),touch=new Set(),W=900,H=520;let S,frame=0,ended=false,lastSave=0,storageLoaded=false;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y),clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function reset(){
 frame=0;ended=false;
 if(C.mode==="role-playing")S={player:{x:80,y:430,hp:100,xp:0,gold:0,potions:2},enemies:[{x:330,y:160,hp:30},{x:590,y:320,hp:40},{x:770,y:110,hp:60,boss:true}],relic:false};
 if(C.mode==="adventure")S={player:{x:75,y:445,hp:100},clues:[{x:230,y:140,found:false},{x:480,y:330,found:false},{x:700,y:120,found:false}],switches:[{x:330,y:350,on:false},{x:620,y:390,on:false}],mentor:{x:805,y:440,rescued:false},gate:false};
 if(C.mode==="survival")S={player:{x:75,y:445,hp:100,hunger:100,thirst:100,warmth:100},resources:{wood:0,stone:0,berries:0},nodes:[{x:250,y:150,type:"wood",taken:false},{x:350,y:240,type:"wood",taken:false},{x:450,y:350,type:"stone",taken:false},{x:560,y:170,type:"stone",taken:false},{x:700,y:150,type:"berries",taken:false}],shelter:false,radio:false,weather:0};
 if(C.mode==="rescue")S={player:{x:70,y:450,hp:100,supplies:3},survivors:[{x:240,y:130,rescued:false},{x:510,y:380,rescued:false},{x:760,y:160,rescued:false}],rescued:0};
 if(C.mode==="city-builder")S={budget:1200,population:0,happiness:55,power:0,water:0,homes:0,roads:0,buildings:[],selected:"road",month:0};
 if(C.mode==="thriller")S={player:{x:65,y:455,hp:3},clues:[{x:210,y:130,found:false},{x:475,y:350,found:false},{x:735,y:120,found:false}],pursuer:{x:820,y:450},evidence:0,time:180};
 status();draw();save(true);
}
function status(){
 const o=$("objective"),s=$("status");
 if(C.mode==="adventure"){o.textContent="Explore the sunken archive, solve its mechanisms and rescue your missing mentor";s.textContent="Clues "+S.clues.filter(c=>c.found).length+"/3 · Switches "+S.switches.filter(v=>v.on).length+"/2 · Mentor "+(S.mentor.rescued?"rescued":"missing");}
 if(C.mode==="survival"){o.textContent="Survive the frozen range, build shelter and repair the rescue radio";s.textContent="HP "+S.player.hp+" · Hunger "+Math.round(S.player.hunger)+" · Thirst "+Math.round(S.player.thirst)+" · Warmth "+Math.round(S.player.warmth)+" · Wood "+S.resources.wood+" · Stone "+S.resources.stone;}
 if(C.mode==="rescue"){o.textContent="Mission: Reach and evacuate all stranded survivors";s.textContent="Rescued "+S.rescued+"/3 · Health "+S.player.hp+" · Supplies "+S.player.supplies;}
 if(C.mode==="city-builder"){o.textContent="Goal: Grow a connected town with homes, roads, power and water";s.textContent="Budget "+S.budget+" · Population "+S.population+" · Happiness "+S.happiness+"% · Utilities "+S.power+"/"+S.water;}
 if(C.mode==="thriller"){o.textContent="Objective: Find 3 pieces of evidence and reach the safehouse";s.textContent="Evidence "+S.evidence+"/3 · Health "+S.player.hp+" · Time "+Math.max(0,Math.ceil(S.time))+"s";}
}
function save(force=false){if(!storageLoaded||(!force&&frame-lastSave<90))return;lastSave=frame;const value=JSON.stringify({state:S,frame,ended});if(window.parent!==window){parent.postMessage({type:"NYX_GAME_STORAGE_SAVE",key:K,value},"*");}else{try{localStorage.setItem(K,value);}catch{}}}
function load(){if(window.parent!==window){parent.postMessage({type:"NYX_GAME_STORAGE_LOAD",key:K},"*");return false;}try{const value=JSON.parse(localStorage.getItem(K)||"null");storageLoaded=true;if(value?.state){S=value.state;frame=Number(value.frame)||0;ended=value.ended===true;return true;}}catch{}return false;}
function draw(){
 ctx.clearRect(0,0,W,H);
 if(C.mode==="adventure"){
  ctx.fillStyle="#174b60";ctx.fillRect(0,0,W,H);ctx.fillStyle="#4c7655";ctx.fillRect(20,35,860,450);ctx.fillStyle="#8d7c5d";ctx.fillRect(120,90,650,340);ctx.fillStyle="#a69a7a";ctx.fillRect(270,160,360,190);ctx.fillStyle="#e2d09a";ctx.font="bold 18px system-ui";ctx.fillText(C.title.toUpperCase()+" · EXPLORATION AREA",28,25);S.clues.forEach(q=>{if(!q.found){ctx.fillStyle="#f0d36f";ctx.beginPath();ctx.arc(q.x,q.y,10,0,7);ctx.fill();ctx.fillText("ARCHIVE CLUE",q.x-36,q.y-18);}});S.switches.forEach(q=>{ctx.fillStyle=q.on?"#5ee0a1":"#bf7953";ctx.fillRect(q.x-12,q.y-12,24,24);});ctx.fillStyle=S.gate?"#67d89d":"#a64e49";ctx.fillRect(770,390,60,90);ctx.fillStyle="#f5e5c3";ctx.fillText(S.gate?"GATE OPEN":"SEALED GATE",735,380);if(!S.mentor.rescued){ctx.fillStyle="#d9e6d0";ctx.beginPath();ctx.arc(S.mentor.x,S.mentor.y,13,0,7);ctx.fill();ctx.fillText("MISSING MENTOR",745,470);}ctx.fillStyle="#67d6bd";ctx.beginPath();ctx.arc(S.player.x,S.player.y,14,0,7);ctx.fill();
 }
 if(C.mode==="survival"){
  ctx.fillStyle="#b9d0d8";ctx.fillRect(0,0,W,H);ctx.fillStyle="#eaf3f4";for(let i=0;i<20;i++){ctx.beginPath();ctx.arc((i*83+frame*.2)%W,(i*47)%H,18,0,7);ctx.fill();}ctx.fillStyle="#526b5e";ctx.fillRect(20,330,860,170);ctx.fillStyle="#6f8170";ctx.fillRect(80,350,190,120);ctx.fillStyle="#6c5a46";ctx.fillRect(720,60,130,95);ctx.fillStyle="#263f4a";ctx.font="bold 18px system-ui";ctx.fillText(C.title.toUpperCase()+" · SURVIVAL ZONE",24,28);S.nodes.forEach(n=>{if(!n.taken){ctx.fillStyle=n.type==="wood"?"#805a3c":n.type==="stone"?"#67747c":"#bd4651";ctx.beginPath();ctx.arc(n.x,n.y,13,0,7);ctx.fill();ctx.fillStyle="#20323a";ctx.fillText(n.type.toUpperCase(),n.x-22,n.y-20);}});if(S.shelter){ctx.fillStyle="#7d5a3d";ctx.fillRect(320,345,170,115);ctx.fillStyle="#e8c98a";ctx.fillText("SHELTER",365,335);}ctx.fillStyle=S.radio?"#4db88a":"#d3a44f";ctx.fillRect(770,80,38,30);ctx.fillStyle="#263f4a";ctx.fillText(S.radio?"RADIO REPAIRED":"DISTRESS RADIO",720,58);ctx.fillStyle="#bd5960";ctx.beginPath();ctx.arc(800,250,17,0,7);ctx.fill();ctx.fillText("WOLF",780,225);ctx.fillStyle="#3b9b89";ctx.beginPath();ctx.arc(S.player.x,S.player.y,14,0,7);ctx.fill();
 }
 if(C.mode==="role-playing"){o.textContent="Quest: Defeat the raiders and recover the lost relic";s.textContent="HP "+S.player.hp+" · XP "+S.player.xp+" · Gold "+S.player.gold+" · Potions "+S.player.potions;}
 if(C.mode==="role-playing"){
  ctx.fillStyle="#173c2d";ctx.fillRect(0,0,W,H);for(let y=25;y<500;y+=65)for(let x=25;x<880;x+=75){ctx.fillStyle=(x+y)%3?"#244b38":"#31563b";ctx.fillRect(x,y,56,44);}
  ctx.fillStyle="#8d6a42";ctx.fillRect(0,475,W,45);ctx.fillStyle="#e7c77c";ctx.font="bold 18px system-ui";ctx.fillText(C.title.toUpperCase()+" · QUEST REGION",25,30);
  S.enemies.forEach(e=>{if(e.hp<=0)return;ctx.fillStyle=e.boss?"#a33d36":"#c56b43";ctx.beginPath();ctx.arc(e.x,e.y,e.boss?22:17,0,7);ctx.fill();ctx.fillStyle="#f4e8d4";ctx.fillRect(e.x-18,e.y-29,36,4);ctx.fillStyle="#d64a43";ctx.fillRect(e.x-18,e.y-29,36*e.hp/(e.boss?60:40),4);});
  ctx.fillStyle="#e9d28b";ctx.beginPath();ctx.arc(825,465,13,0,7);ctx.fill();ctx.fillText("LOST RELIC",780,495);ctx.fillStyle="#5ec8ad";ctx.beginPath();ctx.arc(S.player.x,S.player.y,14,0,7);ctx.fill();
 }
 if(C.mode==="rescue"){
  ctx.fillStyle="#345d68";ctx.fillRect(0,0,W,H);ctx.fillStyle="#426e77";for(let y=0;y<H;y+=26)for(let x=0;x<W;x+=55)ctx.fillRect(x+Math.sin((frame+x)/22)*7,y,35,2);
  ctx.fillStyle="#756b53";[[0,0,900,55],[0,465,900,55],[160,110,130,80],[390,270,170,65],[680,70,130,95]].forEach(r=>ctx.fillRect(...r));
  ctx.fillStyle="#f0c36b";S.survivors.forEach(p=>{if(!p.rescued){ctx.beginPath();ctx.arc(p.x,p.y,13,0,7);ctx.fill();ctx.fillText("HELP",p.x-17,p.y-20);}});
  ctx.fillStyle="#d9f0d9";ctx.beginPath();ctx.arc(S.player.x,S.player.y,14,0,7);ctx.fill();ctx.fillStyle="#f3d7a0";ctx.fillText(C.title.toUpperCase()+" · EVAC POINT",735,500);
 }
 if(C.mode==="city-builder"){
  ctx.fillStyle="#a7b99a";ctx.fillRect(0,0,W,H);for(let y=35;y<495;y+=46)for(let x=30;x<870;x+=52){ctx.strokeStyle="#80947a";ctx.strokeRect(x,y,48,42);}
  S.buildings.forEach(b=>{ctx.fillStyle=b.type==="home"?"#d7a36a":b.type==="power"?"#e5ce59":b.type==="water"?"#69b7d0":"#6e777d";ctx.fillRect(b.x,b.y,44,38);ctx.fillStyle="#24342e";ctx.font="10px system-ui";ctx.fillText(b.type.toUpperCase(),b.x,b.y+50);});
  ctx.fillStyle="#3d5a47";ctx.font="bold 18px system-ui";ctx.fillText(C.title.toUpperCase()+" · PLANNING DISTRICT",24,25);
 }
 if(C.mode==="thriller"){
  ctx.fillStyle="#111a27";ctx.fillRect(0,0,W,H);ctx.fillStyle="#27313e";for(let x=0;x<W;x+=90){ctx.fillRect(x,80,62,340);ctx.fillStyle="#3c4551";ctx.fillRect(x+12,105,38,65);ctx.fillStyle="#27313e";}
  ctx.fillStyle="#c5a56a";S.clues.forEach(c=>{if(!c.found){ctx.fillRect(c.x-8,c.y-8,16,16);ctx.fillText("EVIDENCE",c.x-32,c.y-18);}});
  ctx.fillStyle="#a13f4c";ctx.beginPath();ctx.arc(S.pursuer.x,S.pursuer.y,17,0,7);ctx.fill();ctx.fillStyle="#68c7b0";ctx.beginPath();ctx.arc(S.player.x,S.player.y,13,0,7);ctx.fill();ctx.fillStyle="#e3d8c2";ctx.fillText("SAFEHOUSE",805,490);
 }
 if(ended){ctx.fillStyle="#000b";ctx.fillRect(0,0,W,H);ctx.fillStyle="#fff";ctx.font="bold 38px system-ui";ctx.textAlign="center";ctx.fillText(S.won?"MISSION COMPLETE":"MISSION FAILED",W/2,H/2);ctx.textAlign="left";}
}
function move(dx,dy){if(ended)return;const p=S.player;p.x=clamp(p.x+dx,22,W-22);p.y=clamp(p.y+dy,22,H-22);}
function interact(){
 if(ended)return;
 if(C.mode==="role-playing"){const e=S.enemies.filter(x=>x.hp>0).sort((a,b)=>distance(S.player,a)-distance(S.player,b))[0];if(e&&distance(S.player,e)<76){e.hp-=25;if(e.hp<=0){S.player.xp+=25;S.player.gold+=12;}}else if(distance(S.player,{x:825,y:465})<42){if(S.enemies.every(x=>x.hp<=0)){S.relic=true;S.won=true;ended=true;}else $("status").textContent="The relic is guarded. Defeat every raider first.";}else $("status").textContent="Move close to a raider or the relic.";}
 if(C.mode==="adventure"){const clue=S.clues.find(q=>!q.found&&distance(S.player,q)<48);const sw=S.switches.find(q=>distance(S.player,q)<52);if(clue){clue.found=true;}else if(sw){sw.on=!sw.on;}else if(distance(S.player,{x:800,y:430})<70){if(S.clues.every(q=>q.found)&&S.switches.every(q=>q.on)){S.gate=true;}else $("status").textContent="The archive gate needs all three clues and both mechanisms.";}else if(S.gate&&distance(S.player,S.mentor)<65){S.mentor.rescued=true;S.won=true;ended=true;}else $("status").textContent="Search the ruins for clues and activate the two mechanisms.";}\n if(C.mode==="rescue"){const p=S.survivors.find(x=>!x.rescued&&distance(S.player,x)<55);if(p){p.rescued=true;S.rescued++;S.player.supplies=Math.max(0,S.player.supplies-1);if(S.rescued===3){S.won=true;ended=true;}}else $("status").textContent="Move closer to a stranded survivor.";}
 if(C.mode==="survival"){const n=S.nodes.find(q=>!q.taken&&distance(S.player,q)<55);if(n){n.taken=true;S.resources[n.type]=(S.resources[n.type]||0)+1;if(n.type==="berries"){S.player.hunger=Math.min(100,S.player.hunger+28);S.player.thirst=Math.min(100,S.player.thirst+12);}}else $("status").textContent="Gather nearby resources, then craft a shelter and repair the radio.";}
 if(C.mode==="thriller"){const clue=S.clues.find(x=>!x.found&&distance(S.player,x)<45);if(clue){clue.found=true;S.evidence++;}else if(distance(S.player,{x:850,y:465})<55){if(S.evidence===3){S.won=true;ended=true;}else $("status").textContent="Safehouse locked. Find all 3 pieces of evidence.";}else $("status").textContent="No evidence within reach.";}
 status();save(true);draw();
}
function tick(){
 frame++;
 if(!ended){
  const dx=(keys.has("ArrowRight")||keys.has("d")||touch.has("right")?1:0)-(keys.has("ArrowLeft")||keys.has("a")||touch.has("left")?1:0),dy=(keys.has("ArrowDown")||keys.has("s")||touch.has("down")?1:0)-(keys.has("ArrowUp")||keys.has("w")||touch.has("up")?1:0);
  if(C.mode!=="city-builder"&&(dx||dy))move(dx*2.7,dy*2.7);
  if(C.mode==="adventure"&&S.gate&&S.mentor.rescued){S.won=true;ended=true;}
  if(C.mode==="survival"){S.player.hunger=Math.max(0,S.player.hunger-.035);S.player.thirst=Math.max(0,S.player.thirst-.05);S.player.warmth=Math.max(0,S.player.warmth-(S.shelter ? .012 : .06));if(S.player.hunger===0||S.player.thirst===0||S.player.warmth===0)S.player.hp=Math.max(0,S.player.hp-.04);if(distance(S.player,{x:800,y:250})<180){const d=distance(S.player,{x:800,y:250})||1;S.player.hp=Math.max(0,S.player.hp-.025);S.player.x-=((S.player.x-800)/d)*.25;S.player.y-=((S.player.y-250)/d)*.25;}if(S.player.hp<=0)ended=true;}
  if(C.mode==="role-playing"){S.enemies.forEach(e=>{if(e.hp>0&&distance(S.player,e)<180){const d=distance(S.player,e)||1;e.x+=(S.player.x-e.x)/d*.22;e.y+=(S.player.y-e.y)/d*.22;if(d<26&&frame%50===0)S.player.hp-=5;}});if(S.player.hp<=0)ended=true;}
  if(C.mode==="rescue"){if(S.player.y>300&&S.player.x>320&&S.player.x<610&&frame%45===0)S.player.hp-=2;if(S.player.hp<=0)ended=true;}
  if(C.mode==="thriller"){S.time-=1/60;const d=distance(S.player,S.pursuer)||1;S.pursuer.x+=(S.player.x-S.pursuer.x)/d*.85;S.pursuer.y+=(S.player.y-S.pursuer.y)/d*.85;if(d<24&&frame%45===0)S.player.hp--;if(S.time<=0||S.player.hp<=0)ended=true;}
  if(C.mode==="city-builder"&&frame%180===0){S.month++;const homes=S.buildings.filter(b=>b.type==="home").length,roads=S.buildings.filter(b=>b.type==="road").length;S.power=S.buildings.some(b=>b.type==="power")?1:0;S.water=S.buildings.some(b=>b.type==="water")?1:0;if(homes&&roads&&S.power&&S.water){S.population+=homes*5;S.happiness=clamp(S.happiness+3,0,100);}else S.happiness=clamp(S.happiness-2,0,100);if(S.population>=30&&S.happiness>=70){S.won=true;ended=true;}}
  status();if(frame-lastSave>90)save();
 }
 draw();requestAnimationFrame(tick);
}
canvas.addEventListener("pointerdown",e=>{if(C.mode!=="city-builder")return;const r=canvas.getBoundingClientRect(),x=Math.floor((e.clientX-r.left)/r.width*W/52)*52+30,y=Math.floor((e.clientY-r.top)/r.height*H/46)*46+35;if(S.budget<80)return;S.buildings.push({x,y,type:S.selected});S.budget-=S.selected==="home"?180:S.selected==="road"?40:240;if(S.selected==="home")S.homes++;if(S.selected==="road")S.roads++;status();save(true);draw();});
document.querySelectorAll("[data-move]").forEach(b=>{const dir=b.dataset.move;b.addEventListener("pointerdown",e=>{e.preventDefault();touch.add(dir);});["pointerup","pointercancel","pointerleave"].forEach(t=>b.addEventListener(t,()=>touch.delete(dir)));});
window.addEventListener("keydown",e=>{keys.add(e.key);if(e.key===" "||e.key==="Enter")interact();});window.addEventListener("keyup",e=>keys.delete(e.key));
$("action").onclick=interact;$("restart").onclick=reset;
if(C.mode==="adventure"){const b=document.createElement("button");b.textContent="INSPECT / ACTIVATE";b.onclick=interact;$("controls").append(b);}
if(C.mode==="survival"){const b=document.createElement("button");b.textContent="CRAFT SHELTER";b.onclick=()=>{if(S.resources.wood>=1&&S.resources.stone>=1){S.resources.wood--;S.resources.stone--;S.shelter=true;status();save(true);}else $("status").textContent="Shelter needs 2 wood and 1 stone.";};$("controls").append(b);const r=document.createElement("button");r.textContent="REPAIR RADIO";r.onclick=()=>{if(S.shelter&&S.resources.wood>=1&&S.resources.stone>=1){S.resources.wood--;S.resources.stone--;S.radio=true;status();save(true);}else $("status").textContent="Build shelter and gather 1 wood plus 1 stone to repair the radio.";};$("controls").append(r);const e=document.createElement("button");e.textContent="SIGNAL FOR RESCUE";e.onclick=()=>{if(S.radio&&S.player.x>740&&S.player.y<150){S.won=true;ended=true;status();save(true);}else $("status").textContent="Reach the radio station after repairing it.";};$("controls").append(e);}
if(C.mode==="role-playing"){const a=document.createElement("button");a.textContent="Use potion";a.onclick=()=>{if(S.player.potions>0){S.player.potions--;S.player.hp=Math.min(100,S.player.hp+35);status();save(true);}};$("controls").append(a);}
if(C.mode==="city-builder"){for(const type of ["road","home","power","water"]){const b=document.createElement("button");b.textContent="Place "+type;b.onclick=()=>{S.selected=type;status();};$("controls").append(b);}}
window.addEventListener("message",e=>{if(e.source!==parent||e.data?.type!=="NYX_GAME_RESTORE_PROGRESS")return;const s=e.data.payload?.specialistState;if(s?.mode!==C.mode||!s.state)return;S=s.state;frame=Math.max(0,Number(e.data.payload.frame)||0);ended=e.data.payload.ended===true;status();draw();});
reset();load();window.addEventListener("message",e=>{if(e.source!==parent||e.data?.key!==K)return;if(e.data.type==="NYX_GAME_STORAGE_LOADED"){try{const value=JSON.parse(e.data.value||"null");if(value?.state){S=value.state;frame=Number(value.frame)||0;ended=value.ended===true;}}catch{}storageLoaded=true;status();draw();}else if(e.data.type==="NYX_GAME_STORAGE_SAVED")$("status").textContent+=" · Saved";else if(e.data.type==="NYX_GAME_STORAGE_ERROR")$("status").textContent+=" · Save unavailable";});window.addEventListener("beforeunload",save);requestAnimationFrame(tick);
})();</script></body></html>`;
}

export function createSpecializedGameHtml({ title = "NYX Game", mode = "puzzle", instructions = "", brief = "", localPlayers = 1, gameInstanceId = "" } = {}) {
  if (["adventure", "survival", "role-playing", "rescue", "city-builder", "thriller"].includes(mode)) return createAdditionalGenreGameHtml({ title, mode, instructions, brief, gameInstanceId });
  if (mode === "investigation") return createInvestigationGameHtml({ title, instructions });
  if (mode === "escape-room") return createEscapeRoomGameHtml({ title, instructions });
  if (mode === "horror") return createHorrorGameHtml({ title, instructions });
  if (!SPECIALIZED_GAME_MODE_IDS.includes(mode)) throw new Error("Unsupported specialized game mode: " + mode);
  const config = {
    title: escapeHtml(title) || "NYX Game",
    mode,
    instructions: escapeHtml(instructions) || "Use the on-screen controls or keyboard. Restart any time.",
    localPlayers: mode === "board" ? Math.min(2, normalizeGameLocalPlayerCount(localPlayers)) : normalizeGameLocalPlayerCount(localPlayers)
  };
  const json = JSON.stringify(config).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${config.title}</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:#172b2b;color:#edf4ed;font:15px system-ui;display:grid;place-items:center;padding:16px}
main{width:min(100%,760px);text-align:center}h1{margin:0 0 6px;font-size:clamp(22px,5vw,36px)}p{color:#c2d4ce;margin:0 0 12px}
canvas{width:100%;aspect-ratio:16/9;background:#213a36;border:1px solid #63877a;border-radius:14px;display:block;touch-action:none}
#status{font-weight:700;min-height:28px;margin:10px}button{background:#315b52;color:#fff;border:1px solid #83a58f;border-radius:9px;padding:11px 15px;margin:4px;min-height:44px;font-size:15px}
.controls{display:flex;flex-wrap:wrap;justify-content:center;gap:4px}
</style></head><body><main><h1>${config.title}</h1><p>${config.instructions}</p><canvas id="game" width="960" height="540" aria-label="Playable ${mode} game"></canvas><div id="party" role="status">Local seats: ${config.localPlayers}</div><div id="status" role="status"></div><div class="controls" id="controls"></div><button id="restart">Restart</button></main>
<script>
(()=> {
const C=${json}, canvas=document.getElementById("game"), ctx=canvas.getContext("2d"), status=document.getElementById("status"), controls=document.getElementById("controls");\nconst shufflePuzzleTiles=${createSolvablePuzzleTiles.toString()};
const W=canvas.width,H=canvas.height, keys=new Set(); let frame=0,score=0,ended=false,player,objects=[],shots=[],health=3,combo=0,lastBeat=-999,turn=0,alert=0,placed=[],activeMark="X",lastProgressFrame=0,initialising=true;
const button=(label,fn,cmd)=>{const b=document.createElement("button");b.textContent=label;if(cmd)b.dataset.cmd=cmd;b.addEventListener("click",fn);controls.appendChild(b);return b;};
const win=mark=>[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]].some(line=>line.every(i=>objects[i]===mark));
const rand=(a,b)=>a+Math.random()*(b-a), hit=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)<(a.r||12)+(b.r||12);
function reset(){
 frame=0;score=0;ended=false;health=3;combo=0;turn=0;alert=0;shots=[];placed=[];objects=[];activeMark="X";
 player={x:120,y:270,r:17,vx:0,vy:0};
 if(C.mode==="racing"){player.x=480;player.y=440;player.angle=-Math.PI/2;player.speed=0;objects=Array.from({length:9},()=>({x:rand(270,690),y:rand(-900,100),r:15,v:rand(2,5)}));}
 if(C.mode==="puzzle"){player={x:0,y:0,r:0};objects=shufflePuzzleTiles();}
 if(C.mode==="tower-defense"){objects=Array.from({length:5},(_,i)=>({x:-25-i*125,y:115+(i%2)*240,r:15,hp:1,v:1.1}));}
 if(C.mode==="stealth"){player={x:70,y:270,r:13};objects=[{x:270,y:140,r:18,range:155,angle:0},{x:500,y:390,r:18,range:175,angle:Math.PI},{x:740,y:170,r:18,range:145,angle:Math.PI/2}];}
 if(C.mode==="tactical"){player={x:1,y:4,r:18};objects=[{x:6,y:1,r:18,hp:2},{x:6,y:3,r:18,hp:2},{x:4,y:0,r:18,hp:1}];}
 if(C.mode==="rhythm"){player={x:480,y:470,r:20};objects=[];}
 if(C.mode==="management"){player={coins:12,energy:8,crops:0,buildings:0};objects=[];}
 if(C.mode==="board"){player={mark:"X"};objects=Array(9).fill("");}
 if(C.mode==="fighting"){player={hp:100,guard:false};objects=[{hp:100,guard:false}];}
 updateStatus();draw();if(!initialising)emitProgress(true);
}
function updateStatus(){if(ended)return;if(C.mode==="racing")status.textContent="Laps: "+Math.floor(score/5)+" · Passed cars: "+score+" · Speed: "+Math.round(player.speed||0);else if(C.mode==="puzzle")status.textContent="Moves: "+score+" · Arrange tiles from 1 to 15";else if(C.mode==="tower-defense")status.textContent="Wave: "+(1+Math.floor(frame/1800))+" · Escaped: "+(3-health)+" · Defeated: "+score;else if(C.mode==="stealth")status.textContent="Evidence: "+score+" · Detection: "+Math.round(alert)+"%";else if(C.mode==="tactical")status.textContent="Turn: "+(turn+1)+" · Enemy units: "+objects.length+" · Captures: "+score;else if(C.mode==="management")status.textContent="Coins: "+player.coins+" · Energy: "+player.energy+" · Crops: "+player.crops+" · Buildings: "+player.buildings;else if(C.mode==="board")status.textContent=C.localPlayers>=2?"Player "+(activeMark==="X"?1:2)+" turn: "+activeMark+" · Local 2-player board":"Your move: X · Rival: O · Tap a square";else if(C.mode==="fighting")status.textContent="Your health: "+player.hp+" · Rival health: "+(objects[0]?.hp||0);else status.textContent="Score: "+score+" · Combo: "+combo+" · Hit SPACE / TAP on the beat";}
function draw(){
 ctx.clearRect(0,0,W,H);ctx.fillStyle="#172b2b";ctx.fillRect(0,0,W,H);
 if(C.mode==="racing"){ctx.fillStyle="#34303a";ctx.fillRect(235,0,490,H);ctx.strokeStyle="#f2c36b";ctx.setLineDash([30,24]);ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(480,0);ctx.lineTo(480,H);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle="#77c7b0";ctx.save();ctx.translate(player.x,player.y);ctx.rotate(player.angle);ctx.fillRect(-14,-24,28,48);ctx.restore();ctx.fillStyle="#f87171";objects.forEach(o=>ctx.fillRect(o.x-12,o.y-20,24,40));}
 if(C.mode==="puzzle"){for(let i=0;i<16;i++){const x=240+(i%4)*120,y=30+Math.floor(i/4)*120,v=objects[i]?.v||0;ctx.fillStyle=v?"#52766b":"#213a36";ctx.fillRect(x+4,y+4,108,108);if(v){ctx.fillStyle="#fff";ctx.font="bold 36px system-ui";ctx.textAlign="center";ctx.fillText(v,x+58,y+69);}}}
 if(C.mode==="tower-defense"){ctx.strokeStyle="#8d6b43";ctx.lineWidth=22;ctx.beginPath();ctx.moveTo(0,270);ctx.lineTo(960,270);ctx.stroke();objects.forEach(o=>{ctx.fillStyle="#fb7185";ctx.beginPath();ctx.arc(o.x,o.y,o.r,0,7);ctx.fill();});placed.forEach(t=>{ctx.fillStyle="#77c7b0";ctx.fillRect(t.x-15,t.y-15,30,30);ctx.strokeStyle="#77c7b0";ctx.beginPath();ctx.arc(t.x,t.y,85,0,7);ctx.stroke();});}
 if(C.mode==="stealth"){ctx.fillStyle="#263e3a";ctx.fillRect(0,0,W,H);ctx.fillStyle="#3c5b51";ctx.fillRect(0,0,960,24);ctx.fillRect(0,516,960,24);objects.forEach(g=>{ctx.fillStyle="rgba(248,113,113,.14)";ctx.beginPath();ctx.moveTo(g.x,g.y);ctx.arc(g.x,g.y,g.range,g.angle-.48,g.angle+.48);ctx.closePath();ctx.fill();ctx.fillStyle="#fb7185";ctx.beginPath();ctx.arc(g.x,g.y,15,0,7);ctx.fill();});ctx.fillStyle="#77c7b0";ctx.beginPath();ctx.arc(player.x,player.y,player.r,0,7);ctx.fill();ctx.fillStyle="#fbbf24";ctx.fillRect(860,235,35,70);}
 if(C.mode==="tactical"){for(let y=0;y<5;y++)for(let x=0;x<8;x++){ctx.fillStyle=(x+y)%2?"#315b52":"#34554b";ctx.fillRect(150+x*82,60+y*82,78,78);}ctx.fillStyle="#77c7b0";ctx.fillRect(150+player.x*82+17,60+player.y*82+17,44,44);objects.forEach(o=>{ctx.fillStyle="#fb7185";ctx.fillRect(150+o.x*82+17,60+o.y*82+17,44,44);});}
 if(C.mode==="management"){ctx.fillStyle="#29452f";ctx.fillRect(120,80,720,380);ctx.fillStyle="#a3d977";ctx.font="bold 28px system-ui";ctx.fillText("YOUR GROWING SETTLEMENT",290,125);ctx.fillStyle="#fbbf24";ctx.fillText("Coins: "+player.coins+"   Energy: "+player.energy+"   Crops: "+player.crops+"   Buildings: "+player.buildings,185,190);ctx.fillStyle="#7cbd63";for(let i=0;i<player.crops;i++)ctx.fillRect(180+(i%10)*58,260+Math.floor(i/10)*45,28,28);ctx.fillStyle="#77c7b0";for(let i=0;i<player.buildings;i++)ctx.fillRect(180+(i%8)*75,365,45,45);}
 if(C.mode==="board"){for(let i=0;i<9;i++){const x=300+(i%3)*120,y=90+Math.floor(i/3)*120;ctx.fillStyle="#63877a";ctx.fillRect(x+4,y+4,108,108);ctx.fillStyle=objects[i]==="X"?"#77c7b0":"#fbbf24";ctx.font="bold 64px system-ui";ctx.textAlign="center";ctx.fillText(objects[i],x+58,y+78);}}
 if(C.mode==="fighting"){ctx.fillStyle="#fb7185";ctx.fillRect(180,120,player.hp*2.4,18);ctx.fillStyle="#77c7b0";ctx.fillRect(600,120,objects[0].hp*2.4,18);ctx.fillStyle="#77c7b0";ctx.beginPath();ctx.arc(320,330,55,0,7);ctx.fill();ctx.fillStyle="#fb7185";ctx.beginPath();ctx.arc(650,330,55,0,7);ctx.fill();ctx.fillStyle="#fff";ctx.font="20px system-ui";ctx.fillText("PLAYER "+player.hp+" HP",210,105);ctx.fillText("RIVAL "+objects[0].hp+" HP",630,105);}
 if(C.mode==="rhythm"){ctx.fillStyle="#315b52";for(let i=0;i<4;i++)ctx.fillRect(300+i*90,0,5,H);ctx.fillStyle="#77c7b0";ctx.fillRect(290,465,380,8);objects.forEach(n=>{ctx.fillStyle="#fbbf24";ctx.beginPath();ctx.arc(n.x,n.y,13,0,7);ctx.fill();});ctx.fillStyle="#fff";ctx.font="18px system-ui";ctx.fillText("HIT LINE",450,450);}
}
function emitProgress(force=false){if(initialising||(!force&&frame-lastProgressFrame<120))return;lastProgressFrame=frame;window.parent.postMessage({type:"NYX_GAME_PROGRESS",payload:{version:1,dimension:"2d",score,health,ended,frame,player:{x:Number(player?.x)||0,y:Number(player?.y)||0},specialistState:{mode:C.mode,player,objects,shots,health,combo,lastBeat,turn,alert,placed,activeMark}}},"*");}
function finish(message){ended=true;status.textContent=message+" · Final score: "+score+" · Restart to play again";emitProgress(true);}
function tick(){
 frame++;if(!ended){
  if(C.mode==="racing"){if(keys.has("ArrowLeft")||keys.has("a"))player.x-=5;if(keys.has("ArrowRight")||keys.has("d"))player.x+=5;if(keys.has("ArrowUp")||keys.has("w"))player.speed=Math.min(10,player.speed+.12);else player.speed=Math.max(2,player.speed-.035);player.x=Math.max(255,Math.min(705,player.x));objects.forEach(o=>{o.y+=o.v+player.speed*.45;if(o.y>H+30){o.y=-rand(100,600);o.x=rand(270,690);score++;}if(Math.abs(o.x-player.x)<26&&Math.abs(o.y-player.y)<35){health--;o.y=-100;if(health<=0)finish("Race over");}});}
  if(C.mode==="puzzle"){if(frame===1){status.textContent="Tap a tile beside the empty square to slide it. Solve the board.";}}
  if(C.mode==="tower-defense"){objects.forEach(o=>{o.x+=o.v;if(o.x>960){o.x=-30;o.y=rand(100,440);health--;if(health<=0)finish("Base overrun");}});placed.forEach(t=>{t.cool=(t.cool||0)+1;const target=objects.find(o=>Math.hypot(o.x-t.x,o.y-t.y)<85);if(target&&t.cool>28){target.hp--;t.cool=0;if(target.hp<=0){objects.splice(objects.indexOf(target),1);score++;}}});if(objects.length===0)objects.push({x:-20,y:rand(100,440),r:15,hp:1,v:1.1+Math.floor(frame/1800)*.15});}
  if(C.mode==="stealth"){const dx=(keys.has("ArrowRight")||keys.has("d")?1:0)-(keys.has("ArrowLeft")||keys.has("a")?1:0),dy=(keys.has("ArrowDown")||keys.has("s")?1:0)-(keys.has("ArrowUp")||keys.has("w")?1:0);player.x+=dx*3;player.y+=dy*3;player.x=Math.max(25,Math.min(900,player.x));player.y=Math.max(35,Math.min(505,player.y));objects.forEach(g=>{g.angle+=.003;const a=Math.atan2(player.y-g.y,player.x-g.x),d=Math.hypot(player.x-g.x,player.y-g.y);if(d<g.range&&Math.abs(Math.atan2(Math.sin(a-g.angle),Math.cos(a-g.angle)))<.48)alert=Math.min(100,alert+.7);});alert=Math.max(0,alert-.12);if(alert>=100)finish("Detected");if(player.x>845&&player.y>220&&player.y<320)finish("Infiltration complete");if(frame%240===0)score++;}
  if(C.mode==="tactical"){if(frame%150===0){turn++;objects.forEach(e=>{if(Math.abs(e.x-player.x)+Math.abs(e.y-player.y)<4){e.hp--;if(e.hp<=0){objects.splice(objects.indexOf(e),1);score++;}}});if(objects.length===0)finish("Mission secured");}}
  if(C.mode==="management"){if(frame%600===0)player.energy=Math.min(12,player.energy+1);}
  if(C.mode==="fighting"&&frame%90===0&&objects[0]?.hp>0){player.hp=Math.max(0,player.hp-(player.guard?3:8));player.guard=false;if(player.hp===0)finish("Duel lost");}
  if(C.mode==="rhythm"){if(frame%42===0)objects.push({x:345+Math.floor(Math.random()*4)*90,y:0,r:13});objects.forEach(n=>n.y+=5);objects=objects.filter(n=>{if(n.y>490){combo=0;return false;}return true;});}
  updateStatus();
 }emitProgress();draw();requestAnimationFrame(tick);
}
function action(e={}){if(ended)return;
 if(C.mode==="puzzle"){const rect=canvas.getBoundingClientRect(),x=Math.floor((e.clientX-rect.left)/rect.width*960),y=Math.floor((e.clientY-rect.top)/rect.height*540),col=Math.floor((x-240)/120),row=Math.floor((y-30)/120),i=row*4+col,empty=objects.findIndex(t=>t.v===0);if(col<0||col>3||row<0||row>3||i<0||i>15)return;if(Math.abs(i%4-empty%4)+Math.abs(Math.floor(i/4)-Math.floor(empty/4))===1){[objects[i],objects[empty]]=[objects[empty],objects[i]];score++;if(objects.every((t,j)=>t.v===(j===15?0:j+1)))finish("Puzzle solved");}}
 if(C.mode==="tower-defense"){const rect=canvas.getBoundingClientRect(),x=(e.clientX-rect.left)/rect.width*960,y=(e.clientY-rect.top)/rect.height*540;if(y>45&&y<495)placed.push({x,y,cool:0});}
 if(C.mode==="tactical"){const dirs=[[1,0],[-1,0],[0,1],[0,-1]],d=dirs[turn%4];player.x=Math.max(0,Math.min(7,player.x+d[0]));player.y=Math.max(0,Math.min(4,player.y+d[1]));}
 if(C.mode==="management"){const cmd=e.target?.dataset?.cmd;if(cmd==="plant"&&player.coins>=2&&player.energy>=1){player.coins-=2;player.energy--;player.crops++;}else if(cmd==="harvest"&&player.crops>0){player.coins+=player.crops*3;score+=player.crops;player.crops=0;}else if(cmd==="build"&&player.coins>=8){player.coins-=8;player.buildings++;}else if(cmd==="rest"){player.energy=Math.min(12,player.energy+3);}}
 if(C.mode==="board"){const rect=canvas.getBoundingClientRect(),x=Math.floor((e.clientX-rect.left)/rect.width*960),y=Math.floor((e.clientY-rect.top)/rect.height*540),col=Math.floor((x-300)/120),row=Math.floor((y-90)/120),i=row*3+col;if(col<0||col>2||row<0||row>2||i<0||i>8||objects[i])return;objects[i]=activeMark;if(win(activeMark)){score++;finish(activeMark==="X"?"You won the board game · Player 1":"Player 2 won the board game");}else if(objects.every(Boolean)){finish("Board game draw");}else if(C.localPlayers>=2){activeMark=activeMark==="X"?"O":"X";}else{const empty=objects.map((v,j)=>v?null:j).filter(v=>v!==null);objects[empty[Math.floor(Math.random()*empty.length)]]="O";if(win("O"))finish("Rival won");}}
 if(C.mode==="fighting"){const cmd=e.target?.dataset?.cmd;if(cmd==="guard"){player.guard=true;}else if(cmd==="attack"){objects[0].hp=Math.max(0,objects[0].hp-(objects[0].guard?5:14));objects[0].guard=false;if(objects[0].hp===0){score=1;finish("Duel won");}}else if(cmd==="dodge"){player.hp=Math.min(100,player.hp+3);}}
 if(C.mode==="rhythm"){const nearest=objects.reduce((best,n)=>!best||Math.abs(n.y-465)<Math.abs(best.y-465)?n:best,null);if(nearest&&Math.abs(nearest.y-465)<35){objects.splice(objects.indexOf(nearest),1);score+=10;combo++;}else combo=0;}
 updateStatus();draw();emitProgress(true);
}
window.addEventListener("message",e=>{if(e.source!==window.parent||!e.data)return;const m=e.data;if(m.type!=="NYX_GAME_RESTORE_PROGRESS")return;const p=m.payload,s=p?.specialistState;if(p?.version!==1||p.dimension!=="2d"||s?.mode!==C.mode)return;if(s.player&&typeof s.player==="object")player={...player,...s.player};if(Array.isArray(s.objects))objects=s.objects.slice(0,200);if(Array.isArray(s.shots))shots=s.shots.slice(0,200);if(Array.isArray(s.placed))placed=s.placed.slice(0,200);health=Math.max(0,Math.min(100000,Number(s.health)||0));combo=Math.max(0,Number(s.combo)||0);lastBeat=Number.isFinite(Number(s.lastBeat))?Number(s.lastBeat):-999;turn=Math.max(0,Number(s.turn)||0);alert=Math.max(0,Math.min(100,Number(s.alert)||0));activeMark=s.activeMark==="O"?"O":"X";score=Math.max(0,Number(p.score)||0);frame=Math.max(0,Number(p.frame)||0);ended=p.ended===true;lastProgressFrame=frame;if(ended)status.textContent="Restored · Completed · Score: "+score;else updateStatus();draw();emitProgress(true);});
canvas.addEventListener("pointerdown",action);window.addEventListener("keydown",e=>{if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"," "].includes(e.key))e.preventDefault();keys.add(e.key);if(e.key===" "||e.key==="Enter")action(e);});window.addEventListener("keyup",e=>keys.delete(e.key));
if(C.mode==="tower-defense")button("Place tower",()=>{placed.push({x:rand(300,650),y:rand(80,460),cool:0});});
if(C.mode==="rhythm")button("HIT / TAP",action);
if(C.mode==="tactical")button("Move / End turn",action);
if(C.mode==="puzzle")button("Shuffle",reset);
if(C.mode==="management"){button("Plant crop",()=>action({target:{dataset:{cmd:"plant"}}}),"plant");button("Harvest",()=>action({target:{dataset:{cmd:"harvest"}}}),"harvest");button("Build",()=>action({target:{dataset:{cmd:"build"}}}),"build");button("Rest",()=>action({target:{dataset:{cmd:"rest"}}}),"rest");}
if(C.mode==="fighting"){button("Attack",()=>action({target:{dataset:{cmd:"attack"}}}),"attack");button("Guard",()=>action({target:{dataset:{cmd:"guard"}}}),"guard");button("Dodge",()=>action({target:{dataset:{cmd:"dodge"}}}),"dodge");}
if(C.mode==="racing"){button("LEFT",()=>player.x=Math.max(255,player.x-35));button("RIGHT",()=>player.x=Math.min(705,player.x+35));}
if(C.mode==="stealth"){button("UP",()=>player.y-=35);button("DOWN",()=>player.y+=35);button("LEFT",()=>player.x-=35);button("RIGHT",()=>player.x+=35);}
document.getElementById("restart").addEventListener("click",reset);reset();initialising=false;requestAnimationFrame(tick);
})();
</script></body></html>`;
}
