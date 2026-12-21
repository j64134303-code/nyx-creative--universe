import test from "node:test";
import assert from "node:assert/strict";
import {
  createGameCampaign, addGameLevel, updateGameLevel, removeGameLevel,
  selectGameLevel, selectGameLevelForEditing, completeGameLevel, stopGameCampaign,
  validateGameCampaign, serializeGameCampaign, restoreGameCampaign
} from "../src/studios/GameLevelSystem.js";

test("campaign starts at Level 1 and can expand beyond a preset level count",()=>{
  let campaign=createGameCampaign({title:"My Adventure"});
  assert.equal(campaign.levels.length,1);
  assert.equal(campaign.levels[0].title,"Level 1");
  for(let i=0;i<60;i++) campaign=addGameLevel(campaign,{title:"Chapter "+(i+2),objective:"Complete chapter "+(i+2)});
  assert.equal(campaign.levels.length,61);
  assert.equal(campaign.levels[60].order,61);
  assert.equal(validateGameCampaign(campaign).valid,true);
});

test("each level has independently editable creative requirements",()=>{
  let campaign=createGameCampaign();
  const first=campaign.levels[0].id;
  campaign=updateGameLevel(campaign,first,{title:"The Forest",objective:"Find the lost map",difficulty:"hard",environment:"ancient forest",mechanics:["climbing","tracking"],enemies:["forest guardian"],rewards:["silver compass"]});
  const level=campaign.levels[0];
  assert.equal(level.title,"The Forest");
  assert.equal(level.objective,"Find the lost map");
  assert.equal(level.difficulty,"hard");
  assert.deepEqual(level.mechanics,["climbing","tracking"]);
  assert.deepEqual(level.enemies,["forest guardian"]);
  assert.deepEqual(level.rewards,["silver compass"]);
});

test("levels unlock sequentially only after the previous level is completed",()=>{
  let campaign=createGameCampaign();
  campaign=addGameLevel(campaign,{title:"Level 2"});
  campaign=addGameLevel(campaign,{title:"Level 3"});
  assert.equal(campaign.levels[1].unlocked,false);
  assert.throws(()=>selectGameLevel(campaign,campaign.levels[1].id),/previous level/);
  campaign=completeGameLevel(campaign,campaign.levels[0].id);
  assert.equal(campaign.levels[1].unlocked,true);
  assert.equal(campaign.levels[2].unlocked,false);
  campaign=selectGameLevelForEditing(campaign,campaign.levels[2].id);
  assert.equal(campaign.editingLevelId,campaign.levels[2].id);
  assert.equal(campaign.activeLevelId,campaign.levels[0].id,"editing a future level must not unlock it or change gameplay progress");
  assert.equal(validateGameCampaign(campaign).valid,true);
  campaign=completeGameLevel(campaign,campaign.levels[1].id);
  assert.equal(campaign.levels[2].unlocked,true);
});

test("creator can stop at any level count and later continue adding levels",()=>{
  let campaign=createGameCampaign();
  campaign=addGameLevel(campaign);
  campaign=stopGameCampaign(campaign);
  assert.equal(campaign.stoppedByCreator,true);
  campaign=addGameLevel(campaign,{title:"Bonus level"});
  assert.equal(campaign.stoppedByCreator,false);
  assert.equal(campaign.levels.length,3);
});

test("campaign saves and restores level definitions and player progression independently",()=>{
  let campaign=createGameCampaign({title:"Saved campaign"});
  campaign=addGameLevel(campaign,{title:"Level 2",environment:"snow"});
  campaign=completeGameLevel(campaign,campaign.levels[0].id);
  const restored=restoreGameCampaign(serializeGameCampaign(campaign));
  assert.equal(restored.title,"Saved campaign");
  assert.equal(restored.levels.length,2);
  assert.equal(restored.levels[0].completed,true);
  assert.equal(restored.levels[1].unlocked,true);
  assert.equal(restored.activeLevelId,restored.levels[1].id);
  assert.equal(restored.levels[1].environment,"snow");
});

test("campaign cannot delete its final remaining level",()=>{
  const campaign=createGameCampaign();
  assert.throws(()=>removeGameLevel(campaign,campaign.levels[0].id),/at least one level/);
});
\n\ntest("Game Studio project specification preserves the full expandable level campaign",async()=>{\n const {createGameProjectSpec}=await import("../src/studios/GameCreationArchitecture.js");\n let campaign=createGameCampaign({title:"The Long Journey"});\n campaign=addGameLevel(campaign,{title:"The Frozen Pass",environment:"snowfield",objective:"Reach the mountain gate"});\n const spec=createGameProjectSpec({title:"The Long Journey",brief:"An original adventure game",levelCampaign:campaign});\n assert.equal(spec.levelCampaign.levels.length,2);\n assert.equal(spec.levelCampaign.levels[1].environment,"snowfield");\n assert.equal(spec.levelCampaignValidation.valid,true);\n});\n\ntest("Game Creation workspace exposes add, edit, remove and creator stop controls for levels",async()=>{\n const {readFile}=await import("node:fs/promises");\n const source=await readFile(new URL("../src/studios/GameProductionWorkspace.jsx",import.meta.url),"utf8");\n for(const marker of ["nyx-game-level-builder","nyx-level-title","nyx-level-objective","Add next level","Remove selected level","I am happy with this number of levels","game-level-campaign"]) assert.ok(source.includes(marker), "missing level campaign feature: "+marker);\n});\n