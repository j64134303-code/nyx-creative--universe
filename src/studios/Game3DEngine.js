import { buildGameRuntimeScript } from "./GameRuntimeSystems.js";
import { createGameSceneBlueprint } from "./GameSceneBuilder.js";

function cleanText(value, max = 160) {
  return String(value || "").replace(/[<>]/g, "").trim().slice(0, max);
}

export function createGame3DHtml({
  title = "NYX 3D Adventure",
  instructions = "Explore the 3D world. Move with WASD or the arrow keys, collect the glowing objective and avoid hazards.",
  playerColor = "#a78bfa",
  goalColor = "#fbbf24",
  difficulty = "normal",
  scene = {}
} = {}) {
  const config = {
    title: cleanText(title) || "NYX 3D Adventure",
    instructions: cleanText(instructions, 500),
    playerColor: /^#[0-9a-f]{6}$/i.test(playerColor) ? playerColor : "#a78bfa",
    goalColor: /^#[0-9a-f]{6}$/i.test(goalColor) ? goalColor : "#fbbf24",
    difficulty: ["easy", "normal", "hard"].includes(difficulty) ? difficulty : "normal",
    scene: createGameSceneBlueprint(scene)
  };
  const json = JSON.stringify(config).replace(/</g, "\\u003c");
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + config.title + "</title>",
    "<style>*{box-sizing:border-box}body{margin:0;background:#090711;color:#f5eafa;font:15px system-ui;display:grid;min-height:100vh;place-items:center;padding:16px}main{width:min(100%,900px);text-align:center}h1{margin:0 0 6px;font-size:clamp(22px,5vw,36px)}p{color:#bcaacb;margin:0 0 12px}canvas{display:block;width:100%;aspect-ratio:16/9;background:#101522;border:1px solid #63477a;border-radius:14px;touch-action:none}#status{font-weight:700;margin:10px}button{border:1px solid #73558c;background:#281b37;color:white;border-radius:10px;padding:12px;min-height:44px;font-size:16px}.controls{display:grid;grid-template-columns:repeat(3,58px);gap:6px;justify-content:center;margin:12px auto}button:active{background:#65408b}</style></head><body><main>",
    "<h1>" + config.title + "</h1><p>" + config.instructions + '</p><canvas id="world" width="960" height="540" aria-label="Playable 3D game prototype"></canvas><div id="status" role="status">Explore the world · Objectives: 0</div>',
    '<div class="controls"><span></span><button data-key="ArrowUp">↑</button><span></span><button data-key="ArrowLeft">←</button><button data-key="ArrowDown">↓</button><button data-key="ArrowRight">→</button></div><button data-key=" ">Jump</button> <button id="restart">Restart</button><p>Drag the world to orbit the camera · Scroll to zoom · WASD/arrow keys to move · Space to jump.</p></main>',
    "<script>",
    buildGameRuntimeScript(),
    "(()=>{",
    "const C=" + json + ",canvas=document.getElementById('world'),status=document.getElementById('status'),gl=canvas.getContext('webgl',{antialias:true});let runtime=createGameRuntime({spec:{brief:C.instructions},seed:C.title,worldRadius:64});",
    "if(!gl){status.textContent='WebGL is not available in this browser. Open this game on a browser with WebGL support.';return;}",
    "const vertex='attribute vec3 aPosition;uniform mat4 uMVP;void main(){gl_Position=uMVP*vec4(aPosition,1.0);}',fragment='precision mediump float;uniform vec4 uColor;void main(){gl_FragColor=uColor;}';",
    "function shader(type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));return s;}",
    "const program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,vertex));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program));gl.useProgram(program);",
    "const cube=new Float32Array([-1,-1,1,1,-1,1,1,1,1,-1,-1,1,1,1,1,-1,1,1,-1,-1,-1,-1,1,-1,1,1,-1,-1,-1,-1,1,1,-1,1,-1,-1,-1,-1,-1,-1,-1,1,-1,1,1,-1,-1,-1,-1,1,1,-1,1,-1,1,-1,-1,1,1,-1,1,1,1,1,-1,-1,1,1,1,1,-1,1,-1,1,-1,-1,1,1,1,1,1,-1,1,-1,1,1,1,1,1,-1,-1,-1,-1,1,-1,-1,1,-1,1,-1,-1,-1,1,-1,1,-1,-1,1]);",
    "const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,cube,gl.STATIC_DRAW);const position=gl.getAttribLocation(program,'aPosition');gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,3,gl.FLOAT,false,0,0);const mvpLoc=gl.getUniformLocation(program,'uMVP'),colorLoc=gl.getUniformLocation(program,'uColor');",
    "const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm=a=>{const n=Math.hypot(...a)||1;return a.map(v=>v/n);};",
    "function perspective(fovy,aspect,near,far){const f=1/Math.tan(fovy/2),nf=1/(near-far);return [f/aspect,0,0,0,0,f,0,0,0,0,(far+near)*nf,-1,0,0,2*far*near*nf,0];}",
    "function lookAt(eye,center,up){const z=norm(sub(eye,center)),x=norm(cross(up,z)),y=cross(z,x);return [x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1];}",
    "function multiply(a,b){const o=new Array(16);for(let col=0;col<4;col++)for(let row=0;row<4;row++){let v=0;for(let k=0;k<4;k++)v+=a[k*4+row]*b[col*4+k];o[col*4+row]=v;}return o;}",
    "function model(x,y,z,sx,sy,sz){return [sx,0,0,0,0,sy,0,0,0,0,sz,0,x,y,z,1];}",
    "const hex=h=>[parseInt(h.slice(1,3),16)/255,parseInt(h.slice(3,5),16)/255,parseInt(h.slice(5,7),16)/255,1];",
    "function drawBox(pv,x,y,z,sx,sy,sz,color){gl.uniformMatrix4fv(mvpLoc,false,new Float32Array(multiply(pv,model(x,y,z,sx,sy,sz))));gl.uniform4fv(colorLoc,new Float32Array(color));gl.drawArrays(gl.TRIANGLES,0,36);}",
    "function drawSceneObject(pv,o){const c=hex(o.color),x=o.x,y=o.y,z=o.z,sx=o.scaleX,sy=o.scaleY,sz=o.scaleZ;if(o.type==='tree'){drawBox(pv,x,y+sy*.55,z,sx*.22,sy*.55,sz*.22,[.34,.2,.11,1]);drawBox(pv,x,y+sy*1.35,z,sx,sy*.8,sz,c);}else if(o.type==='lamp'){drawBox(pv,x,y+sy*.55,z,sx*.12,sy*.55,sz*.12,[.4,.4,.48,1]);drawBox(pv,x,y+sy*1.15,z,sx*.3,sy*.3,sz*.3,[1,.82,.38,1]);}else if(o.type==='building'){drawBox(pv,x,y+sy*.5,z,sx,sy*.5,sz,c);drawBox(pv,x,y+sy*1.1,z,sx*1.12,sy*.12,sz*1.12,[c[0]*.72,c[1]*.72,c[2]*.72,1]);}else if(o.type==='crystal'||o.type==='collectible'){drawBox(pv,x,y+sy*.65,z,sx*.45,sy*.65,sz*.45,c);drawBox(pv,x,y+sy*1.32,z,sx*.22,sy*.22,sz*.22,[Math.min(1,c[0]+.25),Math.min(1,c[1]+.25),Math.min(1,c[2]+.25),1]);}else drawBox(pv,x,y+sy*.5,z,sx,sy*.5,sz,c);}",
    "const keys=new Set(),remotePlayers=new Map(),factor=C.difficulty==='easy'?0.75:C.difficulty==='hard'?1.4:1;let player,goal,hazards,score,health,ended,frame,cameraYaw=0,cameraPitch=.42,cameraDistance=10,playerVelocityY=0,onGround=true,pointerDown=false,lastPointerX=0,lastPointerY=0;",
    "const terrainCache=new Map(),terrainPalette={plains:[0.19,0.34,0.19,1],forest:[0.08,0.24,0.13,1],highlands:[0.35,0.36,0.39,1],wetlands:[0.1,0.28,0.3,1],desert:[0.58,0.43,0.23,1],snowfield:[0.68,0.78,0.86,1],volcanic:[0.29,0.12,0.1,1],alien:[0.22,0.16,0.34,1]};const biomeColor=terrainPalette[C.scene.biome]||terrainPalette.plains,lightingTint=C.scene.lighting==='night'?[.48,.56,.82]:C.scene.lighting==='sunset'?[1,.68,.48]:C.scene.lighting==='storm'?[.58,.63,.7]:[1,1,1];",
    "function getTerrainCell(x,z){const id=x+':'+z;if(!terrainCache.has(id))terrainCache.set(id,runtime.generateWorldCell({x,z}));return terrainCache.get(id);}",
    "function reset(){runtime=createGameRuntime({spec:{brief:C.instructions,capabilities:{threeDimensional:true,physics3D:true}},seed:C.title,worldRadius:64});runtime.addQuest({id:'collect-signals',title:'Find the signals',objective:'Collect 3 glowing objectives',reward:{experience:50,items:{'signal-shard':1}}});player={x:0,y:0,z:0};goal={x:0,z:-18};hazards=Array.from({length:7},(_,i)=>({x:Math.sin(i*2.4)*8,z:-6-i*5,size:0.8+((i%3)*0.18)}));hazards.forEach((h,i)=>runtime.spawnNpc({id:'hazard-'+i,x:h.x,z:h.z,behaviour:'aggressive',alertRadius:80,health:100}));score=0;health=100;ended=false;frame=0;status.textContent='Health: 100 · Objectives: 0';}",
    "function resize(){const d=Math.min(window.devicePixelRatio||1,2),w=Math.floor(canvas.clientWidth*d),h=Math.floor(canvas.clientWidth*9/16*d);if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h);}}",
    "function render(){resize();gl.enable(gl.DEPTH_TEST);gl.clearColor(0.035,0.045,0.075,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);const projection=perspective(Math.PI/3,canvas.width/canvas.height,0.1,180),horizontal=Math.cos(cameraPitch)*cameraDistance,eye=[player.x+Math.sin(cameraYaw)*horizontal,Math.max(1.8,2.5+Math.sin(cameraPitch)*cameraDistance),player.z+Math.cos(cameraYaw)*horizontal],view=lookAt(eye,[player.x,0.7,player.z],[0,1,0]),pv=multiply(projection,view);",
    "const cx=Math.floor(player.x/2),cz=Math.floor(player.z/2);for(let z=cz-3;z<=cz+3;z++)for(let x=cx-3;x<=cx+3;x++){const cell=getTerrainCell(x,z),rawColor=C.scene.biome==='plains'||C.scene.biome==='forest'?(terrainPalette[cell.biome]||biomeColor):biomeColor,color=rawColor.map((v,i)=>i===3?v:v*lightingTint[i]),height=Math.max(-.2,Math.min(.2,cell.elevation*.02));drawBox(pv,x*2,height-.2,z*2,1,.18,1,color);if(cell.pointOfInterest)drawBox(pv,x*2,height+.08,z*2,.24,.28,.24,[.95,.72,.24,1]);if(cell.resource&&((x*7+z*11)%5===0))drawBox(pv,x*2+.42,height+.22,z*2+.35,.12,.24,.12,[.35,.78,.88,1]);}for(const object of C.scene.objects)drawSceneObject(pv,object);",
    "for(let i=-2;i<=2;i++){drawBox(pv,player.x+i*5,-.02,player.z-15,.035,.02,30,[.24,.29,.36,1]);drawBox(pv,player.x-15,-.02,player.z+i*5,30,.02,.035,[.24,.29,.36,1]);}for(const h of hazards)drawBox(pv,h.x,h.size/2,h.z,h.size,h.size,h.size,[0.82,0.22,0.34,1]);drawBox(pv,goal.x,0.85,goal.z,0.55,0.85,0.55,hex(C.goalColor));drawBox(pv,player.x,0.75+player.y,player.z,0.55,0.75,0.55,hex(C.playerColor));for(const [id,p] of remotePlayers)drawBox(pv,p.x,.7,p.z,.48,.7,.48,[.28,.78,.94,1]);",
    "}",
    "function tick(){frame++;if(!ended){let dx=0,dz=0;if(keys.has('ArrowLeft')||keys.has('a')||keys.has('A'))dx--;if(keys.has('ArrowRight')||keys.has('d')||keys.has('D'))dx++;if(keys.has('ArrowUp')||keys.has('w')||keys.has('W'))dz--;if(keys.has('ArrowDown')||keys.has('s')||keys.has('S'))dz++;const speed=0.17*factor,worldDx=(dx*Math.cos(cameraYaw)-dz*Math.sin(cameraYaw))*speed,worldDz=(dx*Math.sin(cameraYaw)+dz*Math.cos(cameraYaw))*speed;runtime.movePlayer(worldDx,worldDz);if(keys.has(' ')&&onGround){playerVelocityY=.19;onGround=false;}playerVelocityY-=C.scene.gravity/1100;player.y+=playerVelocityY;if(player.y<=0){player.y=0;playerVelocityY=0;onGround=true;}const playerState=runtime.snapshot().player;player.x=playerState.x;player.z=playerState.z;for(const [id,p] of remotePlayers){const k=p.keys||[];let rx=0,rz=0;if(k.some(v=>v==='ArrowLeft'||v==='a'||v==='A'))rx--;if(k.some(v=>v==='ArrowRight'||v==='d'||v==='D'))rx++;if(k.some(v=>v==='ArrowUp'||v==='w'||v==='W'))rz--;if(k.some(v=>v==='ArrowDown'||v==='s'||v==='S'))rz++;p.x+=rx*.15;p.z+=rz*.15;}",
    "if(Math.hypot(player.x-goal.x,player.z-goal.z)<1.25){score++;runtime.collect('signal-shard',1);if(score===3)runtime.completeQuest('collect-signals');goal.x=Math.sin(score*1.7)*12;goal.z=Math.max(-34,player.z-12-(score%4)*2);if(score%3===0){const h={x:Math.sin(score)*14,z:player.z-18,size:1};hazards.push(h);runtime.spawnNpc({id:'hazard-'+(hazards.length-1),x:h.x,z:h.z,behaviour:'aggressive',alertRadius:80,health:100});}}",
    "runtime.tick(1);const runtimeState=runtime.snapshot();for(let i=0;i<hazards.length;i++){const h=hazards[i],npc=runtimeState.npcs['hazard-'+i];if(npc){h.x=npc.x;h.z=npc.z;}const d=Math.hypot(player.x-h.x,player.z-h.z);if(d<1.1&&frame%35===0)runtime.damagePlayer(10);}health=runtime.snapshot().player.health;",
    "if(health<=0){ended=true;status.textContent='Game over · Objectives: '+score+' · Press Restart';}else status.textContent='Health: '+health+' · Objectives: '+score+' · Quest: '+(runtimeState.quests['collect-signals']?.status||'active')+' · 3D exploration prototype';}",
    "render();requestAnimationFrame(tick);}",
    "window.addEventListener('keydown',e=>{if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key))e.preventDefault();keys.add(e.key);parent.postMessage({type:'NYX_GAME_LOCAL_INPUT',key:e.key,pressed:true},'*');});window.addEventListener('keyup',e=>{keys.delete(e.key);parent.postMessage({type:'NYX_GAME_LOCAL_INPUT',key:e.key,pressed:false},'*');});canvas.addEventListener('pointerdown',e=>{pointerDown=true;lastPointerX=e.clientX;lastPointerY=e.clientY;canvas.setPointerCapture?.(e.pointerId);});canvas.addEventListener('pointermove',e=>{if(!pointerDown)return;cameraYaw-=(e.clientX-lastPointerX)*.008;cameraPitch=Math.max(.12,Math.min(1.05,cameraPitch+(e.clientY-lastPointerY)*.004));lastPointerX=e.clientX;lastPointerY=e.clientY;});canvas.addEventListener('pointerup',()=>pointerDown=false);canvas.addEventListener('pointercancel',()=>pointerDown=false);canvas.addEventListener('wheel',e=>{cameraDistance=Math.max(5,Math.min(20,cameraDistance+e.deltaY*.01));},{passive:true});window.addEventListener('message',e=>{const m=e.data||{};if(m.type==='NYX_GAME_REMOTE_INPUT'){const packet=m.payload?.packet||m.payload||{},id=packet.playerId||packet.userId;if(id){const p=remotePlayers.get(id)||{x:player.x+2,z:player.z+2,keys:[]};p.keys=packet.input?.keys||packet.input?.input?.keys||[];remotePlayers.set(id,p);}}if(m.type==='NYX_GAME_REMOTE_LEAVE'&&m.userId)remotePlayers.delete(m.userId);});",
    "document.querySelectorAll('[data-key]').forEach(b=>{const k=b.dataset.key;b.addEventListener('pointerdown',e=>{e.preventDefault();keys.add(k);parent.postMessage({type:'NYX_GAME_LOCAL_INPUT',key:k,pressed:true},'*');});['pointerup','pointerleave','pointercancel'].forEach(n=>b.addEventListener(n,()=>{keys.delete(k);parent.postMessage({type:'NYX_GAME_LOCAL_INPUT',key:k,pressed:false},'*');}));});document.getElementById('restart').onclick=reset;window.addEventListener('resize',resize);reset();tick();",
    "})();",
    "</script></body></html>"
  ].join("\n");
}

export function buildGame3DFile(options) {
  return new Blob([createGame3DHtml(options)], { type: "text/html;charset=utf-8" });
}
