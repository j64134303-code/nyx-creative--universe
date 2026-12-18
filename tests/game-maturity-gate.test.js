import test from "node:test";
import assert from "node:assert/strict";
import { applyGameMaturityGate } from "../src/studios/GameMaturityGate.js";
import { createGameAdaptationHtml } from "../src/studios/GameAdaptationEngine.js";

test("unrated general games do not receive a maturity gate",()=>{
 const html=applyGameMaturityGate("<html><body><main>Play</main></body></html>",{});
 assert.doesNotMatch(html,/nyx-maturity-gate/);
});
test("mature games receive a blocking self-attested age gate and leave action",()=>{
 const html=applyGameMaturityGate("<html><body><main>Play</main></body></html>",{title:"Night story",adultGame:true,ageRating:"18+",contentDescriptors:["nudity","sexual-themes"]});
 assert.match(html,/role="dialog"/);
 assert.match(html,/I meet the age requirement/);
 assert.match(html,/Leave game/);
 assert.match(html,/nudity, sexual themes/);
 assert.match(html,/<main>Play<\/main>/);
});
test("gate safely embeds untrusted title text as JSON data",()=>{
 const html=applyGameMaturityGate("<html><body></body></html>",{title:"</script><script>alert(1)</script>",ageRating:"18+"});
 assert.doesNotMatch(html,/<script>alert\(1\)<\/script>/);
});

test("branching story engine carries scene ratings and asks before entering mature scenes",()=>{
 const html=createGameAdaptationHtml({
  title:"Story",
  scenes:[
   {id:"start",heading:"Start",body:"Opening",choices:[{label:"Continue",next:"adult-scene"}]},
   {id:"adult-scene",heading:"Restricted",body:"Mature story content",ending:true}
  ],
  sceneRatings:[{id:"adult-scene",ageRating:"18+",contentDescriptors:["sexual-themes"],mature:true}]
 });
 assert.match(html,/"id":"adult-scene"[^}]*"ageRating":"18\+"/);
 assert.match(html,/verifiedScenes/);
 assert.match(html,/I meet the age requirement — enter scene/);
 assert.match(html,/Do not enter this scene/);
});
