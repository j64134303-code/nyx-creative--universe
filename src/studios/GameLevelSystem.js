const DIFFICULTIES = new Set(["easy","normal","hard","expert","custom"]);
const clean = (value, fallback, max=240) => String(value ?? fallback).trim().slice(0,max);
const idFor = index => "level-" + String(index + 1).padStart(3,"0");

export function createGameLevel(input={}, index=0) {
  return {
    id: clean(input.id, idFor(index), 80),
    order: Math.max(1, Math.floor(Number(input.order) || index + 1)),
    title: clean(input.title, "Level " + (index + 1), 100),
    description: clean(input.description, "Discover this level's world and challenges.", 600),
    objective: clean(input.objective, "Complete the level objective.", 300),
    difficulty: DIFFICULTIES.has(input.difficulty) ? input.difficulty : "normal",
    environment: clean(input.environment, "default", 80),
    mechanics: Array.isArray(input.mechanics) ? [...new Set(input.mechanics.map(v=>clean(v,"",80)).filter(Boolean))] : [],
    enemies: Array.isArray(input.enemies) ? input.enemies.map((value,index)=>{ if(typeof value==="string") return clean(value,"",100); if(!value||typeof value!=="object") return null; return {...value,id:clean(value.id,"enemy-"+(index+1),80),name:clean(value.name||value.label,"Hostile",100),enemyType:clean(value.enemyType||value.ai,"hunter",32)}; }).filter(Boolean) : [],
    rewards: Array.isArray(input.rewards) ? [...new Set(input.rewards.map(v=>clean(v,"",100)).filter(Boolean))] : [],
    checkpoint: input.checkpoint !== false,
    unlocked: index === 0 || input.unlocked === true,
    completed: input.completed === true
  };
}

export function createGameCampaign(input={}) {
  const supplied = Array.isArray(input.levels) && input.levels.length ? input.levels : [{}];
  const levels = supplied.map((level,index)=>createGameLevel(level,index));
  const seen = new Set();
  levels.forEach((level,index)=>{
    if(seen.has(level.id)) level.id = idFor(index) + "-" + (index+1);
    seen.add(level.id);
    level.order = index + 1;
    if(index===0) level.unlocked = true;
    else level.unlocked = levels[index-1].completed || level.unlocked;
  });
  const requestedActive = String(input.activeLevelId || "");
  const active = levels.find(level=>level.id===requestedActive && level.unlocked) || levels.find(level=>level.unlocked) || levels[0];
  const editingLevelId = levels.some(level=>level.id===String(input.editingLevelId||input.activeLevelId||"")) ? String(input.editingLevelId||input.activeLevelId) : active.id;
  return { version:1, title:clean(input.title,"Game Campaign",100), levels, activeLevelId:active.id, editingLevelId, stoppedByCreator:input.stoppedByCreator===true };
}

export function addGameLevel(campaign, input={}) {
  const current=createGameCampaign(campaign);
  const nextIndex=current.levels.length;
  const level=createGameLevel({...input,id:input.id || idFor(nextIndex),order:nextIndex+1},nextIndex);
  level.unlocked=false;
  level.completed=false;
  return {...current,levels:[...current.levels,level],editingLevelId:level.id,stoppedByCreator:false};
}

export function updateGameLevel(campaign, levelId, patch={}) {
  const current=createGameCampaign(campaign);
  const levels=current.levels.map((level,index)=>level.id===levelId?createGameLevel({...level,...patch,id:level.id,order:index+1},index):level);
  return {...current,levels};
}

export function removeGameLevel(campaign, levelId) {
  const current=createGameCampaign(campaign);
  if(current.levels.length===1) throw new Error("A game campaign must keep at least one level.");
  const levels=current.levels.filter(level=>level.id!==levelId).map((level,index)=>({...level,order:index+1}));
  const activeLevelId=levels.some(level=>level.id===current.activeLevelId)?current.activeLevelId:(levels.find(level=>level.unlocked)||levels[0]).id;
  const editingLevelId=levels.some(level=>level.id===current.editingLevelId)?current.editingLevelId:activeLevelId;
  return {...current,levels,activeLevelId,editingLevelId};
}

export function selectGameLevelForEditing(campaign, levelId) {
  const current=createGameCampaign(campaign);
  if(!current.levels.some(level=>level.id===levelId)) throw new Error("That level does not exist in this campaign.");
  return {...current,editingLevelId:levelId};
}

export function selectGameLevel(campaign, levelId) {
  const current=createGameCampaign(campaign);
  const level=current.levels.find(item=>item.id===levelId);
  if(!level) throw new Error("That level does not exist in this campaign.");
  if(!level.unlocked) throw new Error("Complete the previous level to unlock this one.");
  return {...current,activeLevelId:levelId};
}

export function completeGameLevel(campaign, levelId) {
  const current=createGameCampaign(campaign);
  const index=current.levels.findIndex(level=>level.id===levelId);
  if(index<0) throw new Error("That level does not exist in this campaign.");
  if(!current.levels[index].unlocked) throw new Error("This level is still locked.");
  const levels=current.levels.map((level,i)=>i===index?{...level,completed:true}:i===index+1?{...level,unlocked:true}:level);
  return {...current,levels,activeLevelId:levels[index+1]?.id || levelId};
}

export function stopGameCampaign(campaign) {
  return {...createGameCampaign(campaign),stoppedByCreator:true};
}

export function validateGameCampaign(campaign) {
  const errors=[];
  if(!campaign || campaign.version!==1 || !Array.isArray(campaign.levels) || !campaign.levels.length) errors.push("campaign_requires_at_least_one_level");
  else {
    const ids=campaign.levels.map(level=>level.id);
    if(new Set(ids).size!==ids.length) errors.push("level_ids_must_be_unique");
    if(campaign.levels[0].unlocked!==true) errors.push("first_level_must_be_unlocked");
    campaign.levels.forEach((level,index)=>{
      if(level.order!==index+1) errors.push("level_order_must_be_contiguous");
      if(index>0 && level.unlocked && !campaign.levels[index-1].completed) errors.push("level_unlock_requires_previous_completion");
      if(!level.title || !level.objective) errors.push("each_level_requires_title_and_objective");
    });
    if(!campaign.levels.some(level=>level.id===campaign.activeLevelId && level.unlocked)) errors.push("active_level_must_exist_and_be_unlocked");
  }
  return {valid:errors.length===0,errors,levelCount:Array.isArray(campaign?.levels)?campaign.levels.length:0,unlimitedByDesign:true};
}

export function serializeGameCampaign(campaign) {
  const normalized=createGameCampaign(campaign);
  const validation=validateGameCampaign(normalized);
  if(!validation.valid) throw new Error("Cannot save invalid game campaign: "+validation.errors.join(", "));
  return JSON.stringify(normalized);
}

export function restoreGameCampaign(serialized) {
  const parsed=typeof serialized==="string"?JSON.parse(serialized):serialized;
  const campaign=createGameCampaign(parsed);
  const validation=validateGameCampaign(campaign);
  if(!validation.valid) throw new Error("Cannot restore invalid game campaign: "+validation.errors.join(", "));
  return campaign;
}
