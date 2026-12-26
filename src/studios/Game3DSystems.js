const clamp=(n,min,max)=>Math.max(min,Math.min(max,Number.isFinite(Number(n))?Number(n):min));
const clean=(v,max=96)=>String(v??"").replace(/[\u0000-\u001f<>]/g," ").trim().slice(0,max);
const copy=v=>JSON.parse(JSON.stringify(v));
const TYPES=["mesh","light","camera","audio","spawn","trigger","terrain","water","foliage","particle","vehicle","character","volume"];
export const GAME_3D_SYSTEM_CATALOG=Object.freeze([
 {id:"scene-graph",label:"Hierarchical scene graph and transforms",status:"runtime"},
 {id:"pbr-materials",label:"Physically based material definitions",status:"runtime-data"},
 {id:"mesh-assets",label:"Imported meshes, procedural geometry and LOD",status:"asset-adapter"},
 {id:"skeletal-animation",label:"Skeletal rigs, clips, blending and retargeting",status:"animation-adapter"},
 {id:"physics",label:"Rigid bodies, collision, joints and vehicles",status:"runtime-foundation"},
 {id:"terrain-worlds",label:"Terrain, biomes, foliage and chunk streaming",status:"runtime-foundation"},
 {id:"lighting-shadows",label:"Directional, point, spot lights and shadow profiles",status:"runtime-data"},
 {id:"camera-cinematics",label:"First/third-person cameras, rails and cutscenes",status:"runtime-data"},
 {id:"navigation-ai",label:"Navigation grids, pathfinding and AI perception",status:"runtime"},
 {id:"water-weather",label:"Water, weather, sky and environmental effects",status:"renderer-adapter"},
 {id:"particles-vfx",label:"Particles, destruction and visual effects",status:"runtime-foundation"},
 {id:"spatial-audio",label:"3D positional audio and attenuation",status:"runtime-data"},
 {id:"multiplayer",label:"Replicated entities and authoritative simulation",status:"server-adapter"},
 {id:"vr-ar",label:"VR/AR input, stereo rendering and device support",status:"platform-adapter"},
 {id:"profiling",label:"LOD, frame budgets and memory budgets",status:"runtime"}
]);

export function createGame3DProfile(input={}) {
 const features=Array.isArray(input.features)?[...new Set(input.features.map(v=>clean(v,64)).filter(Boolean))]:[];
 return {
  version:1,
  renderer:["webgl","webgl2","webgpu","engine-adapter"].includes(input.renderer)?input.renderer:"webgl",
  pipeline:["forward","deferred","mobile-forward"].includes(input.pipeline)?input.pipeline:"forward",
  camera:["first-person","third-person","top-down","isometric","side","free","cinematic","vr"].includes(input.camera)?input.camera:"third-person",
  worldType:["level-based","open-world","procedural","persistent","sandbox","simulation"].includes(input.worldType)?input.worldType:"level-based",
  quality:["mobile","balanced","high","ultra","adaptive"].includes(input.quality)?input.quality:"adaptive",
  targetFrameRate:[30,60,90,120,144].includes(Number(input.targetFrameRate))?Number(input.targetFrameRate):60,
  shadows:input.shadows!==false, ambientOcclusion:input.ambientOcclusion===true,
  postProcessing:input.postProcessing!==false, physics:input.physics!==false,
  navigation:input.navigation!==false, worldStreaming:input.worldStreaming!==false&&(input.worldStreaming===true||["open-world","persistent","sandbox","simulation"].includes(input.worldType)),
  features
 };
}

function normalizeTransform(t={}) {
 const vec=(v,def)=>({x:clamp(v?.x??def.x,-1e7,1e7),y:clamp(v?.y??def.y,-1e7,1e7),z:clamp(v?.z??def.z,-1e7,1e7)});
 const scale=vec(t.scale,{x:1,y:1,z:1});
 return {position:vec(t.position,{x:0,y:0,z:0}),rotation:vec(t.rotation,{x:0,y:0,z:0}),scale:{x:clamp(scale.x,.001,1e4),y:clamp(scale.y,.001,1e4),z:clamp(scale.z,.001,1e4)}};
}
function normalizeNode(raw,index) {
 const id=clean(raw?.id||"node-"+index,96);
 const components=raw?.components&&typeof raw.components==="object"?raw.components:{};
 const color=v=>/^#[0-9a-f]{6}$/i.test(v||"")?v:"#a78bfa";
 const material=components.material||{};
 return {
  id,name:clean(raw?.name||id,120),type:TYPES.includes(raw?.type)?raw.type:"mesh",
  parentId:clean(raw?.parentId,96)||null,visible:raw?.visible!==false,active:raw?.active!==false,
  transform:normalizeTransform(raw?.transform),
  components:{
   mesh:components.mesh?{assetId:clean(components.mesh.assetId,240),primitive:["box","sphere","capsule","plane","cylinder","cone","torus","custom"].includes(components.mesh.primitive)?components.mesh.primitive:"box",castShadow:components.mesh.castShadow!==false,receiveShadow:components.mesh.receiveShadow!==false}:null,
   material:components.material?{baseColor:color(material.baseColor),metallic:clamp(material.metallic,0,1),roughness:clamp(material.roughness??.7,.02,1),emissive:color(material.emissive),emissiveIntensity:clamp(material.emissiveIntensity,0,100),alpha:clamp(material.alpha??1,0,1),doubleSided:material.doubleSided===true}:null,
   collider:components.collider?{shape:["box","sphere","capsule","mesh","convex"].includes(components.collider.shape)?components.collider.shape:"box",isTrigger:components.collider.isTrigger===true}:null,
   rigidBody:components.rigidBody?{type:["static","dynamic","kinematic"].includes(components.rigidBody.type)?components.rigidBody.type:"static",mass:clamp(components.rigidBody.mass??1,.001,1e6,1),friction:clamp(components.rigidBody.friction??.5,0,1),restitution:clamp(components.rigidBody.restitution??.05,0,1)}:null,
   light:components.light?{type:["directional","point","spot","area"].includes(components.light.type)?components.light.type:"point",color:color(components.light.color),intensity:clamp(components.light.intensity??1,0,1e5),range:clamp(components.light.range??10,.01,1e6),castShadow:components.light.castShadow===true}:null,
   camera:components.camera?{projection:components.camera.projection==="orthographic"?"orthographic":"perspective",fov:clamp(components.camera.fov??60,1,179),near:clamp(components.camera.near??.1,.001,1e4),far:clamp(components.camera.far??1000,.01,1e8)}:null,
   animation:components.animation?{skeletonId:clean(components.animation.skeletonId,96),clips:Array.isArray(components.animation.clips)?components.animation.clips.map(v=>clean(v,96)).slice(0,100):[]}:null,
   audio:components.audio?{assetId:clean(components.audio.assetId,240),spatial:components.audio.spatial!==false,minDistance:clamp(components.audio.minDistance??1,.01,1e5),maxDistance:clamp(components.audio.maxDistance??30,.02,1e6)}:null
  }
 };
}
export function createGame3DSceneGraph(input={}) {
 const source=Array.isArray(input.nodes)?input.nodes:[];
 const ids=new Set();
 const nodes=source.slice(0,10000).map(normalizeNode).filter(node=>node.id&&!ids.has(node.id)&&ids.add(node.id));
 const known=new Set(nodes.map(n=>n.id));
 for(const node of nodes)if(node.parentId&&!known.has(node.parentId))node.parentId=null;
 return {version:1,name:clean(input.name||"NYX 3D Scene",120),nodes};
}
export function validateGame3DSceneGraph(graph={}) {
 const scene=createGame3DSceneGraph(graph),byId=new Map(scene.nodes.map(n=>[n.id,n])),errors=[];
 for(const node of scene.nodes){
  const seen=new Set([node.id]);let parent=node.parentId;
  while(parent){if(seen.has(parent)){errors.push({id:node.id,reason:"hierarchy-cycle"});break;}seen.add(parent);parent=byId.get(parent)?.parentId||null;}
 }
 return {valid:errors.length===0,errors,nodeCount:scene.nodes.length,scene};
}
export function addGame3DNode(graph,node={}) {
 const scene=createGame3DSceneGraph(graph),id=clean(node.id||node.name||"node-"+(scene.nodes.length+1));
 if(scene.nodes.some(n=>n.id===id))return {ok:false,reason:"duplicate-node-id",scene};
 if(scene.nodes.length>=10000)return {ok:false,reason:"scene-node-budget-exceeded",scene};
 const next=createGame3DSceneGraph({...scene,nodes:[...scene.nodes,{...node,id}]});
 const validation=validateGame3DSceneGraph(next);
 return validation.valid?{ok:true,node:next.nodes.find(n=>n.id===id),scene:next}:{ok:false,reason:"invalid-hierarchy",scene};
}
export function updateGame3DNode(graph,id,patch={}) {
 const scene=createGame3DSceneGraph(graph),nodes=scene.nodes.map(node=>node.id===id?{...node,...patch,id:node.id,transform:patch.transform?{...node.transform,...patch.transform}:node.transform,components:patch.components?{...node.components,...patch.components}:node.components}:node);
 const next=createGame3DSceneGraph({...scene,nodes}),validation=validateGame3DSceneGraph(next);
 return validation.valid?{ok:true,scene:next}:{ok:false,reason:"invalid-hierarchy",scene};
}
export function removeGame3DNode(graph,id,{cascade=true}={}) {
 const scene=createGame3DSceneGraph(graph),remove=new Set([id]);
 if(cascade){let changed=true;while(changed){changed=false;for(const node of scene.nodes)if(node.parentId&&remove.has(node.parentId)&&!remove.has(node.id)){remove.add(node.id);changed=true;}}}
 return {...scene,nodes:scene.nodes.filter(node=>!remove.has(node.id)).map(node=>node.parentId&&remove.has(node.parentId)?{...node,parentId:null}:node)};
}
function rotate(v,r) {
 const x=r.x*Math.PI/180,y=r.y*Math.PI/180,z=r.z*Math.PI/180;
 let a={x:v.x,y:v.y*Math.cos(x)-v.z*Math.sin(x),z:v.y*Math.sin(x)+v.z*Math.cos(x)};
 let b={x:a.x*Math.cos(y)+a.z*Math.sin(y),y:a.y,z:-a.x*Math.sin(y)+a.z*Math.cos(y)};
 return {x:b.x*Math.cos(z)-b.y*Math.sin(z),y:b.x*Math.sin(z)+b.y*Math.cos(z),z:b.z};
}
export function computeGame3DWorldTransforms(graph={}) {
 const scene=createGame3DSceneGraph(graph),byId=new Map(scene.nodes.map(n=>[n.id,n])),out={},visiting=new Set();
 function visit(node){
  if(out[node.id])return out[node.id];if(visiting.has(node.id))return null;visiting.add(node.id);
  const local=node.transform,parent=node.parentId?visit(byId.get(node.parentId)):null;
  const scaled={x:local.position.x*(parent?.scale.x??1),y:local.position.y*(parent?.scale.y??1),z:local.position.z*(parent?.scale.z??1)};
  const offset=parent?rotate(scaled,parent.rotation):scaled;
  const result={position:{x:(parent?.position.x??0)+offset.x,y:(parent?.position.y??0)+offset.y,z:(parent?.position.z??0)+offset.z},rotation:{x:local.rotation.x+(parent?.rotation.x??0),y:local.rotation.y+(parent?.rotation.y??0),z:local.rotation.z+(parent?.rotation.z??0)},scale:{x:local.scale.x*(parent?.scale.x??1),y:local.scale.y*(parent?.scale.y??1),z:local.scale.z*(parent?.scale.z??1)}};
  visiting.delete(node.id);out[node.id]=result;return result;
 }
 for(const node of scene.nodes)visit(node);
 return out;
}
export function selectGame3DLOD(distance,levels=[20,60,140]) {
 const d=Math.max(0,Number(distance)||0),sorted=[...levels].filter(v=>Number.isFinite(v)&&v>0).sort((a,b)=>a-b);
 return sorted.findIndex(limit=>d<limit)===-1?sorted.length:sorted.findIndex(limit=>d<limit);
}
export function createGame3DWorldStreamer({maxResidentChunks=64}={}) {
 const limit=clamp(Math.floor(maxResidentChunks),1,4096),chunks=new Map(),pending=[];
 function touch(id){const item=chunks.get(id);if(!item)return null;chunks.delete(id);chunks.set(id,{...item,lastUsed:Date.now()});return chunks.get(id);}
 function load(id,data={}) {
  const key=clean(id,120);if(!key)return {ok:false,reason:"invalid-chunk-id"};
  if(chunks.has(key)){touch(key);return {ok:true,existing:true};}
  chunks.set(key,{id:key,data:copy(data),lastUsed:Date.now()});
  const evicted=[];
  while(chunks.size>limit){const oldest=chunks.keys().next().value;chunks.delete(oldest);pending.push(oldest);evicted.push(oldest);}
  return {ok:true,evicted};
 }
 function get(id){return touch(id)?.data??null;}
 function unload(id){return chunks.delete(id);}
 return Object.freeze({load,get,unload,has:id=>chunks.has(id),get size(){return chunks.size;},get capacity(){return limit;},drainEvicted:()=>pending.splice(0)});
}
export function createGame3DAnimationMixer(clips=[]) {
 const library=new Map(clips.filter(c=>c?.id).map(c=>[clean(c.id),copy(c)]));let active=null,elapsed=0,weight=1,speed=1,paused=false;
 function play(id,{fadeSeconds=0,playbackRate=1,loop=true}={}){const clip=library.get(id);if(!clip)return {ok:false,reason:"clip-not-found"};active={id,fadeSeconds:clamp(fadeSeconds,0,30),loop:Boolean(loop)};elapsed=0;weight=active.fadeSeconds?0:1;speed=clamp(playbackRate,.01,8);paused=false;return {ok:true};}
 function update(dt){if(!active||paused)return getPose();const delta=clamp(dt,0,.25);elapsed+=delta*speed;const clip=library.get(active.id),duration=Math.max(.001,Number(clip.duration)||1);if(active.loop)elapsed%=duration;else elapsed=Math.min(elapsed,duration);weight=active.fadeSeconds?Math.min(1,weight+delta/active.fadeSeconds):1;return getPose();}
 function getPose(){if(!active)return {clipId:null,time:0,weight:0,tracks:[]};const clip=library.get(active.id),duration=Math.max(.001,Number(clip.duration)||1),time=elapsed;return {clipId:active.id,time,weight,tracks:(clip.tracks||[]).map(track=>{const keys=Array.isArray(track.keys)?track.keys:[];if(!keys.length)return {...track,value:0};let a=keys[0],b=keys.at(-1);for(let i=1;i<keys.length;i++)if(keys[i].time>=time){a=keys[i-1];b=keys[i];break;}const span=Math.max(.0001,b.time-a.time),t=clamp((time-a.time)/span,0,1);return {target:track.target,property:track.property,value:(Number(a.value)||0)+((Number(b.value)||0)-(Number(a.value)||0))*t};})};}
 return Object.freeze({play,update,getPose,pause:()=>{paused=true;},resume:()=>{paused=false;},stop:()=>{active=null;elapsed=0;},get activeClip(){return active?.id||null;}});
}
export function createGame3DRenderBudget(device={}) {
 const tier=["low","mid","high","ultra"].includes(device.tier)?device.tier:"mid",mobile=device.mobile===true;
 const budgets={low:{drawCalls:150,triangles:80000,textureMB:128,shadowLights:1,particles:500},mid:{drawCalls:500,triangles:400000,textureMB:512,shadowLights:2,particles:3000},high:{drawCalls:1200,triangles:1500000,textureMB:2048,shadowLights:4,particles:12000},ultra:{drawCalls:3000,triangles:5000000,textureMB:8192,shadowLights:8,particles:50000}};
 const selected=budgets[tier],scale=mobile?.6:1;
 return Object.fromEntries(Object.entries(selected).map(([key,value])=>[key,Math.max(1,Math.floor(value*scale))]));
}

/** Bounded 3D grid A* pathfinder for NPCs and tactical navigation. */
export function findGame3DPath({start={},goal={},blocked=[],maxVisited=5000}={}) {
 const key=p=>[Math.round(Number(p.x)||0),Math.round(Number(p.y)||0),Math.round(Number(p.z)||0)].join(",");
 const parse=k=>k.split(",").map(Number);
 const source=key(start),target=key(goal),blockedSet=new Set(blocked.map(v=>typeof v==="string"?v:key(v)));
 if(blockedSet.has(source)||blockedSet.has(target))return {ok:false,reason:"blocked-endpoint",path:[],visited:0};
 const heuristic=(a,b)=>{const p=parse(a),q=parse(b);return Math.abs(p[0]-q[0])+Math.abs(p[1]-q[1])+Math.abs(p[2]-q[2]);};
 const open=[{id:source,g:0,f:heuristic(source,target)}],came=new Map(),cost=new Map([[source,0]]),closed=new Set();
 const dirs=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
 let visited=0;
 while(open.length&&visited<clamp(maxVisited,1,50000)){
  open.sort((a,b)=>a.f-b.f);const current=open.shift();if(closed.has(current.id))continue;closed.add(current.id);visited++;
  if(current.id===target){const path=[target];let cursor=target;while(came.has(cursor)){cursor=came.get(cursor);path.push(cursor);}return {ok:true,path:path.reverse().map(id=>{const [x,y,z]=parse(id);return {x,y,z};}),visited};}
  const [x,y,z]=parse(current.id);
  for(const [dx,dy,dz] of dirs){const next=key({x:x+dx,y:y+dy,z:z+dz});if(blockedSet.has(next)||closed.has(next))continue;const tentative=current.g+1;if(tentative<(cost.get(next)??Infinity)){came.set(next,current.id);cost.set(next,tentative);open.push({id:next,g:tentative,f:tentative+heuristic(next,target)});}}
 }
 return {ok:false,reason:visited>=maxVisited?"search-budget-exceeded":"no-path",path:[],visited};
}
export function computeGame3DAudioAttenuation(listener={},source={},options={}) {
 const dx=(Number(source.x)||0)-(Number(listener.x)||0),dy=(Number(source.y)||0)-(Number(listener.y)||0),dz=(Number(source.z)||0)-(Number(listener.z)||0);
 const distance=Math.hypot(dx,dy,dz),min=Math.max(.01,Number(options.minDistance)||1),max=Math.max(min+.01,Number(options.maxDistance)||30),rolloff=clamp(options.rolloff??1,0,4);
 const normalized=clamp((distance-min)/(max-min),0,1);
 return {distance,volume:distance<=min?1:Math.pow(1-normalized,rolloff),pan:distance===0?0:clamp(dx/Math.max(distance,.001),-1,1),audible:distance<=max};
}

/** Lightweight deterministic ground-vehicle controller for renderer/physics adapters. */
export function createGame3DVehicleController(options={}) {
 const config={mass:clamp(options.mass??1200,100,100000),acceleration:clamp(options.acceleration??18,.1,200),braking:clamp(options.braking??28,.1,300),maxSpeed:clamp(options.maxSpeed??55,1,500),steering:clamp(options.steering??2,.1,8),drag:clamp(options.drag??.8,0,20),reverseSpeed:clamp(options.reverseSpeed??10,1,100)};
 function step(state={},input={},dt=1/60){
  const delta=clamp(dt,0,.1),speed=Number(state.speed)||0,yaw=Number(state.yaw)||0;
  const throttle=clamp(input.throttle??0,-1,1),brake=clamp(input.brake??0,0,1),steer=clamp(input.steer??0,-1,1);
  let nextSpeed=speed;
  if(throttle>=0)nextSpeed+=throttle*config.acceleration*delta;
  else nextSpeed+=throttle*config.braking*delta;
  if(brake>0)nextSpeed-=Math.sign(nextSpeed)*config.braking*brake*delta;
  nextSpeed-=nextSpeed*config.drag*delta;
  nextSpeed=clamp(nextSpeed,-config.reverseSpeed,config.maxSpeed);
  const nextYaw=yaw+steer*config.steering*delta*(.25+Math.min(1,Math.abs(nextSpeed)/12));
  return {x:(Number(state.x)||0)+Math.sin(nextYaw)*nextSpeed*delta,y:Number(state.y)||0,z:(Number(state.z)||0)+Math.cos(nextYaw)*nextSpeed*delta,yaw:nextYaw,speed:nextSpeed};
 }
 return Object.freeze({step,config:Object.freeze(config)});
}
/** Follow/orbit camera target solver with explicit modes and smoothing. */
export function createGame3DCameraRig(options={}) {
 const mode=["first-person","third-person","top-down","isometric","side","free","cinematic","vr"].includes(options.mode)?options.mode:"third-person";
 const distance=clamp(options.distance??9,1,1000),height=clamp(options.height??3,0,500),smoothing=clamp(options.smoothing??8,.1,40);
 let position=null,yaw=Number(options.yaw)||0,pitch=Number(options.pitch)||.35;
 function update(target={},input={},dt=1/60){
  yaw+=clamp(input.orbitX??0,-10,10);pitch=clamp(pitch+clamp(input.orbitY??0,-10,10),-.2,1.45);
  const d=mode==="first-person"?1.2:mode==="top-down"?distance*1.4:distance;
  const desired=mode==="first-person"?{x:(Number(target.x)||0),y:(Number(target.y)||0)+1.55,z:(Number(target.z)||0)}:
   mode==="top-down"?{x:(Number(target.x)||0),y:(Number(target.y)||0)+d,z:(Number(target.z)||0)}:
   mode==="side"?{x:(Number(target.x)||0)+d,y:(Number(target.y)||0)+height,z:(Number(target.z)||0)}:
   {x:(Number(target.x)||0)-Math.sin(yaw)*Math.cos(pitch)*d,y:(Number(target.y)||0)+height+Math.sin(pitch)*d,z:(Number(target.z)||0)-Math.cos(yaw)*Math.cos(pitch)*d};
  const alpha=1-Math.exp(-smoothing*clamp(dt,0,.25));
  position=position?{x:position.x+(desired.x-position.x)*alpha,y:position.y+(desired.y-position.y)*alpha,z:position.z+(desired.z-position.z)*alpha}:desired;
  return {mode,position:{...position},lookAt:{x:Number(target.x)||0,y:Number(target.y)||0,z:Number(target.z)||0},yaw,pitch};
 }
 return Object.freeze({update,get mode(){return mode;},reset:()=>{position=null;}});
}
