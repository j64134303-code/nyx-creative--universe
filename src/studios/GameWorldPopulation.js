const clamp=(value,min,max,fallback=min)=>Math.max(min,Math.min(max,Number.isFinite(Number(value))?Number(value):fallback));
const list=(value,fallback)=>Array.isArray(value)?value.map(item=>String(item).trim()).filter(Boolean):fallback;
const COLORS=["#d49a68","#8d5d48","#e0b38c","#b97855","#e3c4a1","#78513d"];
const SKIN_COLORS=["#f1c7a2","#d49b72","#a96f50","#80513d","#e0b28c","#68412f"];
const ACTIVITIES=["walking","talking","working","shopping","resting","watching","playing","patrolling","gathering"];
const SPECIES=["dog","cat","bird","deer","rabbit","horse","cow","goat","wolf","fox","elephant","giraffe","zebra","lion","tiger","rhino","hippo","monkey","crocodile","eagle","owl","dinosaur","t-rex","triceratops","raptor","dragon","forest-monster","giant","mythical-beast"];
export function normalizeGameWorldPopulation(input={},brief="") {
 const text=String(brief||"").toLowerCase(),source=input&&typeof input==="object"?input:{};
 const urban=/city|town|village|street|market|station|subway|school|hospital|airport|mall|neighbourhood|neighborhood|crowd|people/i.test(text);
 const rural=/farm|village|countryside|savanna|safari|forest|jungle|wildlife|mountain|river|lake|ocean|island/i.test(text);
 const deserted=/abandoned|deserted|empty|uninhabited|alone|no people|no animals/i.test(text);
 const people=source.people&&typeof source.people==="object"?source.people:{};
 const animals=source.animals&&typeof source.animals==="object"?source.animals:{};
 const enabled=source.enabled!==false;
 return {
  version:1,enabled,
  mainCharacter:{id:"nyx-main-player",role:"player",controllable:true,visuallyDistinct:true,procedural:source.mainCharacter?.procedural===true,assetId:String(source.mainCharacter?.assetId||"").slice(0,180)},
  people:{enabled:people.enabled!==false&&!deserted,count:Math.floor(clamp(people.count,0,160,deserted?0:urban?24:rural?8:12)),roles:list(people.roles,["resident","worker","vendor","traveller","child","elder","guard"]),activities:list(people.activities,ACTIVITIES),assetId:String(people.assetId||"").slice(0,180),uniqueAppearance:true,independentRoutines:true},
  animals:{enabled:animals.enabled!==false&&!/no animals/i.test(text),count:Math.floor(clamp(animals.count,0,120,deserted?0:rural?14:/zoo|pet|animal|wildlife|safari|farm|forest|jungle/i.test(text)?10:0)),species:list(animals.species,rural?["deer","rabbit","bird","fox","horse","cow","goat"]:SPECIES),behaviours:list(animals.behaviours,["wander","graze","forage","rest","flee","follow"]),assetIds:animals.assetIds&&typeof animals.assetIds==="object"?animals.assetIds:{},habitats:String(animals.habitats||"world-native").slice(0,80)},
  activityDensity:["low","medium","high"].includes(source.activityDensity)?source.activityDensity:urban?"high":"medium",
  simulationRadius:Math.floor(clamp(source.simulationRadius,12,120,42)),
  maxActiveActors:Math.floor(clamp(source.maxActiveActors,8,220,72))
 };
}
export function createGameWorldPopulation(input={},seed="nyx-world") {
 const config=normalizeGameWorldPopulation(input,seed),hash=String(seed).split("").reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,7);
 let state=hash||7;
 const random=()=>{state=(state*1664525+1013904223)>>>0;return state/4294967296;};
 const actors=[],add=(kind,index)=>{const animal=kind==="animal",species=animal?config.animals.species[index%config.animals.species.length]:"human",role=animal?species:config.people.roles[index%config.people.roles.length],activity=animal?config.animals.behaviours[index%config.animals.behaviours.length]:config.people.activities[index%config.people.activities.length];const x=(random()-.5)*config.simulationRadius*1.6,z=(random()-.5)*config.simulationRadius*1.6,assetId=animal?String(config.animals.assetIds?.[species]||"").slice(0,180):config.people.assetId;actors.push({id:(animal?"wildlife-":"resident-")+String(index+1).padStart(3,"0"),kind,role,species,activity,assetId,x,z,heading:random()*Math.PI*2,speed:animal?.012+random()*.018:.006+random()*.012,phase:random()*Math.PI*2,homeX:x,homeZ:z,color:animal?"#8b9b76":COLORS[Math.floor(random()*COLORS.length)],skinColor:animal?"#8b9b76":SKIN_COLORS[Math.floor(random()*SKIN_COLORS.length)],scale:.82+random()*.42,mainCharacter:false});};
 if(config.enabled&&config.people.enabled)for(let i=0;i<Math.min(config.people.count,config.maxActiveActors);i++)add("person",i);
 if(config.enabled&&config.animals.enabled)for(let i=0;i<Math.min(config.animals.count,Math.max(0,config.maxActiveActors-actors.length));i++)add("animal",i);
 return {config,actors};
}
/** Production gate: a populated 3D world is not complete unless each role has a distinct, loaded, animated model asset. */
export function validateGameWorldPopulationAssets(population={},runtimeAssets={},playerModelAssetId="") {
 const assets=Array.isArray(runtimeAssets?.assets)?runtimeAssets.assets:[];
 const byId=new Map(assets.map(asset=>[String(asset?.id||""),asset]));
 const config=population?.config||population||{};
 const mainId=String(playerModelAssetId||config.mainCharacter?.assetId||"");
 const peopleId=String(config.people?.assetId||"");
 const animalIds=config.animals?.assetIds&&typeof config.animals.assetIds==="object"?config.animals.assetIds:{};
 const required=[];
 const add=(role,id)=>{if(id)required.push({role,id:String(id)});else required.push({role,id:""});};
 if(mainId)add("main-character",mainId);else if(config.mainCharacter?.procedural===true)required.push({role:"main-character",id:"nyx-procedural-human",source:"procedural"});else add("main-character",mainId);
 if(config.enabled!==false&&config.people?.enabled!==false&&Number(config.people?.count)>0)add("people",peopleId);
 if(config.enabled!==false&&config.animals?.enabled!==false&&Number(config.animals?.count)>0){
  const species=Array.isArray(config.animals.species)?config.animals.species:[];
  for(const kind of species.slice(0,Math.max(1,Math.min(species.length,Number(config.animals.count)||0))))add("animal:"+String(kind),animalIds[kind]||"");
 }
 const blockers=[];
 for(const item of required){
  if(item.source==="procedural")continue;
  if(!item.id){blockers.push({role:item.role,reason:"MODEL_ASSET_NOT_ASSIGNED"});continue;}
  const asset=byId.get(item.id),meshes=Array.isArray(asset?.meshes)?asset.meshes:[];
  if(!meshes.length){blockers.push({role:item.role,assetId:item.id,reason:"MODEL_MESH_NOT_LOADED"});continue;}
  const animated=meshes.some(mesh=>(Array.isArray(mesh.animations)?mesh.animations:[]).some(clip=>Array.isArray(clip.frames)&&clip.frames.length>0));
  if(!animated)blockers.push({role:item.role,assetId:item.id,reason:"ANIMATION_CLIPS_NOT_LOADED"});
 }
 const ambient=required.filter(item=>item.role!=="main-character"&&item.id).map(item=>item.id);
 if(mainId&&ambient.includes(mainId))blockers.push({role:"main-character",assetId:mainId,reason:"MAIN_CHARACTER_ASSET_MUST_BE_DISTINCT"});
 return {ready:blockers.length===0,required,blockers,verifiedAssetCount:new Set(required.filter(item=>item.source!=="procedural"&&item.id&&byId.has(item.id)).map(item=>item.id)).size,proceduralCharacterCount:required.filter(item=>item.source==="procedural").length};
}

/** Embedded browser-side population simulation. Main player is never part of the ambient actor collection. */
export function buildGameWorldPopulationScript() {
 return `window.__NYX_CREATE_WORLD_POPULATION=(seed)=>{const C=seed||{},all=(Array.isArray(C.actors)?C.actors:[]).slice(0,Math.max(8,Number(C.config?.maxActiveActors)||72));let tick=0;for(const actor of all){actor.targetX=Number(actor.x)||0;actor.targetZ=Number(actor.z)||0;actor.nextActivity=90+Math.floor(Math.random()*240);actor.walkPhase=Math.random()*6.28;}function update(px,pz,advance=true){if(!advance)return all.filter(a=>Math.hypot(a.x-px,a.z-pz)<(Number(C.config?.simulationRadius)||42));tick++;for(const a of all){const dx=a.targetX-a.x,dz=a.targetZ-a.z,d=Math.hypot(dx,dz);if(d<.5||tick%a.nextActivity===0){const radius=a.kind==='animal'?18:13;const mobile=a.kind==='animal'?!['rest','graze'].includes(a.activity):['walking','shopping','patrolling','gathering'].includes(a.activity);if(mobile){a.targetX=a.homeX+(Math.random()-.5)*radius*2;a.targetZ=a.homeZ+(Math.random()-.5)*radius*2;}else{a.targetX=a.homeX;a.targetZ=a.homeZ;}a.nextActivity=100+Math.floor(Math.random()*260);if(a.kind==='person'){const choices=['working','talking','walking','shopping','resting','watching','playing','patrolling','gathering'];a.activity=choices[Math.floor(Math.random()*choices.length)];}else{const choices=['wander','graze','forage','rest','flee','follow'];a.activity=choices[Math.floor(Math.random()*choices.length)];}}const mobile=a.kind==='animal'?!['rest','graze'].includes(a.activity):['walking','shopping','patrolling','gathering'].includes(a.activity);if(mobile&&d>.2){const step=Math.min(d,a.speed*1.5);a.x+=dx/d*step;a.z+=dz/d*step;a.heading=Math.atan2(dx,dz);a.walkPhase+=.12;}else{a.x+=(a.homeX-a.x)*.02;a.z+=(a.homeZ-a.z)*.02;a.walkPhase+=.025;}}return all.filter(a=>Math.hypot(a.x-px,a.z-pz)<(Number(C.config?.simulationRadius)||42));}return Object.freeze({actors:all,update,get count(){return all.length;},get peopleCount(){return all.filter(a=>a.kind==='person').length;},get animalCount(){return all.filter(a=>a.kind==='animal').length;}});};`;
}
