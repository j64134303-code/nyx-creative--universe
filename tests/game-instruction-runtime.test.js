import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createGameHtml } from "../src/studios/GameStudioEngine.js";
import { normalizeInstructionGameDesign } from "../src/studios/GameInstructionRuntime.js";
import { createGameProjectSpec, assessGameBuildRequirements } from "../src/studios/GameCreationArchitecture.js";

const scenarios=[
 {title:"Night Shift Hospital",brief:"Explore an abandoned hospital, avoid the night guard, collect patient files and unlock the emergency exit.",design:{world:"Abandoned hospital",entities:[{id:"guard",name:"Night guard",kind:"enemy",x:600,y:180},{id:"file",name:"Patient files",kind:"item",x:280,y:250},{id:"exit",name:"Emergency exit",kind:"goal",x:870,y:450}],objectives:["Collect patient files","Reach emergency exit"],mechanics:["stealth","hide","interact"]}},
 {title:"Coastal Rescue",brief:"Rescue stranded people along a storm-damaged coast while avoiding dangerous waves.",design:{world:"Storm-damaged coastline",entities:[{id:"survivor",name:"Stranded survivor",kind:"npc",x:720,y:200},{id:"flare",name:"Rescue flare",kind:"item",x:220,y:390},{id:"boat",name:"Rescue boat",kind:"goal",x:850,y:450}],objectives:["Find rescue flare","Reach survivor","Return to rescue boat"],mechanics:["rescue","navigation","weather"]}},
 {title:"Museum Mystery",brief:"Investigate a museum theft, inspect clues, question a witness and identify the culprit.",design:{world:"After-hours city museum",entities:[{id:"clue",name:"Broken display clue",kind:"item",x:260,y:210},{id:"witness",name:"Museum witness",kind:"npc",x:540,y:300},{id:"door",name:"Evidence archive",kind:"door",x:850,y:170}],objectives:["Inspect display clue","Question witness","Open evidence archive"],mechanics:["investigation","dialogue","deduction"]}}
];

test("custom 2D runtime creates different worlds, entities and objectives from creator designs",()=>{
 const outputs=scenarios.map(s=>createGameHtml({title:s.title,mode:"custom",brief:s.brief,instructions:s.brief,gameDesign:s.design}));
 assert.equal(new Set(outputs).size,scenarios.length);
 for(let i=0;i<scenarios.length;i++){
  assert.match(outputs[i],new RegExp(scenarios[i].design.world.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")));
  for(const entity of scenarios[i].design.entities)assert.ok(outputs[i].includes(entity.name),entity.name+" should be included in generated game");
  for(const objective of scenarios[i].design.objectives)assert.ok(outputs[i].includes(objective),objective+" should be included in generated game");
  const script=outputs[i].match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script,"game must include a runtime script");
  assert.doesNotThrow(()=>new Function(script),"generated game script must parse");
 }
});

test("custom game design is bounded and normalizes unknown entity kinds safely",()=>{
 const design=normalizeInstructionGameDesign({entities:[{name:"Odd relic",kind:"unknown",x:-100}],objectives:["Recover relic"]},"");
 assert.equal(design.entities[0].kind,"decoration");
 assert.equal(design.entities[0].x,20);
 assert.equal(design.objectives[0],"Recover relic");
});


test("plain-language briefs populate a playable scene when no structured design is supplied",()=>{
 const html=createGameHtml({title:"Hospital Escape",mode:"custom",brief:"Explore an abandoned hospital, avoid the guard, collect patient files and unlock the emergency exit."});
 for(const term of ["Guard","File","Exit","collect patient files","unlock the emergency exit"])assert.ok(html.toLowerCase().includes(term.toLowerCase()),term+" should be interpreted from the brief");
});

test("custom genre projects qualify for the generic 2D browser runtime without genre templates",()=>{
 const spec=createGameProjectSpec({title:"Coastal Rescue",brief:"Rescue people on a stormy coast",genres:["rescue"],gameMode:"custom",targetPlatforms:["browser"]});
 const assessment=assessGameBuildRequirements(spec);
 assert.equal(assessment.browser2DStarterAvailable,true);
 assert.equal(assessment.requiresEngineAdapter,true);
});


test("creator-directed runtime carries unlimited campaign levels into playable progression and saves the active level",()=>{
 const campaign={version:1,title:"Rescue Campaign",activeLevelId:"level-001",levels:[{id:"level-001",title:"Storm Coast",objective:"Rescue the stranded sailor",environment:"Storm coast",enemies:["Rogue wave"]},{id:"level-002",title:"Lighthouse",objective:"Restore the lighthouse beacon",environment:"Cliffside lighthouse",enemies:["Sea raider"]},{id:"level-003",title:"Harbor",objective:"Bring the rescue boat home",environment:"Fishing harbor",enemies:[]}]};
 const html=createGameHtml({title:"Rescue Campaign",mode:"custom",brief:"A rescue adventure",levelCampaign:campaign,gameDesign:{world:"Storm coast",entities:[{id:"sailor",name:"Stranded sailor",kind:"npc",x:400,y:240}],objectives:["Rescue the stranded sailor"]}});
 for(const value of ["Storm Coast","Lighthouse","Harbor","finishCampaignLevel","campaignCompleted","levelIndex","NYX_GAME_PROGRESS","NYX_GAME_RESTORE_PROGRESS"])assert.ok(html.includes(value),value+" must be part of campaign runtime");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.ok(script,"campaign runtime script must exist");
 assert.doesNotThrow(()=>new Function(script),"campaign runtime script must parse");
});

test("campaign levels contribute their own creator-defined objectives and scene entities",()=>{
 const campaign={activeLevelId:"level-002",levels:[
  {id:"level-001",title:"Opening",objective:"Find the map",environment:"Old station",entities:[{id:"map",name:"Torn map",kind:"item"}]},
  {id:"level-002",title:"Subterranean Vault",objectives:["Disable the alarm","Recover the archive"],environment:"Underground vault",entities:[{id:"alarm",name:"Security alarm",kind:"switch",x:320,y:220},{id:"archive",name:"Hidden archive",kind:"item",x:720,y:320}]}
 ]};
 const html=createGameHtml({title:"Vault Mystery",mode:"custom",brief:"Investigate a hidden vault",gameDesign:{world:"City",entities:[],objectives:["Explore"]},levelCampaign:campaign});
 for(const value of ["Subterranean Vault","Underground vault","Disable the alarm","Recover the archive","Security alarm","Hidden archive",'"id":"alarm"','"id":"archive"'])assert.ok(html.includes(value),value+" must be included in the generated campaign");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"level-specific runtime must parse");
});

test("creator-defined stealth uses cover, a hide control and enemy awareness",()=>{
 const html=createGameHtml({title:"Night Watch",mode:"custom",brief:"Sneak past guards and hide behind cover.",gameDesign:{world:"Abandoned station",mechanics:["stealth","hide"],entities:[{id:"guard",name:"Patrol guard",kind:"enemy"},{id:"crate",name:"Storage crate",kind:"cover"}],objectives:["Reach the exit"]}});
 for(const value of ["stealthEnabled","nearbyCover","Visibility:","Hide (near cover)","!hidden"])assert.ok(html.includes(value),value+" must be implemented in the generated game");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"stealth runtime must parse");
});

test("creator-defined investigation and puzzle mechanics implement inventory, evidence, dialogue, locks, switches and hazards",()=>{
 const html=createGameHtml({title:"Evidence Vault",mode:"custom",brief:"Investigate the vault, collect the brass key, question the witness, activate the power switch and unlock the archive door.",gameDesign:{world:"Underground evidence vault",mechanics:["inventory","investigation","dialogue","puzzles"],entities:[
  {id:"key",name:"Brass key",kind:"item",x:120,y:120,evidence:true},
  {id:"witness",name:"Night witness",kind:"npc",x:220,y:120,dialogue:"I saw the archivist enter the east wing.",evidence:true},
  {id:"power",name:"Power switch",kind:"switch",x:320,y:120,linkedTo:"archive"},
  {id:"archive",name:"Archive door",kind:"door",x:420,y:120,requiresItem:"Brass key"},
  {id:"laser",name:"Security laser",kind:"hazard",x:520,y:120,damage:2}
 ],objectives:["Collect the key","Open the archive"]}});
  for(const value of ["inventory=new Set()","evidence=new Set()","Night witness","I saw the archivist","Locked: requires ","Brass key","linkedTo",'!(h.kind==="hazard"',"inventory:[...inventory]","evidence:[...evidence]"])assert.ok(html.includes(value),value+" must be implemented");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"investigation and puzzle runtime must parse");
});

test("creator-configured enemy archetypes use patrol, search, cover, coordination, support and boss phases",()=>{
 const html=createGameHtml({title:"Enemy AI",mode:"custom",brief:"A stealth siege",gameDesign:{world:"Fortress",mechanics:["stealth"],entities:[
  {id:"patrol",name:"Patrol",kind:"enemy",enemyType:"patrol",patrolPoints:[{x:100,y:100},{x:300,y:100}]},
  {id:"ambush",name:"Ambusher",kind:"enemy",enemyType:"ambusher",health:8},
  {id:"heavy",name:"Heavy",kind:"enemy",enemyType:"heavy",health:20},
  {id:"medic",name:"Support",kind:"enemy",enemyType:"support",supportRadius:220},
  {id:"boss",name:"Warden",kind:"enemy",enemyType:"boss",health:60,damage:5},
  {id:"cover",name:"Stone wall",kind:"cover",x:200,y:120,width:80,height:30}
 ]}});
 for(const value of ["function lineBlocked(","e.state=\"hunt\"","e.state=\"search\"","e.state=\"patrol\"","e.patrolPoints","type===\"ambusher\"","type===\"support\"","type===\"boss\"","e.phase","e.lastKnown","supportRadius","lastKnown:e.lastKnown","entity.phase=clamp(saved.phase"])assert.ok(html.includes(value),value+" must be implemented");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"enemy AI runtime must parse");
});

test("enemy combat is challenging, scales by campaign level and supports ranged attacks",()=>{
 const campaign={activeLevelId:"level-003",levels:[
  {id:"level-001",title:"Opening",objective:"Survive",enemies:[{id:"guard-one",name:"Guard",health:4,damage:1,speed:1,attackCooldown:90}]},
  {id:"level-002",title:"Escalation",objective:"Survive",enemies:[{id:"hunter-two",name:"Hunter",health:5,damage:2,speed:1.2}]},
  {id:"level-003",title:"Siege",objective:"Survive",enemies:[{id:"sniper-three",name:"Sniper",enemyType:"ranged",health:8,damage:3,speed:1.5,attackRange:360,attackCooldown:45},{id:"brute-three",name:"Brute",health:12,damage:4,speed:1.1}]}
 ]};
 const html=createGameHtml({title:"Siege Test",mode:"custom",brief:"Survive the siege",gameDesign:{world:"Fortress",objectives:["Survive"],mechanics:["combat"],lives:10},levelCampaign:campaign});
 for(const value of ["levelMultiplier=1+levelIndex*0.14","enemy.health=Math.ceil(enemy.health*enemy.levelMultiplier)","enemy.damage=Math.ceil(enemy.damage*enemy.levelMultiplier)","enemy.attackCooldown=Math.max(20",'enemyType==="ranged"',"projectiles.push","Enemy projectile hit","target.health=Math.max(0,target.health-weapon.damage)",'id="attack"',"health:e.health","entity.health=clamp(saved.health"])assert.ok(html.includes(value),value+" must be implemented");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"escalating enemy combat runtime must parse");
});

test("campaign advancement requires matching creator-defined objectives and persists their progress",()=>{
 const html=createGameHtml({title:"Objective Test",mode:"custom",brief:"Collect the brass key, question the witness, defeat the guard and unlock the archive.",gameDesign:{world:"Evidence vault",entities:[
  {id:"key",name:"Brass key",kind:"item"},
  {id:"witness",name:"Night witness",kind:"npc",dialogue:"I saw the guard."},
  {id:"guard",name:"Night guard",kind:"enemy"},
  {id:"archive",name:"Archive door",kind:"door",requiresItem:"Brass key"}
 ],objectives:["Collect the key","Question the witness","Defeat the guard","Unlock the archive"]}});
 for(const value of ["objectiveDone=new Set()","function markObjectiveProgress(entity,verb)","objectiveDone.size>=objectives.length","objectiveDone:[...objectiveDone]","new Set(data.objectiveDone"])assert.ok(html.includes(value),value+" must be implemented");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"objective progression script must parse");
});

test("solid creator-defined obstacles block player movement, sight lines and enemy projectiles",()=>{
 const html=createGameHtml({title:"Fortress Passage",mode:"custom",brief:"Cross a guarded fortress using solid cover.",gameDesign:{world:"Fortress",mechanics:["stealth","combat"],entities:[
  {id:"wall",name:"Stone wall",kind:"cover",x:240,y:180,width:100,height:40},
  {id:"gate",name:"Reinforced gate",kind:"door",x:420,y:180,width:48,height:90,solid:true},
  {id:"sniper",name:"Tower sniper",kind:"enemy",enemyType:"sniper",x:700,y:180}
 ],objectives:["Reach the gate"]}});
  for(const value of ["function canOccupy(","function movePlayer(","movePlayer(dx/len*moveSpeed,dy/len*moveSpeed)",'o.solid||o.kind==="cover"',"shot.life=0",'"solid":true'])assert.ok(html.includes(value),value+" must be implemented");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"solid collision runtime must parse");
});

test("enemy navigation finds routes around solid creator-defined obstacles and moves without crossing them",()=>{
 const html=createGameHtml({title:"Fortress Hunt",mode:"custom",brief:"Escape the fortress while hunters navigate around walls.",gameDesign:{world:"Fortress",entities:[
  {id:"wall",name:"Fortress wall",kind:"cover",x:350,y:100,width:90,height:340},
  {id:"hunter",name:"Pursuit hunter",kind:"enemy",x:650,y:240,enemyType:"hunter"},
  {id:"gate",name:"Exit gate",kind:"door",x:860,y:240,width:40,height:70,solid:true}
 ],objectives:["Reach exit gate"]}});
 for(const value of ["function enemyPathStep(","function moveEnemy(","enemy.pathCache","enemy.pathGoal","let routeTarget={x:tx,y:ty}","routeTarget=enemyPathStep(e,tx,ty)","moveEnemy(e,targetDx/targetDistance*speed,targetDy/targetDistance*speed)"])assert.ok(html.includes(value),value+" must be implemented");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"obstacle-aware enemy navigation must parse");
});

test("creator-defined weapon configuration controls melee and ranged combat",()=>{
 const html=createGameHtml({title:"Custom Arsenal",mode:"custom",brief:"Defeat the sentries.",gameDesign:{world:"Training arena",weapon:{name:"Pulse bow",mode:"ranged",damage:4,range:420,cooldown:24,projectileSpeed:9},entities:[{id:"sentry",name:"Sentry",kind:"enemy",x:400,y:240,health:12}],objectives:["Defeat sentry"]}});
 for(const value of ['Pulse bow','"mode":"ranged"','"damage":4','"range":420','"projectileSpeed":9',"playerShots=[]","playerShots.push","function weaponHitMessage","shot.damage","#8de8ff"])assert.ok(html.includes(value),value+" must be part of configurable combat");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"configurable weapon runtime must parse");
});

test("creator-defined traps and fictional landmines trigger with configured damage and persist state",()=>{
 const html=createGameHtml({title:"Minefield Escape",mode:"custom",brief:"Cross a minefield, avoid hidden landmines and disarm tripwire traps.",gameDesign:{world:"Abandoned perimeter",entities:[
  {id:"mine-a",name:"Hidden landmine",kind:"mine",x:300,y:220,damage:3,triggerRadius:44,blastRadius:90,hidden:true,oneShot:true},
  {id:"wire-a",name:"Tripwire trap",kind:"trap",x:520,y:260,damage:2,triggerRadius:22,hidden:false,oneShot:false,cooldown:120},
  {id:"fire-a",name:"Burning floor",kind:"hazard",x:700,y:300,damage:1}
 ],objectives:["Cross the minefield"]}});
 for(const value of ["mine","trap","triggerRadius:clamp","blastRadius:clamp","h.armed!==false","h.oneShot!==false","h.lastTriggered","enemyTrigger","disarmed","armed:e.armed","saved.armed","h.kind===\"mine\"","h.kind===\"trap\""])assert.ok(html.includes(value),value+" must be implemented in the game runtime");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"trap and mine runtime must parse");
});

test("enemy squads can prepare ambushes, flank and re-arm creator-placed traps",()=>{
 const html=createGameHtml({title:"Coordinated Siege",mode:"custom",brief:"A commander coordinates an ambush while flanking hunters and a trapper guard the courtyard.",gameDesign:{world:"Fortified courtyard",entities:[
  {id:"commander",name:"Squad commander",kind:"enemy",enemyType:"commander",supportRadius:240},
  {id:"ambusher",name:"Ambush hunter",kind:"enemy",enemyType:"ambusher",ambushPoint:{x:420,y:220},flankSide:"left"},
  {id:"flanker",name:"Flanking hunter",kind:"enemy",enemyType:"flanker",flankSide:"right"},
  {id:"trapper",name:"Trap setter",kind:"enemy",enemyType:"trapper"},
  {id:"mine",name:"Courtyard mine",kind:"mine",x:460,y:260,armed:false}
 ],objectives:["Escape the courtyard"]}});
 for(const value of ["prepare-ambush","ambushPoint","ambushReady","type===\"flanker\"","ally.state=ally.enemyType===\"flanker\"?\"flank\":\"search\"","type===\"trapper\"","trap.armed=true","flankSide"])assert.ok(html.includes(value),value+" must be implemented in tactical enemy AI");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"tactical enemy plan runtime must parse");
});

test("creator-designed planes, trains and marine squads are inferred and playable",()=>{
 const design=normalizeInstructionGameDesign({entities:[
  {id:"plane",name:"Rescue plane",kind:"vehicle",vehicleType:"aircraft",x:180,y:180,vehicleSpeed:8},
  {id:"train",name:"Armored train",kind:"vehicle",vehicleType:"train",x:500,y:300,vehicleSpeed:6},
  {id:"marine",name:"Marine scout",kind:"enemy",enemyType:"marine",x:700,y:220}
 ],objectives:["Board rescue plane","Reach the station"]},"");
 assert.equal(design.entities[0].vehicleType,"aircraft");
 assert.equal(design.entities[1].vehicleType,"train");
 assert.equal(design.entities[2].enemyType,"marine");
 assert.equal(design.entities[2].supportRadius,260);
 const inferred=normalizeInstructionGameDesign({},"Fly a plane to the station, board a train and evade marine patrols.");
 assert.ok(inferred.entities.some(e=>e.kind==="vehicle"&&/plane/i.test(e.name)));
 assert.ok(inferred.entities.some(e=>e.kind==="vehicle"&&/train/i.test(e.name)));
 assert.ok(inferred.entities.some(e=>e.kind==="enemy"&&/marine/i.test(e.name)));
 const html=createGameHtml({title:"Sky Rail Rescue",mode:"custom",brief:"Board the rescue plane and reach the train.",gameDesign:{world:"Coastal airfield",entities:design.entities,objectives:["Board rescue plane"]}});
  for(const value of ["vehicleType","vehicleSpeed","Boarded ","Exited ","activeVehicle","driven.vehicleSpeed",'kind==="vehicle"'])assert.ok(html.includes(value),value+" must be supported by the playable runtime");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"vehicle and marine runtime must parse");
});

test("smart glasses, binocular zoom, night vision and temporary wall scan are configurable and saved",()=>{
 const html=createGameHtml({title:"Night Operations",mode:"custom",brief:"Use smart glasses, binoculars, night vision and a scanner to reveal enemies behind walls.",gameDesign:{world:"Dark research facility",equipment:{smartGlasses:true,binocularRange:3,nightVision:true,xrayRange:420,scanDuration:240,scanCooldown:600},mechanics:["night vision","binoculars","smart glasses","wall scan"],entities:[
  {id:"wall",name:"Concrete wall",kind:"cover",x:380,y:150,width:90,height:240},
  {id:"hidden-guard",name:"Hidden guard",kind:"enemy",x:600,y:230,enemyType:"marine"}
 ],objectives:["Scan and identify the hidden guard"]}});
  for(const value of ['"binocularRange":3','"nightVision":true','"xrayRange":420',"smartHud=true","binoculars=false","nightVision=false","xrayUntil=0","NYX GLASS HUD","NIGHT VISION","SCAN · ","NYX_GAME_PROGRESS_RESTORED",'id="glasses"','id="binoculars"','id="nightvision"','id="scan"',"lineBlocked(player.x,player.y,e.x+e.w/2,e.y+e.h/2)","const radius=112,zoom=2.35","lensCtx.drawImage(canvas,0,0)","canvas.addEventListener(\"pointermove\"","HAZARD · ","scanRadius"])assert.ok(html.includes(value),value+" must be implemented");
 assert.ok(html.includes("activeVehicle,smartHud,binoculars,nightVision,xrayUntil,lastScan"),"equipment and vehicle state must persist");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"equipment runtime must parse");
});


test("aircraft support altitude controls and persisted flight state",()=>{
 const design=normalizeInstructionGameDesign({entities:[
  {id:"rescue-plane",name:"Rescue plane",kind:"vehicle",vehicleType:"aircraft",x:180,y:180,vehicleSpeed:8,maxAltitude:90}
 ],objectives:["Fly to the landing zone"]},"");
 const html=createGameHtml({title:"Air Rescue",mode:"custom",brief:"Fly the rescue aircraft over obstacles.",gameDesign:{world:"Coastal airspace",entities:design.entities,objectives:design.objectives}});
 for(const value of ['vehicleType==="aircraft"','keys.has("q")','keys.has("e")','maxAltitude||100','ALT ','altitude:e.altitude','routeIndex:e.routeIndex'])assert.ok(html.includes(value),value+" must be supported by aircraft flight");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"aircraft flight runtime must parse");
});

test("trains follow creator-authored rail routes and friendly marine squads protect the player",()=>{
 const design=normalizeInstructionGameDesign({entities:[
  {id:"armored-train",name:"Armored train",kind:"vehicle",vehicleType:"train",x:120,y:300,routePoints:[{x:140,y:320},{x:400,y:320},{x:700,y:240}],vehicleSpeed:5},
  {id:"marine-ally",name:"Marine teammate",kind:"ally",enemyType:"marine",x:180,y:240,damage:2,attackRange:260},
  {id:"hostile",name:"Hostile guard",kind:"enemy",x:600,y:220}
 ],objectives:["Reach the station"]},"");
 assert.equal(design.entities[0].routePoints.length,3);
 assert.equal(design.entities[1].kind,"ally");
 const inferred=normalizeInstructionGameDesign({},"Join the friendly marines and escort them past enemy guards.");
 assert.ok(inferred.entities.some(e=>e.kind==="ally"&&/friendly marine/i.test(e.name)));
 assert.equal(inferred.entities.some(e=>e.kind==="enemy"&&/marine/i.test(e.name)),false);
 const html=createGameHtml({title:"Armored Rail Escort",mode:"custom",brief:"Ride the train with friendly marines.",gameDesign:{world:"Mountain railway",entities:design.entities,objectives:design.objectives}});
 for(const value of ['vehicleType==="train"','routePoints','Train reached the end of its route','follows its rail route','kind==="ally"'," covers you · hit ",'kind==="vehicle"&&e.vehicleType==="train"'])assert.ok(html.includes(value),value+" must be supported by rail and squad gameplay");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"rail and allied squad runtime must parse");
});


test("creator-configured allied squads accept follow, hold, defend and attack orders and persist them",()=>{
 const html=createGameHtml({title:"Squad Command Test",mode:"custom",brief:"Lead a friendly marine squad.",gameDesign:{world:"Harbor",entities:[{id:"marine",name:"Marine teammate",kind:"ally",x:220,y:240},{id:"guard",name:"Harbor guard",kind:"enemy",x:600,y:240}],objectives:["Defeat the harbor guard"]}});
 for(const value of ['data-command="follow"','data-command="hold"','data-command="defend"','data-command="attack"','function setAllyCommand(command)','allyCommand==="follow"','allyCommand==="hold"','allyCommand==="defend"','allyCommand==="attack"','allyCommand,allyDefendPoint','Squad order:'])assert.ok(html.includes(value),value+" must be available to the player");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"squad command runtime must parse");
});

test("creator-configured enemies receive independent hold, guard, retreat and patrol orders",()=>{
 const html=createGameHtml({title:"Enemy Command Test",mode:"custom",brief:"Defend the fortress against an organized enemy squad.",gameDesign:{world:"Fortress",entities:[
  {id:"holder",name:"Gate sentinel",kind:"enemy",command:"hold"},
  {id:"guard",name:"Courtyard guard",kind:"enemy",command:"guard",guardPoint:{x:240,y:180}},
  {id:"retreater",name:"Tactical retreat",kind:"enemy",command:"retreat",retreatAt:35},
  {id:"patroller",name:"Route patrol",kind:"enemy",command:"patrol",patrolPoints:[{x:100,y:100},{x:300,y:100}]}
 ],objectives:["Reach the fortress"]}});
 for(const value of ['"command":"hold"','order==="hold"','order==="guard"','order==="retreat"','order==="patrol"','command:e.command','if(saved.command)entity.command=saved.command'])assert.ok(html.includes(value),value+" must drive enemy behavior and persistence");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"enemy command runtime must parse");
});

test("train routes preserve station and cargo stops and aircraft can complete landing-zone objectives",()=>{
 const design=normalizeInstructionGameDesign({entities:[
  {id:"train",name:"Freight train",kind:"vehicle",vehicleType:"train",routePoints:[{x:120,y:300},{x:420,y:300,station:"East Station",cargo:"medical supplies"}]},
  {id:"station",name:"East Station",kind:"station",x:420,y:300},
  {id:"plane",name:"Rescue aircraft",kind:"vehicle",vehicleType:"aircraft",x:180,y:180},
  {id:"runway",name:"Coastal runway",kind:"landingZone",x:760,y:180}
 ],objectives:["Arrive at East Station","Land at the coastal runway"]},"");
 assert.equal(design.entities[0].routePoints[1].station,"East Station");
 assert.equal(design.entities[0].routePoints[1].cargo,"medical supplies");
 assert.equal(design.entities[1].kind,"station");
 assert.equal(design.entities[3].kind,"landingZone");
 const html=createGameHtml({title:"Air Rail Mission",mode:"custom",brief:"Deliver medical supplies by train and land the rescue aircraft.",gameDesign:{world:"Coastal transport network",entities:design.entities,objectives:design.objectives}});
 for(const value of ["Train arrived at ","Cargo delivered: ",'e.kind==="station"','target.kind==="landingZone"',"Aircraft landed at ","Approach the landing zone at low altitude"])assert.ok(html.includes(value),value+" must be implemented");
 const script=html.slice(html.indexOf("<script>")+8,html.indexOf("</script>"));
 assert.doesNotThrow(()=>new Function(script),"vehicle mission runtime must parse");
});

test("creator-directed games embed separate progress identities even when titles match", () => {
 const first=createGameHtml({title:"Same Adventure",mode:"custom",brief:"Explore the valley and reach the beacon.",gameInstanceId:"save-slot-one"});
 const second=createGameHtml({title:"Same Adventure",mode:"custom",brief:"Explore the valley and reach the beacon.",gameInstanceId:"save-slot-two"});
 assert.ok(first.includes('"gameInstanceId":"save-slot-one"'));
 assert.ok(second.includes('"gameInstanceId":"save-slot-two"'));
 assert.match(first,/nyx\.game\.progress\."\+String\(C\.title\|\|"game"\)\.replace[\s\S]{0,180}C\.gameInstanceId\|\|"default"/);
 assert.match(first,/NYX_GAME_STORAGE_SAVE/);
 assert.match(first,/NYX_GAME_STORAGE_LOAD/);
 assert.notEqual(first,second,"separate game runs must embed distinct save identities");
});


test("Lanterns Below remains a test fixture and never leaks into unrelated creator game briefs",()=>{
 const creatorGames=[
  {title:"Orbit Garden",brief:"Grow a floating botanical sanctuary among small planets.",design:{world:"Zero-gravity orbital greenhouse",mechanics:["gardening","gravity-shift","resource-management"],entities:[{id:"seed",name:"Moonflower seed",kind:"item",x:180,y:180},{id:"garden",name:"Orbital planter",kind:"switch",x:420,y:220},{id:"habitat",name:"Glass habitat",kind:"goal",x:760,y:300}],objectives:["Plant the moonflower seed","Stabilize the orbital planter","Restore the glass habitat"]}},
  {title:"Neon Beat Circuit",brief:"Play a futuristic rhythm challenge across a neon sound arena.",design:{world:"Neon sound arena",mechanics:["rhythm","timing","combo-scoring"],entities:[{id:"beat-core",name:"Pulse core",kind:"item",x:220,y:200},{id:"mix-console",name:"Beat console",kind:"switch",x:520,y:220},{id:"finale",name:"Encore portal",kind:"goal",x:820,y:300}],objectives:["Collect the pulse core","Activate the beat console","Reach the encore portal"]}}
 ];
 const html=creatorGames.map(game=>createGameHtml({title:game.title,mode:"custom",brief:game.brief,instructions:game.brief,gameDesign:game.design}));
 assert.notEqual(html[0],html[1],"different creator briefs must not collapse into one default game");
 for(let i=0;i<creatorGames.length;i++){
  const game=creatorGames[i],output=html[i];
  assert.ok(output.includes(game.design.world),game.design.world+" must remain the authored world");
  for(const entity of game.design.entities)assert.ok(output.includes(entity.name),entity.name+" must remain in its own game");
  for(const objective of game.design.objectives)assert.ok(output.includes(objective),objective+" must remain in its own game");
  assert.doesNotMatch(output,/Lanterns Below|Sunken Archive|brass key|signal flare|archive warden|floodgate/i,"the Lanterns Below test fixture must not become a default design");
  const script=output.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script,"creator game must include its own playable runtime");
  assert.doesNotThrow(()=>new Function(script),"creator game runtime must parse");
 }
});


test("generic campaign placeholders inherit every creator objective and numbered items match only their own objective", () => {
 const brief = "Find radio signal fragment 1, find radio signal fragment 2, find radio signal fragment 3, solve the lighthouse signal puzzle and open the lighthouse gate.";
 const design = {
  world: "Misty island with lighthouse",
  entities: [
   { id: "fragment-1", name: "Radio signal fragment 1", kind: "item", x: 200, y: 150 },
   { id: "fragment-2", name: "Radio signal fragment 2", kind: "item", x: 300, y: 250 },
   { id: "fragment-3", name: "Radio signal fragment 3", kind: "item", x: 400, y: 350 },
   { id: "puzzle", name: "Lighthouse signal puzzle", kind: "switch", requiresItems: ["Radio signal fragment 1", "Radio signal fragment 2", "Radio signal fragment 3"], grantsItem: "Lighthouse frequency code" },
   { id: "gate", name: "Lighthouse gate", kind: "door", requiresItem: "Lighthouse frequency code" }
  ],
  objectives: [
   "Find radio signal fragment 1",
   "Find radio signal fragment 2",
   "Find radio signal fragment 3",
   "Solve the lighthouse signal puzzle",
   "Open the lighthouse gate"
  ]
 };
 const html = createGameHtml({
  title: "Signal in the Fog",
  mode: "custom",
  brief,
  gameDesign: design,
  levelCampaign: { version: 1, title: "Signal in the Fog", activeLevelId: "level-001", levels: [{ id: "level-001", title: "Level 1", objective: "Complete the level objective.", environment: "Misty island" }] }
 });
 const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
 assert.ok(script);
 assert.match(script, /genericObjective/);
 assert.match(script, /objectives:levelObjectives/);
 assert.match(script, /entityNumbers=\(name\+" "\+id\)\.match/);
 assert.match(script, /objectiveNumbers=objective\.match/);
 assert.match(html, /id="attack" hidden/);
 assert.doesNotMatch(html, /data-command="(?:follow|hold|defend|attack)"/);
 assert.match(html, /data-key="q" hidden/);
 assert.doesNotMatch(html, /id="action" hidden/);
 assert.doesNotThrow(() => new Function(script));
});


test("Games workspace preserves planner project_name and control instructions", () => {
 const workspaceSource = readFileSync(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
 assert.match(workspaceSource, /p\.project_name/);
 assert.match(workspaceSource, /p\.projectName/);
 assert.match(workspaceSource, /p\.controls/);
 assert.match(workspaceSource, /buildGameControlInstructions/);
 assert.match(workspaceSource, /requirePlayerGuidance:true/);
});

test("coarse planner objectives expand into atomic fragment, puzzle and gate steps",()=>{
 const brief="I want to make a little adventure game called Signal in the Fog. Find three pieces of a broken radio signal, solve a puzzle in the island environment, and open the lighthouse gate.";
 const plannerDesign={
  world:"Misty island with lighthouse",
  entities:[
   {id:"fragment-1",name:"Radio signal fragment 1",kind:"item",x:275,y:350},
   {id:"fragment-2",name:"Radio signal fragment 2",kind:"item",x:380,y:140},
   {id:"fragment-3",name:"Radio signal fragment 3",kind:"item",x:485,y:350},
   {id:"gate",name:"Lighthouse gate",kind:"door",x:865,y:235,requiresItem:"Lighthouse frequency code"},
   {id:"puzzle",name:"Lighthouse signal puzzle",kind:"switch",x:720,y:350,requiresItems:["Radio signal fragment 1","Radio signal fragment 2","Radio signal fragment 3"],grantsItem:"Lighthouse frequency code"}
  ],
  objectives:["collect three radio pieces","solve island puzzle","open lighthouse gate"]
 };
 const design=normalizeInstructionGameDesign(plannerDesign,brief);
 assert.deepEqual(design.objectives,[
  "Find radio signal fragment 1",
  "Find radio signal fragment 2",
  "Find radio signal fragment 3",
  "Solve the lighthouse signal puzzle",
  "Open the lighthouse gate"
 ]);
 const html=createGameHtml({title:"Signal in the Fog",mode:"custom",brief,gameDesign:plannerDesign});
 const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1]||"";
 assert.ok(script.includes('entityNumbers=(name+" "+id).match(/[0-9]+/g)'),"generated runtime must preserve numeric entity matching and entity ID fallback");
 assert.ok(script.includes("switch:/activate|disable|turn|restore|power|deactivate|solve|assemble/"),"puzzle switches must accept solve objectives");
 assert.doesNotThrow(()=>new Function(script));
});



test("numbered creator item IDs advance only their matching numbered objective", () => {
 const html=createGameHtml({
  title:"Signal in the Fog",
  mode:"custom",
  brief:"Find radio signal fragment 1, find radio signal fragment 2 and find radio signal fragment 3.",
  gameDesign:{world:"Misty island",entities:[],objectives:["Find radio signal fragment 1","Find radio signal fragment 2","Find radio signal fragment 3"]}
 });
 const script=html.split("<script>")[1]?.split("</script>")[0];
 assert.ok(script,"creator game must include its runtime");
 const matcherStart=script.indexOf("function markObjectiveProgress(entity,verb){");
 const matcherEnd=script.indexOf("function enterLinkedCampaignLevel",matcherStart);
 const declaration=matcherStart>=0&&matcherEnd>matcherStart?script.slice(matcherStart,matcherEnd):"";
 assert.ok(declaration,"generated game must include the shared objective matcher");
 const objectives=["Find radio signal fragment 1","Find radio signal fragment 2","Find radio signal fragment 3"];
 const objectiveDone=new Set();
 const mark=new Function("objectives","objectiveDone",declaration+"; return markObjectiveProgress;")(objectives,objectiveDone);
 mark({id:"brief-radio-signal-fragment-1",kind:"item"});
 assert.deepEqual([...objectiveDone],[0],"fragment 1 must complete objective 1 only");
 mark({id:"brief-radio-signal-fragment-2",kind:"item"});
 assert.deepEqual([...objectiveDone],[0,1],"fragment 2 must complete objective 2 without changing objective 1");
 mark({id:"brief-radio-signal-fragment-3",kind:"item"});
 assert.deepEqual([...objectiveDone],[0,1,2],"fragment 3 must complete objective 3");
});
