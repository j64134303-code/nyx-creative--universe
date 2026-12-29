import test from "node:test";
import { createGame3DHtml } from "./Game3DEngine.js";
import { createGameSceneBlueprint, GAME_3D_OBJECT_LIBRARY } from "./GameSceneBuilder.js";
import { createGameProjectSpec } from "./GameCreationArchitecture.js";
import assert from "node:assert/strict";
import {
 createGame3DProfile, createGame3DSceneGraph, validateGame3DSceneGraph,
 addGame3DNode, updateGame3DNode, removeGame3DNode, computeGame3DWorldTransforms,
 selectGame3DLOD, createGame3DWorldStreamer, createGame3DAnimationMixer, createGame3DRenderBudget, findGame3DPath, computeGame3DAudioAttenuation, createGame3DVehicleController, createGame3DCameraRig
} from "./Game3DSystems.js";

test("3D profile supports open-world production, camera and adaptive high-fidelity settings",()=>{
 const profile=createGame3DProfile({renderer:"webgpu",pipeline:"deferred",camera:"first-person",worldType:"open-world",quality:"ultra",targetFrameRate:120,features:["water","vehicles"]});
 assert.equal(profile.renderer,"webgpu");assert.equal(profile.camera,"first-person");assert.equal(profile.worldType,"open-world");assert.equal(profile.worldStreaming,true);assert.equal(profile.targetFrameRate,120);assert.deepEqual(profile.features,["water","vehicles"]);
});
test("scene graph normalizes PBR material, mesh, physics and lighting components",()=>{
 const scene=createGame3DSceneGraph({nodes:[{id:"hero",type:"character",components:{mesh:{primitive:"capsule",assetId:"hero.glb"},material:{baseColor:"#ff0000",metallic:.8,roughness:.2},rigidBody:{type:"dynamic",mass:4},collider:{shape:"capsule"},light:{type:"point",intensity:3}}}]});
 const hero=scene.nodes[0];assert.equal(hero.components.mesh.assetId,"hero.glb");assert.equal(hero.components.material.metallic,.8);assert.equal(hero.components.rigidBody.mass,4);assert.equal(hero.transform.position.x,0);
});
test("hierarchical transforms compose parent scale, rotation and translation",()=>{
 const scene=createGame3DSceneGraph({nodes:[{id:"root",transform:{position:{x:10,y:0,z:0},scale:{x:2,y:2,z:2}}},{id:"child",parentId:"root",transform:{position:{x:3,y:1,z:0}}}]});
 const world=computeGame3DWorldTransforms(scene);assert.deepEqual(world.child.position,{x:16,y:2,z:0});assert.deepEqual(world.child.scale,{x:2,y:2,z:2});
});
test("scene graph rejects hierarchy cycles and edits nodes safely",()=>{
 const invalid=validateGame3DSceneGraph({nodes:[{id:"a",parentId:"b"},{id:"b",parentId:"a"}]});assert.equal(invalid.valid,false);
 const added=addGame3DNode({nodes:[{id:"root"}]},{id:"child",parentId:"root"});assert.equal(added.ok,true);
 const updated=updateGame3DNode(added.scene,"child",{name:"Updated"});assert.equal(updated.scene.nodes[1].name,"Updated");
 const removed=removeGame3DNode(updated.scene,"root");assert.equal(removed.nodes.length,0);
});
test("scene graph node limit and duplicate IDs are guarded",()=>{
 const scene=createGame3DSceneGraph({nodes:[{id:"same"},{id:"same"},{id:"another"}]});assert.equal(scene.nodes.length,2);
 const full={nodes:Array.from({length:10000},(_,i)=>({id:"n"+i}))};assert.equal(addGame3DNode(full,{id:"extra"}).reason,"scene-node-budget-exceeded");
});
test("LOD selector selects progressively simpler distance levels",()=>{
 assert.equal(selectGame3DLOD(5,[20,60,140]),0);assert.equal(selectGame3DLOD(45,[20,60,140]),1);assert.equal(selectGame3DLOD(200,[20,60,140]),3);
});
test("world streamer maintains bounded resident chunks and reports evictions",()=>{
 const stream=createGame3DWorldStreamer({maxResidentChunks:2});stream.load("a",{terrain:1});stream.load("b",{terrain:2});const third=stream.load("c",{terrain:3});
 assert.equal(stream.size,2);assert.equal(stream.has("a"),false);assert.deepEqual(third.evicted,["a"]);assert.deepEqual(stream.drainEvicted(),["a"]);assert.deepEqual(stream.get("b"),{terrain:2});
});
test("animation mixer interpolates clip tracks, supports pause and looping",()=>{
 const mixer=createGame3DAnimationMixer([{id:"walk",duration:2,tracks:[{target:"hip",property:"rotationY",keys:[{time:0,value:0},{time:2,value:10}]}]}]);
 assert.equal(mixer.play("walk",{fadeSeconds:1}).ok,true);mixer.update(.25);mixer.update(.25);mixer.update(.25);mixer.update(.25);assert.equal(mixer.getPose().tracks[0].value,5);mixer.pause();mixer.update(.5);assert.equal(mixer.getPose().time,1);mixer.resume();mixer.update(.25);mixer.update(.25);mixer.update(.25);mixer.update(.25);assert.equal(mixer.getPose().time,0);
});
test("render budgets adapt to mobile and device performance tiers",()=>{
 const low=createGame3DRenderBudget({tier:"low"}),mobile=createGame3DRenderBudget({tier:"high",mobile:true}),ultra=createGame3DRenderBudget({tier:"ultra"});
 assert.ok(low.triangles<mobile.triangles);assert.ok(mobile.triangles<ultra.triangles);assert.ok(low.drawCalls>0);
});

test("3D browser build embeds selected camera and graphics profile",()=>{
 const html=createGame3DHtml({title:"Profiled World",threeDProfile:{camera:"top-down",quality:"high",worldType:"open-world",targetFrameRate:120}});
 assert.match(html,/"camera":"top-down"/);assert.match(html,/"quality":"high"/);assert.match(html,/"worldType":"open-world"/);assert.match(html,/qualityScale/);
});
test("3D scene object library includes world, vehicle and interactive prop categories",()=>{
 const scene=createGameSceneBlueprint({objects:[{id:"car",type:"vehicle"},{id:"lake",type:"water"},{id:"gate",type:"portal"},{id:"path",type:"road"}]});
 assert.deepEqual(scene.objects.map(o=>o.type),["vehicle","water","portal","road"]);
 for(const type of ["vehicle","water","portal","road","character","foliage","particle","terrain","trigger"])assert.ok(GAME_3D_OBJECT_LIBRARY.some(item=>item.type===type));
});

test("3D A-star navigation finds a route around blocked cells",()=>{
 const route=findGame3DPath({start:{x:0,y:0,z:0},goal:{x:2,y:0,z:0},blocked:[{x:1,y:0,z:0}]});
 assert.equal(route.ok,true);assert.ok(route.path.length>3);assert.deepEqual(route.path[0],{x:0,y:0,z:0});assert.deepEqual(route.path.at(-1),{x:2,y:0,z:0});
});
test("3D pathfinding stops safely at its search budget",()=>{
 const result=findGame3DPath({start:{x:0,y:0,z:0},goal:{x:100,y:100,z:100},maxVisited:1});
 assert.equal(result.ok,false);assert.equal(result.reason,"search-budget-exceeded");
});
test("spatial audio computes distance falloff and stereo direction",()=>{
 const near=computeGame3DAudioAttenuation({x:0,y:0,z:0},{x:0,y:0,z:0});
 const far=computeGame3DAudioAttenuation({x:0,y:0,z:0},{x:20,y:0,z:0});
 assert.equal(near.volume,1);assert.ok(far.volume<1);assert.equal(far.pan,1);assert.equal(far.audible,true);
});

test("3D vehicle controller accelerates, brakes and steers deterministically",()=>{
 const vehicle=createGame3DVehicleController({acceleration:20,maxSpeed:30});
 const moving=vehicle.step({x:0,y:0,z:0,yaw:0,speed:0},{throttle:1,steer:1},.1);
 assert.ok(moving.speed>0);assert.ok(moving.yaw>0);assert.ok(moving.z>0);
 const stopped=vehicle.step(moving,{brake:1},.1);assert.ok(stopped.speed<moving.speed);
});
test("3D camera rig supports first-person and top-down viewpoints",()=>{
 const first=createGame3DCameraRig({mode:"first-person"}).update({x:2,y:0,z:3});
 const top=createGame3DCameraRig({mode:"top-down",distance:10}).update({x:2,y:0,z:3});
 assert.equal(first.mode,"first-person");assert.equal(first.position.y,1.55);assert.ok(top.position.y>first.position.y);
});

test("game project spec preserves the 3D scene graph and asset manifest",()=>{
 const spec=createGameProjectSpec({title:"Open World",brief:"A 3D open-world adventure",requires3D:true,threeDProfile:{worldType:"open-world"},skeletons:[{id:"hero-rig",bones:[{id:"root",name:"Root"},{id:"head",name:"Head",parentId:"root"}]}],sceneBlueprint:{objects:[{id:"car",type:"vehicle",x:2,y:0,z:4,scaleX:2,scaleY:1,scaleZ:3,color:"#64748b",solid:true}]}});
 assert.equal(spec.threeDProfile.worldType,"open-world");assert.equal(spec.threeDSceneGraph.nodes[0].id,"car");assert.equal(spec.threeDSceneGraph.nodes[0].components.mesh.primitive,"box");assert.equal(spec.assetManifest.assetCount,0);assert.equal(spec.skeletons[0].id,"hero-rig");assert.equal(spec.skeletonValidation[0].valid,true);assert.equal(spec.skeletonValidation[0].boneCount,2);
});
