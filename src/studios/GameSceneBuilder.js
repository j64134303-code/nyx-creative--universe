const BIOMES = ["plains","forest","highlands","wetlands","desert","snowfield","volcanic","alien"];
const TYPES = ["crate","tree","rock","crystal","lamp","platform","spawn","enemy","collectible","building","vehicle","character","water","foliage","particle","light","terrain","trigger","portal","bridge","road","model"];
const COLORS = { crate:"#a8794f", tree:"#4b9b62", rock:"#87909d", crystal:"#63d9ed", lamp:"#f7c66b", platform:"#8c78ad", spawn:"#78a7ff", enemy:"#e35d75", collectible:"#f4d35e", building:"#9c86b8",vehicle:"#64748b",character:"#c4a7e7",water:"#3b82c4",foliage:"#4b9b62",particle:"#f8d477",light:"#ffe08a",terrain:"#7b8a65",trigger:"#c084fc",portal:"#45d9e8",bridge:"#8a7767",road:"#50515b",model:"#b8a0d8" };
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const clean=(v,max=80)=>String(v??"").replace(/[\u0000-\u001f<>]/g," ").trim().slice(0,max);
export const GAME_3D_OBJECT_LIBRARY=Object.freeze(TYPES.map(type=>({type,label:type[0].toUpperCase()+type.slice(1),defaultColor:COLORS[type]})));
export function createGameSceneBlueprint(input={}){
 const biome=BIOMES.includes(input.biome)?input.biome:"plains";
 const objects=Array.isArray(input.objects)?input.objects:[];
 return normalizeGameSceneBlueprint({version:1,biome,lighting:input.lighting||"daylight",gravity:input.gravity??9.81,objects});
}
export function normalizeGameSceneBlueprint(input={}){
 const biome=BIOMES.includes(input.biome)?input.biome:"plains";
 const source=Array.isArray(input.objects)?input.objects:[];
 const objects=source.slice(0,5000).map((raw,index)=>{
  const type=TYPES.includes(raw?.type)?raw.type:"crate";
  const color=/^#[0-9a-f]{6}$/i.test(raw?.color||"")?raw.color:COLORS[type];
  const n=(v,f)=>Number.isFinite(Number(v))?clamp(Number(v),-1000,1000):f;
  return {id:clean(raw?.id||type+"-"+index,64),type,name:clean(raw?.name||type,80),x:n(raw?.x,0),y:n(raw?.y,0),z:n(raw?.z,-8-index*3),scaleX:clamp(n(raw?.scaleX,1),.1,30),scaleY:clamp(n(raw?.scaleY,1),.1,30),scaleZ:clamp(n(raw?.scaleZ,1),.1,30),rotationX:clamp(n(raw?.rotationX,0),-3600,3600),rotationY:clamp(n(raw?.rotationY,0),-3600,3600),rotationZ:clamp(n(raw?.rotationZ,0),-3600,3600),color,solid:raw?.solid!==false,interactive:raw?.interactive===true||type==="crystal"||type==="collectible",assetId:type==="model"?clean(raw?.assetId,120):null,animationClip:type==="model"?clean(raw?.animationClip,120):""};
 }).filter(o=>o.id);
 return {version:1,biome,lighting:["daylight","sunset","night","storm"].includes(input.lighting)?input.lighting:"daylight",gravity:clamp(Number.isFinite(Number(input.gravity))?Number(input.gravity):9.81,0,50),objects};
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
