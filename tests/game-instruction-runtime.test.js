import test from "node:test";
import assert from "node:assert/strict";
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
 assert.equal(assessment.requiresEngineAdapter,false);
});
