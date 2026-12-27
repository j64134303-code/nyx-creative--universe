import test from "node:test";
import assert from "node:assert/strict";
import { createPhysicsWorld3D, createBehaviourTree, createDestructibleWorld, buildGameAdvancedSystemsScript, GAME_ADVANCED_SYSTEM_CAPABILITIES } from "../src/studios/GameAdvancedSystems.js";
import { createGameRuntime, buildGameRuntimeScript, GAME_RUNTIME_SYSTEMS } from "../src/studios/GameRuntimeSystems.js";

test("3D physics integrates gravity with bounded fixed substeps",()=>{
 const world=createPhysicsWorld3D({gravityY:-10,fixedStep:.1,maxSubsteps:3});
 world.addBody({id:"crate",y:10});
 const result=world.step(.25);
 assert.equal(result.substeps,2);
 assert.ok(world.snapshot().bodies[0].y<10);
});
test("3D collision response resolves overlapping boxes and reports contact axes",()=>{
 const world=createPhysicsWorld3D({gravityY:0});
 world.addBody({id:"wall",x:0,static:true,width:2,height:2,depth:2});
 world.addBody({id:"crate",x:1.25,width:2,height:1,depth:1});
 const result=world.step(1/60);
 assert.equal(result.contacts.length,1);
 assert.equal(result.contacts[0].normal.x,1);
 assert.ok(world.snapshot().bodies.find(b=>b.id==="crate").x>1.25);
});
test("3D collision response applies bounded Coulomb friction to tangential motion",()=>{
 const world=createPhysicsWorld3D({gravityY:0});
 world.addBody({id:"wall",static:true,width:2,height:2,depth:2,friction:1,restitution:0});
 world.addBody({id:"crate",x:1.25,vx:-1,vz:2,width:2,height:1,depth:1,friction:1,restitution:0});
 world.step(1/60);
 const crate=world.getBody("crate");
 assert.ok(crate.vz<2,"contact friction must reduce tangential sliding");
 assert.ok(crate.vz>=0,"friction must not reverse tangential velocity");
});

test("3D trigger volumes report overlapping bodies without physical response",()=>{
 const world=createPhysicsWorld3D({gravityY:0});
 world.addBody({id:"player",x:1,y:1,z:1});
 assert.equal(world.addZone({id:"exit",x:1,y:1,z:1,width:3,height:3,depth:3,tag:"exit"}).ok,true);
 const result=world.step(1/60);
 assert.deepEqual(result.triggers,[{zoneId:"exit",bodyId:"player",tag:"exit"}]);
 assert.equal(world.snapshot().zones.length,1);
 assert.equal(world.removeZone("exit"),true);
 assert.equal(world.removeZone("exit"),false);
});
test("3D sensors report contacts without displacing dynamic bodies",()=>{
 const world=createPhysicsWorld3D({gravityY:0});
 world.addBody({id:"trigger",static:true,sensor:true,width:4,height:4,depth:4});
 world.addBody({id:"player",x:.5});
 const before=world.snapshot().bodies.find(b=>b.id==="player").x;
 assert.equal(world.step(1/60).contacts[0].sensor,true);
 assert.equal(world.snapshot().bodies.find(b=>b.id==="player").x,before);
});
test("3D impulses and raycasts operate on registered bodies",()=>{
 const world=createPhysicsWorld3D({gravityY:0});
 world.addBody({id:"target",z:-5,width:2,height:2,depth:2});
 assert.equal(world.applyImpulse("target",2,0,0).ok,true);
 const hit=world.raycast({x:0,y:0,z:0},{x:0,y:0,z:-1},20);
 assert.equal(hit.bodyId,"target");
 assert.ok(hit.distance>0);
 assert.equal(world.applyImpulse("missing",1,0,0).ok,false);
});
test("behaviour trees evaluate sequences, selectors, conditions and actions without eval",()=>{
 const tree=createBehaviourTree({root:"root",nodes:{
  root:{type:"selector",children:["guard","patrol"]},
  guard:{type:"sequence",children:["visible","attack"]},
  visible:{type:"condition",key:"visible"},
  attack:{type:"action",key:"attack"},
  patrol:{type:"action",key:"patrol"}
 }});
 const calls=[];
 const result=tree.evaluate({enemy:true},{visible:ctx=>ctx.enemy,attack:()=>{calls.push("attack");return true;},patrol:()=>{calls.push("patrol");return true;}});
 assert.equal(result.status,"success");
 assert.deepEqual(calls,["attack"]);
});
test("behaviour trees fail safely for missing handlers and enforce evaluation budgets",()=>{
 const missing=createBehaviourTree({root:"a",nodes:{a:{type:"action",key:"missing"}}}).evaluate();
 assert.equal(missing.status,"failure");
 assert.equal(missing.reason,"handler-not-registered");
 const bounded=createBehaviourTree({root:"root",maxSteps:2,nodes:{root:{type:"sequence",children:["a","b"]},a:{type:"succeed"},b:{type:"succeed"}}}).evaluate();
 assert.equal(bounded.reason,"step-budget-exceeded");
 assert.ok(GAME_ADVANCED_SYSTEM_CAPABILITIES.includes("3d-raycasting"));
 assert.ok(GAME_ADVANCED_SYSTEM_CAPABILITIES.includes("3d-coulomb-friction"));
 assert.ok(GAME_ADVANCED_SYSTEM_CAPABILITIES.includes("3d-trigger-zones"));
});


test("destructible environments apply resistance, damage, repair and deterministic debris",()=>{
 const world=createDestructibleWorld({seed:"forest-level"});
 assert.equal(world.add({id:"gate",type:"structure",maxHealth:100,resistance:2,fragments:3,drops:[{item:"wood",quantity:4}]}).ok,true);
 const hit=world.damage("gate",80,"player");
 assert.equal(hit.destroyed,false);
 assert.equal(hit.health,60);
 const broken=world.damage("gate",120,"explosion");
 assert.equal(broken.destroyed,true);
 assert.equal(broken.event.fragments.length,3);
 assert.equal(broken.event.drops[0].item,"wood");
 assert.equal(world.repair("gate",25).object.state,"intact");
 assert.equal(world.get("gate").health,25);
 const other=createDestructibleWorld({seed:"forest-level"});
 other.add({id:"gate",maxHealth:100,fragments:3});
 const same=other.damage("gate",100);
 assert.deepEqual(broken.event.fragments.map(f=>[f.vx,f.vy,f.vz]),same.event.fragments.map(f=>[f.vx,f.vy,f.vz]));
});
test("destructible world area damage respects radius and object bounds",()=>{
 const world=createDestructibleWorld();
 world.add({id:"near",x:1,maxHealth:50});
 world.add({id:"far",x:20,maxHealth:50});
 const result=world.damageRadius({x:0,y:0,z:0},5,20);
 assert.equal(result.results.length,1);
 assert.equal(world.get("near").health,34);
 assert.equal(world.get("far").health,50);
});

test("game runtime exposes 3D physics and behaviour-tree systems to every game project",()=>{
 const game=createGameRuntime({spec:{brief:"A 3D physics action game with intelligent enemy AI."}});
 assert.ok(game.systems.includes("physics-3d"));
 assert.ok(game.systems.includes("behaviour-trees"));
 assert.ok(game.systems.includes("destructible-world"));
 const destructibles=game.createDestructibleWorld();
 assert.equal(destructibles.add({id:"crate"}).ok,true);
 const physics=game.createPhysicsWorld3D({gravityY:0});
 assert.equal(physics.addBody({id:"player"}).ok,true);
 assert.equal(game.createBehaviourTree({root:"root",nodes:{root:{type:"succeed"}}}).evaluate().status,"success");
 assert.ok(game.getAdvancedSystemCapabilities().includes("3d-raycasting"));
 assert.ok(GAME_RUNTIME_SYSTEMS.some(item=>item.id==="physics-3d"&&item.runtime===true));
 const script=buildGameRuntimeScript();
 assert.ok(script.includes("const createPhysicsWorld3D="));
 assert.ok(script.includes("const createBehaviourTree="));
 assert.ok(script.includes("const createDestructibleWorld="));
 assert.doesNotThrow(()=>new Function(script),"standalone runtime export must parse without duplicate declarations");
});

test("advanced standalone system bundle parses independently without duplicate shared helpers",()=>{
 const script=buildGameAdvancedSystemsScript({includeSharedHelpers:false});
 assert.doesNotThrow(()=>new Function(script),script);
});


test("3D physics supports stable distance, spring and fixed constraints",()=>{
 const world=createPhysicsWorld3D({gravityY:0,fixedStep:1/120,maxSubsteps:16});
 world.addBody({id:"anchor",static:true,x:0,y:0,z:0});
 world.addBody({id:"weight",x:4,y:0,z:0});
 assert.equal(world.addJoint({id:"rope",a:"anchor",b:"weight",type:"distance",restLength:2,stiffness:1,damping:.2}).ok,true);
 world.step(1/30);
 const distanceState=world.snapshot();
 const weight=distanceState.bodies.find(body=>body.id==="weight");
 assert.ok(Math.abs(weight.x-2)<.05);
 assert.equal(distanceState.joints.length,1);
 assert.equal(world.removeJoint("rope"),true);
 assert.equal(world.snapshot().joints.length,0);

 const spring=createPhysicsWorld3D({gravityY:0});
 spring.addBody({id:"fixed",static:true});
 spring.addBody({id:"bob",x:4});
 spring.addJoint({id:"spring",a:"fixed",b:"bob",type:"spring",restLength:2,stiffness:.5});
 spring.step(1/60);
 assert.ok(spring.snapshot().bodies.find(body=>body.id==="bob").x<4);

 const fixed=createPhysicsWorld3D({gravityY:0});
 fixed.addBody({id:"base",static:true,x:0,y:0,z:0});
 fixed.addBody({id:"limb",x:1,y:0,z:0});
 fixed.addJoint({id:"weld",a:"base",b:"limb",type:"fixed",stiffness:1,damping:1});
 fixed.applyImpulse("limb",0,10,0);
 fixed.step(1/60);
 const limb=fixed.snapshot().bodies.find(body=>body.id==="limb");
 assert.ok(Math.abs(limb.x-1)<.01);
 assert.ok(Math.abs(limb.y)<.01);
});

test("3D physics removes dependent joints when a connected body is removed",()=>{
 const world=createPhysicsWorld3D({gravityY:0});
 world.addBody({id:"a",static:true});
 world.addBody({id:"b",x:1});
 world.addJoint({id:"link",a:"a",b:"b"});
 assert.equal(world.removeBody("a"),true);
 assert.equal(world.snapshot().joints.length,0);
 assert.equal(world.removeBody("missing"),false);
});


test("3D physics supports validated runtime body transforms and lookup",()=>{
 const world=createPhysicsWorld3D({gravityY:0});
 assert.equal(world.setBodyState("player",{x:4}).reason,"body-not-found");
 world.addBody({id:"player"});
 assert.equal(world.setBodyState("player",{x:4,y:2,z:-3,vx:1}).ok,true);
 assert.deepEqual(
  (({x,y,z,vx})=>({x,y,z,vx}))(world.getBody("player")),
  {x:4,y:2,z:-3,vx:1}
 );
 assert.equal(world.getBody("missing"),null);
});
