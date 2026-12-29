const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const finite=(v,f=0)=>Number.isFinite(Number(v))?Number(v):f;
const clean=(v,n=80)=>String(v??"").replace(/[\u0000-\u001f<>]/g," ").trim().slice(0,n);
const advancedClone=v=>JSON.parse(JSON.stringify(v));

/** Deterministic fixed-step 3D AABB physics for browser/native renderer adapters. */
export function createPhysicsWorld3D(options={}) {
  const gravity={x:finite(options.gravityX,0),y:finite(options.gravityY,-9.81),z:finite(options.gravityZ,0)};
  const fixedStep=clamp(finite(options.fixedStep,1/60),1/240,1/10);
  const maxSubsteps=clamp(Math.floor(finite(options.maxSubsteps,8)),1,16);
  const bodies=new Map(),joints=new Map(),zones=new Map(); let accumulator=0,tick=0,lastContacts=[];
  const extents=b=>({x:b.width/2,y:b.height/2,z:b.depth/2});
  const overlap=(a,b)=>Math.abs(a.x-b.x)<(a.width+b.width)/2&&Math.abs(a.y-b.y)<(a.height+b.height)/2&&Math.abs(a.z-b.z)<(a.depth+b.depth)/2;
  function addBody(spec={}) {
    const id=clean(spec.id);
    if(!id||bodies.has(id))return {ok:false,reason:"invalid-or-duplicate-body-id"};
    const isStatic=Boolean(spec.static), body={
      id,x:finite(spec.x),y:finite(spec.y),z:finite(spec.z),
      vx:finite(spec.vx),vy:finite(spec.vy),vz:finite(spec.vz),
      width:clamp(finite(spec.width,1),.01,10000),height:clamp(finite(spec.height,1),.01,10000),depth:clamp(finite(spec.depth,1),.01,10000),
      mass:isStatic?Infinity:clamp(finite(spec.mass,1),.001,1e6),static:isStatic,sensor:Boolean(spec.sensor),
      restitution:clamp(finite(spec.restitution,.05),0,1),friction:clamp(finite(spec.friction,.35),0,1),
      gravityScale:clamp(finite(spec.gravityScale,1),-10,10),damping:clamp(finite(spec.damping,0),0,1)
    };
    bodies.set(id,body);return {ok:true,body:advancedClone({...body,mass:Number.isFinite(body.mass)?body.mass:null})};
  }
  function addZone(spec={}) {
    const id=clean(spec.id);
    if(!id||zones.has(id))return {ok:false,reason:"invalid-or-duplicate-zone-id"};
    const zone={id,x:finite(spec.x),y:finite(spec.y),z:finite(spec.z),width:clamp(finite(spec.width,1),.01,100000),height:clamp(finite(spec.height,1),.01,100000),depth:clamp(finite(spec.depth,1),.01,100000),tag:clean(spec.tag||"trigger",48)};
    zones.set(id,zone);return {ok:true,zone:{...zone}};
  }
  function removeZone(id){return zones.delete(clean(id));}
  function addJoint(spec={}) {
    const id=clean(spec.id),aId=clean(spec.a),bId=clean(spec.b);
    if(!id||joints.has(id)||aId===bId||!bodies.has(aId)||!bodies.has(bId))return {ok:false,reason:"invalid-joint-or-body"};
    const type=["distance","spring","fixed"].includes(spec.type)?spec.type:"distance";
    const a=bodies.get(aId),b=bodies.get(bId);
    const restLength=clamp(finite(spec.restLength,Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)),0,100000);
    const joint={id,a:aId,b:bId,type,restLength,restOffset:{x:b.x-a.x,y:b.y-a.y,z:b.z-a.z},stiffness:clamp(finite(spec.stiffness,.8),0,1),damping:clamp(finite(spec.damping,.08),0,1),collideConnected:spec.collideConnected===true};
    joints.set(id,joint);return {ok:true,joint:{...joint}};
  }
  function setBodyState(id,patch={}) {
    const body=bodies.get(clean(id));if(!body)return {ok:false,reason:"body-not-found"};
    for(const axis of ["x","y","z","vx","vy","vz"])if(Number.isFinite(Number(patch[axis])))body[axis]=finite(patch[axis]);
    return {ok:true,body:advancedClone({...body,mass:Number.isFinite(body.mass)?body.mass:null})};
  }
  function getBody(id){const body=bodies.get(clean(id));return body?advancedClone({...body,mass:Number.isFinite(body.mass)?body.mass:null}):null;}
  function removeJoint(id){return joints.delete(clean(id));}
  function solveJoints(dt) {
    for(const joint of joints.values()){
      const a=bodies.get(joint.a),b=bodies.get(joint.b);if(!a||!b)continue;
      const ia=a.static?0:1/a.mass,ib=b.static?0:1/b.mass,total=ia+ib;if(!total)continue;
      const ratio=joint.type==="spring"?joint.stiffness*Math.min(1,dt*60):joint.stiffness;
      if(joint.type==="fixed"){
        for(const axis of ["x","y","z"]){
          const relativeVelocity=b["v"+axis]-a["v"+axis];
          const error=(b[axis]-a[axis])-joint.restOffset[axis],correction=error*ratio/total,velocityCorrection=relativeVelocity*joint.damping/total;
          if(ia){a[axis]+=correction*ia;a["v"+axis]+=velocityCorrection*ia;}
          if(ib){b[axis]-=correction*ib;b["v"+axis]-=velocityCorrection*ib;}
        }
        continue;
      }
      const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,length=Math.hypot(dx,dy,dz);if(length<1e-8)continue;
      const error=length-joint.restLength,nx=dx/length,ny=dy/length,nz=dz/length,correction=error*ratio/total;
      if(ia){a.x+=nx*correction*ia;a.y+=ny*correction*ia;a.z+=nz*correction*ia;}
      if(ib){b.x-=nx*correction*ib;b.y-=ny*correction*ib;b.z-=nz*correction*ib;}
      const relative=(b.vx-a.vx)*nx+(b.vy-a.vy)*ny+(b.vz-a.vz)*nz,impulse=relative*joint.damping/total;
      if(ia){a.vx+=nx*impulse*ia;a.vy+=ny*impulse*ia;a.vz+=nz*impulse*ia;}
      if(ib){b.vx-=nx*impulse*ib;b.vy-=ny*impulse*ib;b.vz-=nz*impulse*ib;}
    }
  }
  function stepOnce(dt) {
    for(const b of bodies.values()){
      if(b.static||b.sensor)continue;
      b.vx+=gravity.x*b.gravityScale*dt;b.vy+=gravity.y*b.gravityScale*dt;b.vz+=gravity.z*b.gravityScale*dt;
      const damp=Math.pow(1-b.damping,dt*60);b.vx*=damp;b.vy*=damp;b.vz*=damp;
      b.x+=b.vx*dt;b.y+=b.vy*dt;b.z+=b.vz*dt;
    }
    const items=[...bodies.values()],contacts=[];
    for(let i=0;i<items.length;i++)for(let j=i+1;j<items.length;j++){
      const a=items[i],b=items[j];if(a.static&&b.static||!overlap(a,b))continue;
      const ox=(a.width+b.width)/2-Math.abs(a.x-b.x),oy=(a.height+b.height)/2-Math.abs(a.y-b.y),oz=(a.depth+b.depth)/2-Math.abs(a.z-b.z);
      const axis=ox<=oy&&ox<=oz?"x":oy<=oz?"y":"z",penetration=Math.min(ox,oy,oz),sign=Math.sign(b[axis]-a[axis])||1;
      const normal={x:axis==="x"?sign:0,y:axis==="y"?sign:0,z:axis==="z"?sign:0};
      contacts.push({a:a.id,b:b.id,normal,penetration,sensor:a.sensor||b.sensor});
      if(a.sensor||b.sensor)continue;
      const ia=a.static?0:1/a.mass,ib=b.static?0:1/b.mass,total=ia+ib;if(!total)continue;
      const relative=(b["v"+axis]-a["v"+axis])*sign;
      if(relative<0){
        const impulse=-(1+Math.min(a.restitution,b.restitution))*relative/total;
        if(ia)a["v"+axis]-=impulse*sign*ia;if(ib)b["v"+axis]+=impulse*sign*ib;
        // Coulomb friction limits tangential impulses by the normal impulse.
        for(const tangent of ["x","y","z"]){
          if(tangent===axis)continue;
          const tangentVelocity=b["v"+tangent]-a["v"+tangent];
          const frictionImpulse=clamp(-tangentVelocity/total,-impulse*Math.sqrt(a.friction*b.friction),impulse*Math.sqrt(a.friction*b.friction));
          if(ia)a["v"+tangent]-=frictionImpulse*ia;if(ib)b["v"+tangent]+=frictionImpulse*ib;
        }
      }
      const correction=Math.max(penetration-.001,0)*.8/total;
      if(ia)a[axis]-=correction*ia*sign;if(ib)b[axis]+=correction*ib*sign;
    }
    solveJoints(dt);
    tick++;lastContacts=contacts;
  }
  function step(delta) {
    accumulator=Math.min(accumulator+clamp(finite(delta),0,.25),fixedStep*maxSubsteps);
    let substeps=0;while(accumulator>=fixedStep&&substeps<maxSubsteps){stepOnce(fixedStep);accumulator-=fixedStep;substeps++;}
    const triggers=[];
    for(const zone of zones.values())for(const body of bodies.values()){
      if(body.sensor)continue;
      const intersects=Math.abs(body.x-zone.x)<(body.width+zone.width)/2&&Math.abs(body.y-zone.y)<(body.height+zone.height)/2&&Math.abs(body.z-zone.z)<(body.depth+zone.depth)/2;
      if(intersects)triggers.push({zoneId:zone.id,bodyId:body.id,tag:zone.tag});
    }
    return {ok:true,tick,substeps,contacts:advancedClone(lastContacts),triggers};
  }
  function applyImpulse(id,x,y,z){const b=bodies.get(clean(id));if(!b)return {ok:false,reason:"body-not-found"};if(b.static||b.sensor)return {ok:false,reason:"body-is-not-dynamic"};b.vx+=finite(x)/b.mass;b.vy+=finite(y)/b.mass;b.vz+=finite(z)/b.mass;return {ok:true,velocity:{x:b.vx,y:b.vy,z:b.vz}};}
  function raycast(origin,direction,maxDistance=1000){
    const o={x:finite(origin?.x),y:finite(origin?.y),z:finite(origin?.z)},d={x:finite(direction?.x),y:finite(direction?.y),z:finite(direction?.z)};
    const len=Math.hypot(d.x,d.y,d.z);if(!len)return null;d.x/=len;d.y/=len;d.z/=len;
    let best=null;
    for(const b of bodies.values()){
      let near=0,far=clamp(finite(maxDistance,1000),0,1e7),normal=null,valid=true;
      for(const axis of ["x","y","z"]){const half=b[axis==="x"?"width":axis==="y"?"height":"depth"]/2,min=b[axis]-half,max=b[axis]+half;
        if(Math.abs(d[axis])<1e-9){if(o[axis]<min||o[axis]>max){valid=false;break;}continue;}
        let t1=(min-o[axis])/d[axis],t2=(max-o[axis])/d[axis],sign=-Math.sign(d[axis]);
        if(t1>t2){const tmp=t1;t1=t2;t2=tmp;sign=-sign;}
        if(t1>near){near=t1;normal={x:0,y:0,z:0};normal[axis]=sign;}far=Math.min(far,t2);if(near>far){valid=false;break;}
      }
      if(valid&&far>=0&&near<=maxDistance&&(!best||near<best.distance))best={bodyId:b.id,distance:Math.max(0,near),point:{x:o.x+d.x*Math.max(0,near),y:o.y+d.y*Math.max(0,near),z:o.z+d.z*Math.max(0,near)},normal};
    }
    return best;
  }
  function snapshot(){return {tick,gravity:advancedClone(gravity),fixedStep,bodies:[...bodies.values()].map(b=>({...b,mass:Number.isFinite(b.mass)?b.mass:null})),joints:[...joints.values()].map(j=>({...j})),zones:[...zones.values()].map(z=>({...z})),contacts:advancedClone(lastContacts)};}
  return Object.freeze({addBody,removeBody:id=>{for(const [jointId,joint] of joints)if(joint.a===clean(id)||joint.b===clean(id))joints.delete(jointId);return bodies.delete(clean(id));},getBody,setBodyState,addJoint,removeJoint,addZone,removeZone,applyImpulse,raycast,step,snapshot});
}

/** Deterministic destructible-world state for breakable props, structures and terrain cells. */
export function createDestructibleWorld({seed="nyx",maxObjects=5000}={}) {
  const objects=new Map(),events=[];
  const limit=clamp(Math.floor(finite(maxObjects,5000)),1,20000);
  let sequence=0;
  const randomFor=(id,index)=>{
    let h=2166136261;const value=String(seed)+":"+id+":"+index;
    for(let i=0;i<value.length;i++){h^=value.charCodeAt(i);h=Math.imul(h,16777619);}
    h^=h>>>16;h=Math.imul(h,0x7feb352d);h^=h>>>15;h=Math.imul(h,0x846ca68b);h^=h>>>16;
    return (h>>>0)/4294967295;
  };
  function add(spec={}) {
    const id=clean(spec.id,100);
    if(!id||objects.has(id)||objects.size>=limit)return {ok:false,reason:"invalid-duplicate-id-or-world-limit"};
    const maxHealth=clamp(finite(spec.maxHealth,100),1,1e9);
    const object={id,type:clean(spec.type||"prop",60),x:finite(spec.x),y:finite(spec.y),z:finite(spec.z),
      health:clamp(finite(spec.health,maxHealth),0,maxHealth),maxHealth,
      material:clean(spec.material||"generic",60),resistance:clamp(finite(spec.resistance,1),.01,1000),
      state:"intact",drops:Array.isArray(spec.drops)?spec.drops.slice(0,32).map(d=>({item:clean(d?.item,80),quantity:clamp(Math.floor(finite(d?.quantity,1)),1,999)})).filter(d=>d.item):[],
      fragments:clamp(Math.floor(finite(spec.fragments,4)),0,32)};
    if(object.health===0)object.state="destroyed";
    objects.set(id,object);return {ok:true,object:advancedClone(object)};
  }
  function damage(id,amount,source="unknown") {
    const object=objects.get(clean(id,100)),raw=clamp(finite(amount),0,1e9);
    if(!object)return {ok:false,reason:"object-not-found"};
    if(object.state==="destroyed"||raw<=0)return {ok:false,reason:"object-not-damageable"};
    const applied=raw/object.resistance;object.health=Math.max(0,object.health-applied);
    if(object.health===0){object.state="destroyed";const fragments=Array.from({length:object.fragments},(_,i)=>({
      id:object.id+":fragment:"+i,material:object.material,
      vx:(randomFor(object.id,i)-.5)*8,vy:randomFor(object.id,i+32)*6,vz:(randomFor(object.id,i+64)-.5)*8,
      size:.15+randomFor(object.id,i+96)*.85
    }));
      const event={id:++sequence,type:"object-destroyed",objectId:object.id,source:clean(source,80),drops:advancedClone(object.drops),fragments};
      events.push(event);if(events.length>500)events.shift();
      return {ok:true,destroyed:true,health:0,event:advancedClone(event)};
    }
    const event={id:++sequence,type:"object-damaged",objectId:object.id,source:clean(source,80),health:object.health};
    events.push(event);if(events.length>500)events.shift();
    return {ok:true,destroyed:false,health:object.health,event:advancedClone(event)};
  }
  function repair(id,amount) {
    const object=objects.get(clean(id,100)),value=clamp(finite(amount),0,1e9);
    if(!object||value<=0)return {ok:false,reason:"object-not-found-or-invalid-repair"};
    object.health=Math.min(object.maxHealth,object.health+value);
    if(object.health>0)object.state="intact";
    const event={id:++sequence,type:"object-repaired",objectId:object.id,health:object.health};
    events.push(event);if(events.length>500)events.shift();
    return {ok:true,object:advancedClone(object),event:advancedClone(event)};
  }
  function damageRadius(position,radius,amount,source="area") {
    const p={x:finite(position?.x),y:finite(position?.y),z:finite(position?.z)};
    const r=clamp(finite(radius),0,100000),results=[];
    for(const object of objects.values()){
      const distance=Math.hypot(object.x-p.x,object.y-p.y,object.z-p.z);
      if(distance<=r&&object.state!=="destroyed"){
        const falloff=r>0?Math.max(0,1-distance/r):1;
        if(falloff>0)results.push({id:object.id,...damage(object.id,finite(amount)*falloff,source)});
      }
    }
    return {ok:true,results};
  }
  return Object.freeze({add,damage,repair,damageRadius,get:id=>{const value=objects.get(clean(id,100));return value?advancedClone(value):null;},
    snapshot:()=>({objects:[...objects.values()].map(advancedClone),events:advancedClone(events),sequence})});
}

/** Bounded behaviour-tree evaluator. Conditions/actions are registered by key, never eval'd. */
export function createBehaviourTree({root,nodes,maxSteps=128}={}) {
  const registry=nodes&&typeof nodes==="object"?nodes:{},limit=clamp(Math.floor(finite(maxSteps,128)),1,1024);
  function evaluate(context={},handlers={}) {
    let steps=0;
    function visit(id){
      if(++steps>limit)return {status:"failure",reason:"step-budget-exceeded"};
      const node=registry[id];if(!node||typeof node!=="object")return {status:"failure",reason:"node-not-found",nodeId:id};
      const type=node.type;
      if(type==="sequence"){
        for(const child of Array.isArray(node.children)?node.children:[]){const result=visit(child);if(result.status!=="success")return result;}return {status:"success"};
      }
      if(type==="selector"){
        for(const child of Array.isArray(node.children)?node.children:[]){const result=visit(child);if(result.status!=="failure")return result;}return {status:"failure"};
      }
      if(type==="condition"||type==="action"){
        const handler=handlers[clean(node.key,80)];if(typeof handler!=="function")return {status:"failure",reason:"handler-not-registered",key:node.key};
        try{const result=handler(context,node.params||{});return type==="condition"?{status:result?"success":"failure"}:{status:result===false?"failure":result===null?"running":"success",result:result===undefined?null:result};}
        catch(error){return {status:"failure",reason:"handler-error",message:String(error?.message||error).slice(0,160)};}
      }
      if(type==="invert"){const result=visit(node.child);return {status:result.status==="success"?"failure":result.status==="failure"?"success":"running"};}
      if(type==="succeed")return {status:"success"};
      if(type==="fail")return {status:"failure"};
      return {status:"failure",reason:"unsupported-node-type",nodeType:type};
    }
    const result=visit(root);return {...result,steps};
  }
  return Object.freeze({evaluate});
}


/**
 * Integrated Level-5 simulation coordinator.
 * Composes deterministic 3D physics, destructible objects, NPC perception
 * and bounded behaviour trees behind one fixed-step simulation API.
 */
export function createGameSimulation(options={}) {
  const seed=clean(options.seed||"nyx-simulation",120);
  const physics=createPhysicsWorld3D({
    gravityX:options.gravityX,gravityY:options.gravityY,gravityZ:options.gravityZ,
    fixedStep:options.fixedStep,maxSubsteps:options.maxSubsteps
  });
  const destruction=createDestructibleWorld({seed,maxObjects:options.maxDestructibleObjects});
  const perception=createNPCPerceptionSystem({maxAgents:options.maxAgents,maxMemory:options.maxMemory});
  const behaviourTrees=new Map();
  const events=[]; let simulationTick=0;
  const emit=(type,detail={})=>{
    events.push({tick:simulationTick,type,detail:advancedClone(detail)});
    if(events.length>500)events.shift();
  };
  function registerBehaviour(id,definition={}) {
    const key=clean(id,80);
    if(!key||behaviourTrees.has(key))return {ok:false,reason:"invalid-or-duplicate-behaviour-id"};
    if(!definition.root||!definition.nodes||typeof definition.nodes!=="object")return {ok:false,reason:"invalid-behaviour-definition"};
    const tree=createBehaviourTree(definition);
    behaviourTrees.set(key,tree);return {ok:true,id:key};
  }
  function runBehaviour(id,context={},handlers={}) {
    const tree=behaviourTrees.get(clean(id,80));
    if(!tree)return {ok:false,reason:"behaviour-tree-not-found"};
    const result=tree.evaluate(context,handlers);
    emit("behaviour-evaluated",{id:clean(id,80),status:result.status,steps:result.steps});
    return {ok:true,...result};
  }
  function step(delta,stimuliByAgent={}) {
    const physicsResult=physics.step(delta);
    simulationTick+=physicsResult.substeps;
    const observations=[];
    for(const [agentId,stimuli] of Object.entries(stimuliByAgent||{})){
      const result=perception.observe(agentId,stimuli);
      if(result.ok)observations.push({agentId,observed:result.observed,state:result.state});
    }
    if(physicsResult.substeps)perception.advance(physicsResult.substeps);
    if(physicsResult.contacts.length)emit("physics-contacts",{contacts:physicsResult.contacts});
    if(observations.length)emit("npc-observations",{observations});
    return {ok:true,tick:simulationTick,substeps:physicsResult.substeps,contacts:physicsResult.contacts,observations};
  }
  function damageObject(id,amount,source="gameplay") {
    const result=destruction.damage(id,amount,source);
    if(result.ok)emit(result.destroyed?"world-object-destroyed":"world-object-damaged",{id:clean(id,100),health:result.health,event:result.event});
    return result;
  }
  function repairObject(id,amount) {
    const result=destruction.repair(id,amount);
    if(result.ok)emit("world-object-repaired",{id:clean(id,100),health:result.object.health});
    return result;
  }
  function snapshot() {
    return {schemaVersion:1,seed,tick:simulationTick,physics:physics.snapshot(),destructibleWorld:destruction.snapshot(),npcPerception:perception.snapshot(),behaviourIds:[...behaviourTrees.keys()],events:advancedClone(events)};
  }
  return Object.freeze({
    physics,destruction,perception,
    addBody:physics.addBody,removeBody:physics.removeBody,applyImpulse:physics.applyImpulse,raycast:physics.raycast,
    addDestructible:destruction.add,damageObject,repairObject,damageRadius:destruction.damageRadius,
    addAgent:perception.addAgent,updateAgent:perception.updateAgent,observeAgent:perception.observe,
    getAgentMemory:perception.getMemory,getAgentState:perception.getState,removeAgent:perception.removeAgent,
    registerBehaviour,runBehaviour,step,snapshot,
    getEvents:()=>advancedClone(events)
  });
}

export const GAME_ADVANCED_SYSTEM_CAPABILITIES=Object.freeze([
 "3d-fixed-timestep-physics","3d-aabb-collision-response","3d-gravity-and-damping","3d-coulomb-friction","3d-trigger-zones",
 "3d-impulse-controls","3d-raycasting","integrated-fixed-step-game-simulation","simulation-event-journal","destructible-world-state","damage-falloff-and-repair","bounded-behaviour-tree-ai",
 "sequence-selector-condition-action-inverter","npc-vision-cones","npc-hearing-and-memory","bounded-perception-memory"
]);


/** Bounded NPC sight/hearing perception with decaying last-known-position memory. */
export function createNPCPerceptionSystem(options={}) {
  const maxAgents=clamp(Math.floor(finite(options.maxAgents,128)),1,1024);
  const maxMemory=clamp(Math.floor(finite(options.maxMemory,64)),1,256);
  const agents=new Map(); let tick=0;
  const vector=value=>({x:finite(value?.x),y:finite(value?.y),z:finite(value?.z)});
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  const cleanAngle=value=>((value%360)+540)%360-180;
  function addAgent(spec={}) {
    const id=clean(spec.id);
    if(!id||agents.has(id))return {ok:false,reason:"invalid-or-duplicate-agent-id"};
    if(agents.size>=maxAgents)return {ok:false,reason:"agent-capacity-reached"};
    const agent={
      id,position:vector(spec.position||spec),heading:finite(spec.heading),
      visionRange:clamp(finite(spec.visionRange,18),0,10000),
      visionAngle:clamp(finite(spec.visionAngle,110),0,360),
      hearingRange:clamp(finite(spec.hearingRange,12),0,10000),
      hearingThreshold:clamp(finite(spec.hearingThreshold,.1),0,1),
      memoryDuration:clamp(Math.floor(finite(spec.memoryDuration,20)),1,100000),
      faction:clean(spec.faction,64),memory:new Map()
    };
    agents.set(id,agent);
    return {ok:true,agent:snapshotAgent(agent)};
  }
  function snapshotAgent(agent) {
    return {id:agent.id,position:advancedClone(agent.position),heading:agent.heading,visionRange:agent.visionRange,visionAngle:agent.visionAngle,hearingRange:agent.hearingRange,hearingThreshold:agent.hearingThreshold,memoryDuration:agent.memoryDuration,faction:agent.faction};
  }
  function updateAgent(id,patch={}) {
    const agent=agents.get(clean(id));
    if(!agent)return {ok:false,reason:"agent-not-found"};
    if(patch.position)agent.position=vector(patch.position);
    if(Number.isFinite(Number(patch.heading)))agent.heading=finite(patch.heading);
    return {ok:true,agent:snapshotAgent(agent)};
  }
  function observe(id,stimuli=[],settings={}) {
    const agent=agents.get(clean(id));
    if(!agent)return {ok:false,reason:"agent-not-found"};
    const observed=[];
    for(const stimulus of (Array.isArray(stimuli)?stimuli:[]).slice(0,256)){
      const targetId=clean(stimulus?.id);
      if(!targetId||targetId===agent.id)continue;
      const position=vector(stimulus.position||stimulus),dx=position.x-agent.position.x,dz=position.z-agent.position.z;
      const range=distance(agent.position,position);
      const bearing=Math.atan2(dx,dz)*180/Math.PI;
      const angle=Math.abs(cleanAngle(bearing-agent.heading));
      const clearSight=typeof settings.lineOfSight==="function"?settings.lineOfSight(snapshotAgent(agent),advancedClone(stimulus))!==false:stimulus.lineOfSight!==false;
      const visible=!stimulus.hidden&&clearSight&&range<=agent.visionRange&&angle<=agent.visionAngle/2;
      const noise=clamp(finite(stimulus.noiseLevel,0),0,1);
      const audible=!stimulus.silent&&noise>=agent.hearingThreshold&&range<=agent.hearingRange;
      if(!visible&&!audible)continue;
      const previous=agent.memory.get(targetId)||{targetId,firstContactTick:tick,lastSeenTick:-1,lastHeardTick:-1,confidence:0};
      const hostile=stimulus.hostile===true||(Boolean(agent.faction)&&Boolean(stimulus.faction)&&agent.faction!==clean(stimulus.faction,64));
      const memory={
        ...previous,targetId,position:visible?position:(previous.position||position),
        lastKnownPosition:visible?position:(previous.lastKnownPosition||position),
        lastSeenTick:visible?tick:previous.lastSeenTick,
        lastHeardTick:audible?tick:previous.lastHeardTick,
        lastContactTick:tick,visible,audible,hostile,
        label:clean(stimulus.label||stimulus.name||targetId,100),
        confidence:visible?1:Math.max(previous.confidence||0,.55),
        stimulusType:clean(stimulus.type||"actor",40)
      };
      agent.memory.delete(targetId);
      agent.memory.set(targetId,memory);
      while(agent.memory.size>maxMemory)agent.memory.delete(agent.memory.keys().next().value);
      observed.push({targetId,visible,audible,hostile,confidence:memory.confidence});
    }
    return {ok:true,tick,observed,state:perceptionState(agent.id),memory:getMemory(agent.id)};
  }
  function advance(steps=1) {
    const amount=clamp(Math.floor(finite(steps,1)),1,1000);
    tick+=amount;
    for(const agent of agents.values()){
      for(const [targetId,memory] of agent.memory){
        const age=tick-memory.lastContactTick;
        if(age>agent.memoryDuration){agent.memory.delete(targetId);continue;}
        memory.visible=memory.lastSeenTick===tick;
        memory.audible=memory.lastHeardTick===tick;
        memory.confidence=clamp(1-age/agent.memoryDuration,0,1);
      }
    }
    return {ok:true,tick,agents:agents.size};
  }
  function getMemory(id) {
    const agent=agents.get(clean(id));
    if(!agent)return [];
    return [...agent.memory.values()].map(item=>advancedClone(item)).sort((a,b)=>b.confidence-a.confidence||a.targetId.localeCompare(b.targetId));
  }
  function perceptionState(id) {
    const memories=getMemory(id);
    if(memories.some(item=>item.hostile&&item.visible))return "alert";
    if(memories.some(item=>item.hostile))return "searching";
    if(memories.length)return "aware";
    return "idle";
  }
  function forget(agentId,targetId) {
    const agent=agents.get(clean(agentId));
    if(!agent)return {ok:false,reason:"agent-not-found"};
    return {ok:agent.memory.delete(clean(targetId))};
  }
  function removeAgent(id){return {ok:agents.delete(clean(id))};}
  function snapshot(){return {tick,agents:[...agents.values()].map(agent=>({...snapshotAgent(agent),memory:getMemory(agent.id),state:perceptionState(agent.id)}))};}
  return {addAgent,updateAgent,observe,advance,getMemory,getState:perceptionState,forget,removeAgent,snapshot};
}

export function buildGameAdvancedSystemsScript({includeSharedHelpers=true}={}){
  const shared=includeSharedHelpers?[
    "const clamp="+clamp.toString()+";",
    "const finite="+finite.toString()+";",
    "const clean="+clean.toString()+";"
  ]:[];
  return [
    ...shared,
    "const advancedClone="+advancedClone.toString()+";",
    "const createPhysicsWorld3D="+createPhysicsWorld3D.toString()+";",
    "const createDestructibleWorld="+createDestructibleWorld.toString()+";",
    "const createBehaviourTree="+createBehaviourTree.toString()+";",
    "const createNPCPerceptionSystem="+createNPCPerceptionSystem.toString()+";",
    "const createGameSimulation="+createGameSimulation.toString()+";",
    "const GAME_ADVANCED_SYSTEM_CAPABILITIES="+JSON.stringify(GAME_ADVANCED_SYSTEM_CAPABILITIES)+";"
  ].join("\n");
}
