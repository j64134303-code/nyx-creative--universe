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
  { id: "rhythm", label: "Rhythm & music", genreFamilies: ["rhythm", "rhythm-action", "dance", "karaoke"] }
]);

export const SPECIALIZED_GAME_MODE_IDS = Object.freeze(SPECIALIZED_GAME_MODES.map(mode => mode.id));

const clean = (value, max = 100) => String(value ?? "").replace(/[<>\u0000-\u001f]/g, "").trim().slice(0, max);
const escapeHtml = value => clean(value, 300).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function createSpecializedGameHtml({ title = "NYX Game", mode = "puzzle", instructions = "" } = {}) {
  if (!SPECIALIZED_GAME_MODE_IDS.includes(mode)) throw new Error("Unsupported specialized game mode: " + mode);
  const config = {
    title: escapeHtml(title) || "NYX Game",
    mode,
    instructions: escapeHtml(instructions) || "Use the on-screen controls or keyboard. Restart any time."
  };
  const json = JSON.stringify(config).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${config.title}</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:#0b0712;color:#f5eafa;font:15px system-ui;display:grid;place-items:center;padding:16px}
main{width:min(100%,760px);text-align:center}h1{margin:0 0 6px;font-size:clamp(22px,5vw,36px)}p{color:#c4b4d1;margin:0 0 12px}
canvas{width:100%;aspect-ratio:16/9;background:#171021;border:1px solid #654a7d;border-radius:14px;display:block;touch-action:none}
#status{font-weight:700;min-height:28px;margin:10px}button{background:#30203e;color:#fff;border:1px solid #80619b;border-radius:9px;padding:11px 15px;margin:4px;min-height:44px;font-size:15px}
.controls{display:flex;flex-wrap:wrap;justify-content:center;gap:4px}
</style></head><body><main><h1>${config.title}</h1><p>${config.instructions}</p><canvas id="game" width="960" height="540" aria-label="Playable ${mode} game"></canvas><div id="status" role="status"></div><div class="controls" id="controls"></div><button id="restart">Restart</button></main>
<script>
(()=> {
const C=${json}, canvas=document.getElementById("game"), ctx=canvas.getContext("2d"), status=document.getElementById("status"), controls=document.getElementById("controls");
const W=canvas.width,H=canvas.height, keys=new Set(); let frame=0,score=0,ended=false,player,objects=[],shots=[],health=3,combo=0,lastBeat=-999,turn=0,alert=0,placed=[];
const button=(label,fn)=>{const b=document.createElement("button");b.textContent=label;b.addEventListener("click",fn);controls.appendChild(b);return b;};
const rand=(a,b)=>a+Math.random()*(b-a), hit=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)<(a.r||12)+(b.r||12);
function reset(){
 frame=0;score=0;ended=false;health=3;combo=0;turn=0;alert=0;shots=[];placed=[];objects=[];
 player={x:120,y:270,r:17,vx:0,vy:0};
 if(C.mode==="racing"){player.x=480;player.y=440;player.angle=-Math.PI/2;player.speed=0;objects=Array.from({length:9},()=>({x:rand(270,690),y:rand(-900,100),r:15,v:rand(2,5)}));}
 if(C.mode==="puzzle"){player={x:0,y:0,r:0};objects=Array.from({length:15},(_,i)=>({v:i+1}));objects.push({v:0});for(let i=objects.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[objects[i],objects[j]]=[objects[j],objects[i]];}}
 if(C.mode==="tower-defense"){objects=Array.from({length:5},(_,i)=>({x:-25-i*125,y:115+(i%2)*240,r:15,hp:1,v:1.1}));}
 if(C.mode==="stealth"){player={x:70,y:270,r:13};objects=[{x:270,y:140,r:18,range:155,angle:0},{x:500,y:390,r:18,range:175,angle:Math.PI},{x:740,y:170,r:18,range:145,angle:Math.PI/2}];}
 if(C.mode==="tactical"){player={x:1,y:4,r:18};objects=[{x:6,y:1,r:18,hp:2},{x:6,y:3,r:18,hp:2},{x:4,y:0,r:18,hp:1}];}
 if(C.mode==="rhythm"){player={x:480,y:470,r:20};objects=[];}
 updateStatus();draw();
}
function updateStatus(){if(C.mode==="racing")status.textContent="Laps: "+Math.floor(score/5)+" · Passed cars: "+score+" · Speed: "+Math.round(player.speed||0);else if(C.mode==="puzzle")status.textContent="Moves: "+score+" · Arrange tiles from 1 to 15";else if(C.mode==="tower-defense")status.textContent="Wave: "+(1+Math.floor(frame/1800))+" · Escaped: "+(3-health)+" · Defeated: "+score;else if(C.mode==="stealth")status.textContent="Evidence: "+score+" · Detection: "+Math.round(alert)+"%";else if(C.mode==="tactical")status.textContent="Turn: "+(turn+1)+" · Enemy units: "+objects.length+" · Captures: "+score;else status.textContent="Score: "+score+" · Combo: "+combo+" · Hit SPACE / TAP on the beat";}
function draw(){
 ctx.clearRect(0,0,W,H);ctx.fillStyle="#1b1325";ctx.fillRect(0,0,W,H);
 if(C.mode==="racing"){ctx.fillStyle="#34303a";ctx.fillRect(235,0,490,H);ctx.strokeStyle="#f5e7a0";ctx.setLineDash([30,24]);ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(480,0);ctx.lineTo(480,H);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle="#a78bfa";ctx.save();ctx.translate(player.x,player.y);ctx.rotate(player.angle);ctx.fillRect(-14,-24,28,48);ctx.restore();ctx.fillStyle="#f87171";objects.forEach(o=>ctx.fillRect(o.x-12,o.y-20,24,40));}
 if(C.mode==="puzzle"){for(let i=0;i<16;i++){const x=240+(i%4)*120,y=30+Math.floor(i/4)*120,v=objects[i]?.v||0;ctx.fillStyle=v?"#654783":"#241a2d";ctx.fillRect(x+4,y+4,108,108);if(v){ctx.fillStyle="#fff";ctx.font="bold 36px system-ui";ctx.textAlign="center";ctx.fillText(v,x+58,y+69);}}}
 if(C.mode==="tower-defense"){ctx.strokeStyle="#8d6b43";ctx.lineWidth=22;ctx.beginPath();ctx.moveTo(0,270);ctx.lineTo(960,270);ctx.stroke();objects.forEach(o=>{ctx.fillStyle="#fb7185";ctx.beginPath();ctx.arc(o.x,o.y,o.r,0,7);ctx.fill();});placed.forEach(t=>{ctx.fillStyle="#a78bfa";ctx.fillRect(t.x-15,t.y-15,30,30);ctx.strokeStyle="#a78bfa";ctx.beginPath();ctx.arc(t.x,t.y,85,0,7);ctx.stroke();});}
 if(C.mode==="stealth"){ctx.fillStyle="#2d2540";ctx.fillRect(0,0,W,H);ctx.fillStyle="#4b3c5b";ctx.fillRect(0,0,960,24);ctx.fillRect(0,516,960,24);objects.forEach(g=>{ctx.fillStyle="rgba(248,113,113,.14)";ctx.beginPath();ctx.moveTo(g.x,g.y);ctx.arc(g.x,g.y,g.range,g.angle-.48,g.angle+.48);ctx.closePath();ctx.fill();ctx.fillStyle="#fb7185";ctx.beginPath();ctx.arc(g.x,g.y,15,0,7);ctx.fill();});ctx.fillStyle="#a78bfa";ctx.beginPath();ctx.arc(player.x,player.y,player.r,0,7);ctx.fill();ctx.fillStyle="#fbbf24";ctx.fillRect(860,235,35,70);}
 if(C.mode==="tactical"){for(let y=0;y<5;y++)for(let x=0;x<8;x++){ctx.fillStyle=(x+y)%2?"#30243b":"#3a2b47";ctx.fillRect(150+x*82,60+y*82,78,78);}ctx.fillStyle="#a78bfa";ctx.fillRect(150+player.x*82+17,60+player.y*82+17,44,44);objects.forEach(o=>{ctx.fillStyle="#fb7185";ctx.fillRect(150+o.x*82+17,60+o.y*82+17,44,44);});}
 if(C.mode==="rhythm"){ctx.fillStyle="#30243b";for(let i=0;i<4;i++)ctx.fillRect(300+i*90,0,5,H);ctx.fillStyle="#a78bfa";ctx.fillRect(290,465,380,8);objects.forEach(n=>{ctx.fillStyle="#fbbf24";ctx.beginPath();ctx.arc(n.x,n.y,13,0,7);ctx.fill();});ctx.fillStyle="#fff";ctx.font="18px system-ui";ctx.fillText("HIT LINE",450,450);}
}
function finish(message){ended=true;status.textContent=message+" · Final score: "+score+" · Restart to play again";}
function tick(){
 frame++;if(!ended){
  if(C.mode==="racing"){if(keys.has("ArrowLeft")||keys.has("a"))player.x-=5;if(keys.has("ArrowRight")||keys.has("d"))player.x+=5;if(keys.has("ArrowUp")||keys.has("w"))player.speed=Math.min(10,player.speed+.12);else player.speed=Math.max(2,player.speed-.035);player.x=Math.max(255,Math.min(705,player.x));objects.forEach(o=>{o.y+=o.v+player.speed*.45;if(o.y>H+30){o.y=-rand(100,600);o.x=rand(270,690);score++;}if(Math.abs(o.x-player.x)<26&&Math.abs(o.y-player.y)<35){health--;o.y=-100;if(health<=0)finish("Race over");}});}
  if(C.mode==="puzzle"){if(frame===1){status.textContent="Tap a tile beside the empty square to slide it. Solve the board.";}}
  if(C.mode==="tower-defense"){objects.forEach(o=>{o.x+=o.v;if(o.x>960){o.x=-30;o.y=rand(100,440);health--;if(health<=0)finish("Base overrun");}});placed.forEach(t=>{t.cool=(t.cool||0)+1;const target=objects.find(o=>Math.hypot(o.x-t.x,o.y-t.y)<85);if(target&&t.cool>28){target.hp--;t.cool=0;if(target.hp<=0){objects.splice(objects.indexOf(target),1);score++;}}});if(objects.length===0)objects.push({x:-20,y:rand(100,440),r:15,hp:1,v:1.1+Math.floor(frame/1800)*.15});}
  if(C.mode==="stealth"){const dx=(keys.has("ArrowRight")||keys.has("d")?1:0)-(keys.has("ArrowLeft")||keys.has("a")?1:0),dy=(keys.has("ArrowDown")||keys.has("s")?1:0)-(keys.has("ArrowUp")||keys.has("w")?1:0);player.x+=dx*3;player.y+=dy*3;player.x=Math.max(25,Math.min(900,player.x));player.y=Math.max(35,Math.min(505,player.y));objects.forEach(g=>{g.angle+=.003;const a=Math.atan2(player.y-g.y,player.x-g.x),d=Math.hypot(player.x-g.x,player.y-g.y);if(d<g.range&&Math.abs(Math.atan2(Math.sin(a-g.angle),Math.cos(a-g.angle)))<.48)alert=Math.min(100,alert+.7);});alert=Math.max(0,alert-.12);if(alert>=100)finish("Detected");if(player.x>845&&player.y>220&&player.y<320)finish("Infiltration complete");if(frame%240===0)score++;}
  if(C.mode==="tactical"){if(frame%150===0){turn++;objects.forEach(e=>{if(Math.abs(e.x-player.x)+Math.abs(e.y-player.y)<4){e.hp--;if(e.hp<=0){objects.splice(objects.indexOf(e),1);score++;}}});if(objects.length===0)finish("Mission secured");}}
  if(C.mode==="rhythm"){if(frame%42===0)objects.push({x:345+Math.floor(Math.random()*4)*90,y:0,r:13});objects.forEach(n=>n.y+=5);objects=objects.filter(n=>{if(n.y>490){combo=0;return false;}return true;});}
  updateStatus();
 }draw();requestAnimationFrame(tick);
}
function action(){if(ended)return;
 if(C.mode==="puzzle"){const rect=canvas.getBoundingClientRect(),x=Math.floor((event.clientX-rect.left)/rect.width*960),y=Math.floor((event.clientY-rect.top)/rect.height*540),col=Math.floor((x-240)/120),row=Math.floor((y-30)/120),i=row*4+col,empty=objects.findIndex(t=>t.v===0);if(col<0||col>3||row<0||row>3||i<0||i>15)return;if(Math.abs(i%4-empty%4)+Math.abs(Math.floor(i/4)-Math.floor(empty/4))===1){[objects[i],objects[empty]]=[objects[empty],objects[i]];score++;if(objects.every((t,j)=>t.v===(j===15?0:j+1)))finish("Puzzle solved");}}
 if(C.mode==="tower-defense"){const rect=canvas.getBoundingClientRect(),x=(event.clientX-rect.left)/rect.width*960,y=(event.clientY-rect.top)/rect.height*540;if(y>45&&y<495)placed.push({x,y,cool:0});}
 if(C.mode==="tactical"){const dirs=[[1,0],[-1,0],[0,1],[0,-1]],d=dirs[turn%4];player.x=Math.max(0,Math.min(7,player.x+d[0]));player.y=Math.max(0,Math.min(4,player.y+d[1]));}
 if(C.mode==="rhythm"){const nearest=objects.reduce((best,n)=>!best||Math.abs(n.y-465)<Math.abs(best.y-465)?n:best,null);if(nearest&&Math.abs(nearest.y-465)<35){objects.splice(objects.indexOf(nearest),1);score+=10;combo++;}else combo=0;}
 updateStatus();draw();
}
canvas.addEventListener("pointerdown",action);window.addEventListener("keydown",e=>{if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"," "].includes(e.key))e.preventDefault();keys.add(e.key);if(e.key===" "||e.key==="Enter")action();});window.addEventListener("keyup",e=>keys.delete(e.key));
if(C.mode==="tower-defense")button("Place tower",()=>{placed.push({x:rand(300,650),y:rand(80,460),cool:0});});
if(C.mode==="rhythm")button("HIT / TAP",action);
if(C.mode==="tactical")button("Move / End turn",action);
if(C.mode==="puzzle")button("Shuffle",reset);
if(C.mode==="racing"){button("←",()=>player.x=Math.max(255,player.x-35));button("→",()=>player.x=Math.min(705,player.x+35));}
if(C.mode==="stealth"){button("↑",()=>player.y-=35);button("↓",()=>player.y+=35);button("←",()=>player.x-=35);button("→",()=>player.x+=35);}
document.getElementById("restart").addEventListener("click",reset);reset();requestAnimationFrame(tick);
})();
</script></body></html>`;
}
