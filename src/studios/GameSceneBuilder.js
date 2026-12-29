const BIOMES = ["plains","forest","highlands","wetlands","desert","snowfield","volcanic","alien","urban","subway"];
const TYPES = ["crate","tree","rock","crystal","lamp","platform","spawn","enemy","collectible","building","vehicle","character","water","foliage","particle","light","terrain","trigger","portal","bridge","road","model"];
const COLORS = { crate:"#a8794f", tree:"#4b9b62", rock:"#87909d", crystal:"#63d9ed", lamp:"#f7c66b", platform:"#8c78ad", spawn:"#78a7ff", enemy:"#e35d75", collectible:"#f4d35e", building:"#9c86b8",vehicle:"#64748b",character:"#c4a7e7",water:"#3b82c4",foliage:"#4b9b62",particle:"#f8d477",light:"#ffe08a",terrain:"#7b8a65",trigger:"#c084fc",portal:"#45d9e8",bridge:"#8a7767",road:"#50515b",model:"#b8a0d8" };
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const clean=(v,max=80)=>String(v??"").replace(/[\u0000-\u001f<>]/g," ").trim().slice(0,max);
export const GAME_3D_OBJECT_LIBRARY=Object.freeze(TYPES.map(type=>({type,label:type[0].toUpperCase()+type.slice(1),defaultColor:COLORS[type]})));
export function createGameSceneBlueprint(input={}){
 const biome=BIOMES.includes(input.biome)?input.biome:"plains";
 const objects=Array.isArray(input.objects)?input.objects:[];
 return normalizeGameSceneBlueprint({version:1,biome,lighting:input.lighting||"daylight",gravity:input.gravity??9.81,fogColor:input.fogColor,fogNear:input.fogNear,fogFar:input.fogFar,objects,...(input.worldLayout&&typeof input.worldLayout==="object"?{worldLayout:input.worldLayout}:{})});
}
export function normalizeGameSceneBlueprint(input={}){
 const biome=BIOMES.includes(input.biome)?input.biome:"plains";
 const source=Array.isArray(input.objects)?input.objects:[];
 const objects=source.slice(0,5000).map((raw,index)=>{
  const type=TYPES.includes(raw?.type)?raw.type:"crate";
  const color=/^#[0-9a-f]{6}$/i.test(raw?.color||"")?raw.color:COLORS[type];
  const n=(v,f)=>Number.isFinite(Number(v))?clamp(Number(v),-1000,1000):f;
  return {id:clean(raw?.id||type+"-"+index,64),type,name:clean(raw?.name||type,80),x:n(raw?.x,0),y:n(raw?.y,0),z:n(raw?.z,-8-index*3),scaleX:clamp(n(raw?.scaleX,1),.1,30),scaleY:clamp(n(raw?.scaleY,1),.1,30),scaleZ:clamp(n(raw?.scaleZ,1),.1,30),rotationX:clamp(n(raw?.rotationX,0),-3600,3600),rotationY:clamp(n(raw?.rotationY,0),-3600,3600),rotationZ:clamp(n(raw?.rotationZ,0),-3600,3600),color,solid:raw?.solid!==false,interactive:raw?.interactive===true||type==="crystal"||type==="collectible",assetId:type==="model"?clean(raw?.assetId,120):null,animationClip:type==="model"?clean(raw?.animationClip,120):"",animationLayers:type==="model"&&Array.isArray(raw?.animationLayers)?raw.animationLayers.slice(0,8).map(layer=>({clipName:clean(layer?.clipName||layer?.name,120),weight:clamp(Number(layer?.weight??1),0,1),timeScale:clamp(Number(layer?.timeScale??1),0,4),timeOffset:clamp(Number(layer?.timeOffset)||0,-120,120),loop:layer?.loop!==false})).filter(layer=>layer.clipName&&layer.weight>0):[],ikTargets:type==="model"&&Array.isArray(raw?.ikTargets)?raw.ikTargets.slice(0,8).map((target,targetIndex)=>({id:clean(target?.id||"ik-target-"+targetIndex,64),chain:(Array.isArray(target?.chain)?target.chain:[]).slice(0,16).map(value=>Number.isInteger(value)?value:clean(value,120)),target:{x:clamp(Number(target?.target?.x)||0,-1000,1000),y:clamp(Number(target?.target?.y)||0,-1000,1000),z:clamp(Number(target?.target?.z)||0,-1000,1000)},targetObjectId:clean(target?.targetObjectId,64)||null,targetPlayer:target?.targetPlayer===true,tolerance:clamp(Number(target?.tolerance)||.015,.0001,1),iterations:Math.floor(clamp(Number(target?.iterations)||12,1,64)),weight:clamp(Number(target?.weight??1),0,1)})).filter(target=>target.chain.length>=2):[]};
 }).filter(o=>o.id);
 const rawLayout=input.worldLayout&&typeof input.worldLayout==="object"?input.worldLayout:null;
 const worldLayout=rawLayout?{
  id:clean(rawLayout.id||"world-layout",80),
  playerSpawn:{x:clamp(Number(rawLayout.playerSpawn?.x)||0,-100,100),z:clamp(Number(rawLayout.playerSpawn?.z)||0,-100,100)},
  zones:(Array.isArray(rawLayout.zones)?rawLayout.zones:[]).slice(0,64).map(zone=>({id:clean(zone?.id,64),label:clean(zone?.label,100),center:{x:clamp(Number(zone?.center?.x)||0,-100,100),z:clamp(Number(zone?.center?.z)||0,-100,100)},radius:clamp(Number(zone?.radius)||8,1,40)})).filter(zone=>zone.id),
  connections:(Array.isArray(rawLayout.connections)?rawLayout.connections:[]).slice(0,128).map(edge=>({from:clean(edge?.from,64),to:clean(edge?.to,64),type:clean(edge?.type||"corridor",32)})).filter(edge=>edge.from&&edge.to),
  interactables:Object.fromEntries(Object.entries(rawLayout.interactables||{}).slice(0,32).map(([key,value])=>[clean(key,48),{x:clamp(Number(value?.x)||0,-100,100),z:clamp(Number(value?.z)||0,-100,100)}]))
 }:null;
 const fogColor=/^#[0-9a-f]{6}$/i.test(input.fogColor||"")?input.fogColor.toLowerCase():"#090711";
 const fogNear=clamp(Number.isFinite(Number(input.fogNear))?Number(input.fogNear):24,0,10000);
 const fogFar=clamp(Number.isFinite(Number(input.fogFar))?Number(input.fogFar):110,fogNear+1,20000);
 return {version:1,biome,lighting:["daylight","sunset","night","storm"].includes(input.lighting)?input.lighting:"daylight",gravity:clamp(Number.isFinite(Number(input.gravity))?Number(input.gravity):9.81,0,50),fogColor,fogNear,fogFar,objects,...(worldLayout?{worldLayout}:{})};
}
export function createSubwayEscapeWorldBlueprint(){
 const zones=[
  {id:"street-entrance",label:"Street entrance",center:{x:0,z:18},radius:9},
  {id:"ticket-hall",label:"Ticket hall",center:{x:0,z:5},radius:10},
  {id:"turnstiles",label:"Turnstiles",center:{x:0,z:-7},radius:8},
  {id:"north-platform",label:"North platform",center:{x:0,z:-20},radius:12},
  {id:"rail-tunnel",label:"Rail tunnel",center:{x:0,z:-38},radius:13},
  {id:"service-corridor",label:"Staff service corridor",center:{x:-18,z:-25},radius:8},
  {id:"lift-shaft",label:"Elevator shaft",center:{x:18,z:-8},radius:7},
  {id:"emergency-exit",label:"Emergency exit",center:{x:22,z:-55},radius:8}
 ];
 const connections=[
  ["street-entrance","ticket-hall","stairs"],["ticket-hall","turnstiles","concourse"],
  ["turnstiles","north-platform","stairway"],["north-platform","rail-tunnel","track-access"],
  ["north-platform","service-corridor","staff-door"],["ticket-hall","lift-shaft","elevator"],
  ["service-corridor","rail-tunnel","maintenance-passage"],["rail-tunnel","emergency-exit","emergency-stair"]
 ].map(([from,to,type])=>({from,to,type}));
 let scene=createGameSceneBlueprint({biome:"subway",lighting:"night",gravity:9.81,worldLayout:{
  id:"subway-escape-night-shift",playerSpawn:{x:0,z:5},zones,connections,
  interactables:{key:{x:-13.5,z:-25},baton:{x:-14,z:-30},exit:{x:22,z:-55}}
 }});
 const add=(type,overrides)=>{scene=addGameSceneObject(scene,type,overrides);};
 add("road",{id:"ticket-hall-floor",name:"Cracked ticket hall floor",x:0,y:-1,z:5,scaleX:16,scaleY:.35,scaleZ:13,color:"#4b4a48",solid:false});
 add("building",{id:"entrance-arch",name:"Street entrance arch",x:0,y:3,z:18,scaleX:10,scaleY:5,scaleZ:2,color:"#55514d"});
 add("building",{id:"turnstile-bank",name:"Broken ticket turnstiles",x:0,y:.8,z:-7,scaleX:10,scaleY:1.6,scaleZ:1.2,color:"#766e62"});
 add("platform",{id:"north-platform",name:"North platform",x:0,y:-.65,z:-20,scaleX:25,scaleY:.5,scaleZ:9,color:"#65605a",solid:false});
 add("road",{id:"track-bed",name:"Subway track bed",x:0,y:-1.35,z:-38,scaleX:8,scaleY:.2,scaleZ:17,color:"#25292c",solid:false});
 add("building",{id:"tunnel-mouth",name:"Deep rail tunnel",x:0,y:3,z:-53,scaleX:11,scaleY:7,scaleZ:10,color:"#24272a"});
 add("building",{id:"service-corridor-wall",name:"Staff service corridor",x:-18,y:1.5,z:-26,scaleX:3.2,scaleY:3,scaleZ:17,color:"#46423e"});
 add("building",{id:"lift-shaft",name:"Service elevator shaft",x:18,y:4,z:-8,scaleX:3.5,scaleY:8,scaleZ:4,color:"#55585a"});
 add("building",{id:"emergency-exit-frame",name:"Emergency exit frame",x:22,y:2.5,z:-55,scaleX:4,scaleY:5,scaleZ:2,color:"#6a4036"});
 for(const z of [-12,-22,-32,-42])for(const x of [-10,10])add("building",{id:"support-column-"+x+"-"+z,name:"Concrete support column",x,y:2,z,scaleX:.65,scaleY:4,scaleZ:.65,color:"#5d5b56"});
 for(const z of [12,0,-14,-28,-42,-54])add("light",{id:"flicker-lamp-"+z,name:"Flickering fluorescent lamp",x:0,y:5,z,scaleX:.35,scaleY:.18,scaleZ:1.8,color:"#d6dc9a",solid:false});
 add("building",{id:"broken-bench-west",name:"Broken platform bench",x:-8,y:.6,z:-19,scaleX:3,scaleY:.6,scaleZ:.6,color:"#594c43"});
 add("building",{id:"broken-bench-east",name:"Broken platform bench",x:8,y:.6,z:-19,scaleX:3,scaleY:.6,scaleZ:.6,color:"#594c43"});
 add("trigger",{id:"staff-door-trigger",name:"Locked staff door",x:-15,y:1,z:-18,scaleX:1,scaleY:2,scaleZ:.3,solid:false,interactive:true,color:"#843f37"});
 add("portal",{id:"elevator-trigger",name:"Service elevator call panel",x:18,y:1,z:-4,scaleX:.5,scaleY:1,scaleZ:.25,solid:false,interactive:true,color:"#b8a56d"});
 return scene;
}

export function addGameSceneObject(scene,type,overrides={}){
 const blueprint=normalizeGameSceneBlueprint(scene),safeType=TYPES.includes(type)?type:"crate";
 const index=blueprint.objects.length;
 const ids=new Set(blueprint.objects.map(item=>item.id));let suffix=index+1;while(ids.has(safeType+"-"+suffix))suffix++;
 const object=normalizeGameSceneBlueprint({ ...blueprint,objects:[...blueprint.objects,{id:safeType+"-"+suffix,type:safeType,name:safeType,x:0,y:0,z:-8-index*3,color:COLORS[safeType],...overrides}]}).objects.at(-1);
 return normalizeGameSceneBlueprint({...blueprint,objects:[...blueprint.objects,object]});
}
export function updateGameSceneObject(scene,id,patch={}){
 const blueprint=normalizeGameSceneBlueprint(scene);
 return normalizeGameSceneBlueprint({...blueprint,objects:blueprint.objects.map(object=>object.id===id?{...object,...patch,id:object.id,type:object.type}:object)});
}
export function removeGameSceneObject(scene,id){
 const blueprint=normalizeGameSceneBlueprint(scene);
 return normalizeGameSceneBlueprint({...blueprint,objects:blueprint.objects.filter(object=>object.id!==id)});
}
export function validateGameSceneBlueprint(scene={}){
 const blueprint=normalizeGameSceneBlueprint(scene),errors=[];
 if(!BIOMES.includes(scene.biome))errors.push("Unknown biome; a safe default will be used.");
 if(Array.isArray(scene.objects)&&scene.objects.length>500)errors.push("Scene object count exceeds the 5,000-object scene blueprint budget.");
 if(new Set(blueprint.objects.map(o=>o.id)).size!==blueprint.objects.length)errors.push("Scene object IDs must be unique.");
 for(const object of blueprint.objects)if(object.type==="model"&&!object.assetId)errors.push("Model scene object "+object.id+" must reference an imported 3D asset.");
 return {valid:errors.length===0,errors,objectCount:blueprint.objects.length,blueprint};
}
