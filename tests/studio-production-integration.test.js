import test from "node:test";
import assert from "node:assert/strict";
import { STUDIO_EXECUTION_ROUTES, getStudioExecutionRoute, selectStudioHandoffAssets } from "../src/studios/StudioExecutionPipeline.js";
const expected=["film","music","books","voice","games","marketing","characters","audio","animation","comedy","audiobooks","research"];
test("all twelve studios have a mounted execution route and at least one operation",()=>{
 assert.deepEqual(Object.keys(STUDIO_EXECUTION_ROUTES).sort(),expected.slice().sort());
 for(const id of expected){const route=STUDIO_EXECUTION_ROUTES[id];assert.ok(route.component,id+" component");assert.ok(route.engineModule,id+" engine");assert.ok(route.operations.length,id+" operations");assert.equal(getStudioExecutionRoute({studioId:id,operation:route.operations[0]}),route);}
});
test("only quality-cleared upstream assets can cross a studio handoff",()=>{
 const operation={studioId:"film",operation:"create_timeline",dependsOn:["music","research","characters"]};
 const assets=[
  {id:"music-ok",studio_id:"music",metadata:{handoffReady:true,qualityStatus:"verified"}},
  {id:"research-only",studio_id:"research",metadata:{handoffReady:true,qualityStatus:"reference_only"}},
  {id:"character-blocked",studio_id:"characters",metadata:{handoffReady:false,qualityStatus:"verified"}},
  {id:"other-studio",studio_id:"games",metadata:{handoffReady:true,qualityStatus:"verified"}}
 ];
 assert.deepEqual(selectStudioHandoffAssets(operation,assets).map(x=>x.id),["music-ok"]);
});
