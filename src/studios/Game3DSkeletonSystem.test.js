import test from "node:test";
import assert from "node:assert/strict";
import { createGame3DSkeleton, validateGame3DSkeleton, blendGame3DSkeletonPoses, normalizeGame3DSkinWeights, createGame3DPose, computeGame3DSkinMatrices, sampleGame3DSkeletonClip, retargetGame3DSkeletonClip, applyGame3DSkeletonConstraints, solveGame3DSkeletonCCD } from "./Game3DSkeletonSystem.js";

const rig={id:"humanoid",name:"Humanoid",bones:[
 {id:"root",name:"Root"},
 {id:"spine",name:"Spine",parentId:"root",rest:{translation:{x:0,y:1,z:0}}},
 {id:"head",name:"Head",parentId:"spine",rest:{translation:{x:0,y:1,z:0}}},
 {id:"left-arm",name:"LeftArm",parentId:"spine",rest:{translation:{x:-.5,y:.5,z:0}}}
]};

test("skeleton rig normalizes hierarchy and validates root and bone count",()=>{
 const result=validateGame3DSkeleton(rig);
 assert.equal(result.valid,true);assert.equal(result.boneCount,4);assert.deepEqual(result.rootBoneIds,["root"]);
 assert.equal(createGame3DSkeleton(rig).bones[2].parentId,"spine");
});
test("skeleton validator catches cyclic bone parenting",()=>{
 const result=validateGame3DSkeleton({bones:[{id:"a",parentId:"b"},{id:"b",parentId:"a"}]});
 assert.equal(result.valid,false);assert.ok(result.errors.some(e=>e.reason==="BONE_HIERARCHY_CYCLE"));
});
test("skin weights discard invalid influences, keep top four and normalize to one",()=>{
 const result=normalizeGame3DSkinWeights([{influences:[{boneId:"root",weight:.2},{boneId:"spine",weight:.4},{boneId:"head",weight:.1},{boneId:"left-arm",weight:.3},{boneId:"missing",weight:9}]}],rig);
 assert.equal(result.ok,true);assert.equal(result.vertices[0].length,4);
 assert.ok(Math.abs(result.vertices[0].reduce((sum,item)=>sum+item.weight,0)-1)<1e-9);
});
test("skin weights report vertices without valid bone influences",()=>{
 const result=normalizeGame3DSkinWeights([[{boneId:"missing",weight:1}]],rig);
 assert.equal(result.ok,false);assert.equal(result.errors[0].reason,"VERTEX_HAS_NO_VALID_BONE_INFLUENCES");
});
test("pose and skin matrices compose a child bone through its parent",()=>{
 const pose=createGame3DPose(rig,{root:{translation:{x:2,y:0,z:0}}});
 const result=computeGame3DSkinMatrices(rig,pose);
 assert.equal(result.ok,true);assert.equal(result.matrices.length,4);
 assert.deepEqual(result.worldTransforms.spine.position,{x:2,y:1,z:0});
 assert.deepEqual(result.worldTransforms.head.position,{x:2,y:2,z:0});
});
test("skeletal animation samples translation and rotation tracks",()=>{
 const clip={id:"wave",duration:2,tracks:[
  {boneId:"left-arm",property:"rotation",keys:[{time:0,value:{x:0,y:0,z:0,w:1}},{time:2,value:{x:0,y:0,z:1,w:0}}]},
  {boneId:"head",property:"translation",keys:[{time:0,value:{x:0,y:1,z:0}},{time:2,value:{x:0,y:2,z:0}}]}
 ]};
 const result=sampleGame3DSkeletonClip(rig,clip,1);
 assert.equal(result.pose.bones.head.translation.y,1.5);
 assert.ok(Math.abs(result.pose.bones["left-arm"].rotation.z-Math.SQRT1_2)<1e-6);
});
test("retargeting uses hierarchy to disambiguate repeated bone names and accepts explicit maps",()=>{
 const source={bones:[
  {id:"root",name:"Root"},
  {id:"left",name:"Arm",parentId:"root"},
  {id:"left-hand",name:"Hand",parentId:"left"},
  {id:"right",name:"Arm",parentId:"root"},
  {id:"right-hand",name:"Hand",parentId:"right"}
 ]};
 const target={bones:[
  {id:"hips",name:"Root"},
  {id:"arm-r",name:"Arm",parentId:"hips"},
  {id:"hand-r",name:"Hand",parentId:"arm-r"},
  {id:"arm-l",name:"Arm",parentId:"hips"},
  {id:"hand-l",name:"Hand",parentId:"arm-l"}
 ]};
 const result=retargetGame3DSkeletonClip(source,target,{tracks:[
  {boneId:"left",property:"rotation",keys:[{time:0,value:{x:0,y:0,z:0,w:1}}]},
  {boneId:"right",property:"rotation",keys:[{time:0,value:{x:0,y:0,z:0,w:1}}]}
 ]},{boneMap:{left:"arm-l",right:"arm-r"}});
 assert.equal(result.mapping.left,"arm-l");
 assert.equal(result.mapping.right,"arm-r");
 assert.equal(result.clip.tracks.length,2);
});
test("semantic retargeting recognizes common humanoid root and limb naming conventions",()=>{
 const source={bones:[
  {id:"root",name:"Root"},
  {id:"arm",name:"LeftArm",parentId:"root"},
  {id:"forearm",name:"LeftForeArm",parentId:"arm"},
  {id:"hand",name:"LeftHand",parentId:"forearm"}
 ]};
 const target={bones:[
  {id:"hips",name:"Hips"},
  {id:"upper",name:"LeftUpperArm",parentId:"hips"},
  {id:"lower",name:"LeftLowerArm",parentId:"upper"},
  {id:"palm",name:"LeftWrist",parentId:"lower"}
 ]};
 const result=retargetGame3DSkeletonClip(source,target,{tracks:[
  {boneId:"root",property:"rotation",keys:[{time:0,value:{x:0,y:0,z:0,w:1}}]},
  {boneId:"arm",property:"rotation",keys:[{time:0,value:{x:0,y:0,z:0,w:1}}]},
  {boneId:"forearm",property:"rotation",keys:[{time:0,value:{x:0,y:0,z:0,w:1}}]},
  {boneId:"hand",property:"rotation",keys:[{time:0,value:{x:0,y:0,z:0,w:1}}]}
 ]});
 assert.deepEqual(result.mapping,{root:"hips",arm:"upper",forearm:"lower",hand:"palm"});
 assert.equal(result.clip.tracks.length,4);
});
test("retargeting aligns source and target rest rotations and scales limb translation deltas",()=>{
 const source={bones:[
  {id:"root",name:"Root"},
  {id:"arm",name:"Arm",parentId:"root",rest:{translation:{x:1,y:0,z:0},rotation:{x:0,y:0,z:0,w:1}}},
  {id:"hand",name:"Hand",parentId:"arm",rest:{translation:{x:1,y:0,z:0}}}
 ]};
 const target={bones:[
  {id:"hips",name:"Root"},
  {id:"upper",name:"Arm",parentId:"hips",rest:{translation:{x:2,y:0,z:0},rotation:{x:0,y:0,z:Math.SQRT1_2,w:Math.SQRT1_2}}},
  {id:"palm",name:"Hand",parentId:"upper",rest:{translation:{x:2,y:0,z:0}}}
 ]};
 const result=retargetGame3DSkeletonClip(source,target,{duration:1,tracks:[
  {boneId:"arm",property:"rotation",keys:[{time:0,value:{x:0,y:0,z:0,w:1}}]},
  {boneId:"arm",property:"translation",keys:[{time:0,value:{x:2,y:0,z:0}}]}
 ]});
 const rotation=result.clip.tracks[0].keys[0].value;
 assert.ok(Math.abs(rotation.z-Math.SQRT1_2)<1e-6);
 assert.ok(Math.abs(rotation.w-Math.SQRT1_2)<1e-6);
 assert.deepEqual(result.clip.tracks[1].keys[0].value,{x:4,y:0,z:0});
});
test("animation retargeting maps compatible bone names between different rigs",()=>{
 const target={id:"stylized",bones:[{id:"hips",name:"Root"},{id:"chest",name:"Spine",parentId:"hips"},{id:"face",name:"Head",parentId:"chest"}]};
 const clip={id:"walk",duration:1,tracks:[{boneId:"root",property:"translation",keys:[{time:0,value:{x:0,y:0,z:0}}]},{boneId:"left-arm",property:"rotation",keys:[{time:0,value:{x:0,y:0,z:0,w:1}}]}]};
 const result=retargetGame3DSkeletonClip(rig,target,clip);
 assert.equal(result.ok,true);assert.deepEqual(result.mapping,{root:"hips",spine:"chest",head:"face"});
 assert.equal(result.clip.tracks.length,1);assert.deepEqual(result.unmappedSourceBones,["left-arm"]);
});


test("skeleton rigs preserve bounded vertex skin weights and normalize influence totals", () => {
  const rig = createGame3DSkeleton({
    id: "weighted-rig",
    bones: [{ id: "root", name: "Root" }, { id: "arm", name: "Arm", parentId: "root" }],
    skinWeights: [[{ boneId: "root", weight: 0.25 }, { boneId: "arm", weight: 0.75 }]]
  });
  assert.equal(rig.skinWeights.length, 1);
  const normalized = normalizeGame3DSkinWeights(rig.skinWeights, rig, 4);
  assert.equal(normalized.ok, true);
  assert.equal(normalized.vertices[0].length, 2);
  assert.equal(normalized.vertices[0].reduce((sum, item) => sum + item.weight, 0), 1);
  const restored = createGame3DSkeleton(rig);
  assert.equal(restored.skinWeights[0].length, 2);
});


test("skeletons preserve imported mesh bindings, joint constraints and retargeted clips",()=>{
 const source=createGame3DSkeleton({id:"bound-rig",bones:rig.bones,meshBinding:{assetId:"hero.glb",meshName:"HeroMesh",skinIndex:0},constraints:[{id:"head-limit",boneId:"head",type:"rotation-limit",min:{x:-30,y:-45,z:-20},max:{x:30,y:45,z:20}}],retargetedClips:[{id:"wave",duration:1,tracks:[]}]});
 const restored=createGame3DSkeleton(source);
 assert.deepEqual(restored.meshBinding,{assetId:"hero.glb",meshName:"HeroMesh",skinIndex:0,meshIndex:null});
 assert.equal(restored.constraints.length,1);
 assert.equal(restored.retargetedClips[0].id,"wave");
 assert.equal(validateGame3DSkeleton(restored).valid,true);
});

test("joint rotation constraints clamp sampled poses before skin matrices are composed",()=>{
 const constrainedRig=createGame3DSkeleton({id:"limited",bones:rig.bones,constraints:[{id:"head-limit",boneId:"head",type:"rotation-limit",min:{x:-10,y:-10,z:-10},max:{x:10,y:10,z:10}}]});
 const pose=createGame3DPose(constrainedRig,{head:{rotation:{x:0,y:0,z:0.70710678,w:0.70710678}}});
 const constrained=applyGame3DSkeletonConstraints(constrainedRig,pose);
 const matrix=computeGame3DSkinMatrices(constrainedRig,pose);
 assert.equal(matrix.ok,true);
 assert.ok(Math.abs(constrained.bones.head.rotation.z)<0.2);
});

test("joint translation constraints clamp local bone movement",()=>{
 const constrainedRig=createGame3DSkeleton({id:"translation-limited",bones:rig.bones,constraints:[{id:"head-translation",boneId:"head",type:"translation-limit",min:{x:-.1,y:.5,z:-.1},max:{x:.1,y:1.2,z:.1}}]});
 const pose=createGame3DPose(constrainedRig,{head:{translation:{x:5,y:9,z:5}}});
 const constrained=applyGame3DSkeletonConstraints(constrainedRig,pose);
 assert.deepEqual(constrained.bones.head.translation,{x:.1,y:1.2,z:.1});
});

test("skeletal quaternion tracks use shortest-arc spherical interpolation",()=>{
 const rotation120={x:0,y:0,z:Math.sin(Math.PI/3),w:Math.cos(Math.PI/3)};
 const opposite={x:-rotation120.x,y:-rotation120.y,z:-rotation120.z,w:-rotation120.w};
 const clip={id:"turn",duration:1,tracks:[{boneId:"head",property:"rotation",keys:[
  {time:0,value:{x:0,y:0,z:0,w:1}},
  {time:1,value:rotation120}
 ]}]};
 const midpoint=sampleGame3DSkeletonClip(rig,clip,.5).pose.bones.head.rotation;
 assert.ok(Math.abs(Math.hypot(midpoint.x,midpoint.y,midpoint.z,midpoint.w)-1)<1e-9);
 assert.ok(Math.abs(midpoint.z-Math.sin(Math.PI/6))<1e-6);
 assert.ok(Math.abs(midpoint.w-Math.cos(Math.PI/6))<1e-6);
 const reverse=sampleGame3DSkeletonClip(rig,{...clip,tracks:[{...clip.tracks[0],keys:[{time:0,value:{x:0,y:0,z:0,w:1}},{time:1,value:opposite}]}]},.5).pose.bones.head.rotation;
 assert.ok(Math.abs(Math.abs(reverse.x*midpoint.x+reverse.y*midpoint.y+reverse.z*midpoint.z+reverse.w*midpoint.w)-1)<1e-6);
});

test("skeletons support rigs beyond the former 1024-bone truncation without dropping hierarchy",()=>{
 const bones=Array.from({length:1400},(_,i)=>({id:"bone-"+i,name:"Bone "+i,parentId:i?"bone-"+(i-1):null}));
 const result=validateGame3DSkeleton({id:"large-rig",bones});
 assert.equal(result.valid,true);
 assert.equal(result.boneCount,1400);
 assert.equal(result.rootBoneIds.length,1);
 const matrices=computeGame3DSkinMatrices({id:"large-rig",bones});
 assert.equal(matrices.matrices.length,1400);
 assert.equal(matrices.ok,true);
});
test("skeleton pose blending combines translation, scale and quaternion rotation then applies constraints",()=>{
 const base=createGame3DSkeleton(rig);
 const a=createGame3DPose(base,{head:{translation:{x:0,y:1,z:0},rotation:{x:0,y:0,z:0,w:1},scale:{x:1,y:1,z:1}}});
 const b=createGame3DPose(base,{head:{translation:{x:2,y:3,z:4},rotation:{x:0,y:0,z:1,w:0},scale:{x:3,y:3,z:3}}});
 const blended=blendGame3DSkeletonPoses(base,[{pose:a,weight:1},{pose:b,weight:1}]);
 assert.ok(Math.abs(blended.bones.head.translation.x-1)<1e-9);
 assert.ok(Math.abs(blended.bones.head.translation.y-2)<1e-9);
 assert.ok(Math.abs(blended.bones.head.scale.x-2)<1e-9);
 assert.ok(Math.abs(Math.hypot(blended.bones.head.rotation.x,blended.bones.head.rotation.y,blended.bones.head.rotation.z,blended.bones.head.rotation.w)-1)<1e-9);
});

test("CCD inverse kinematics moves a hierarchical limb toward a reachable target",()=>{
 const chainRig={id:"ik-arm",bones:[
  {id:"shoulder",name:"Shoulder"},
  {id:"elbow",name:"Elbow",parentId:"shoulder",rest:{translation:{x:1,y:0,z:0}}},
  {id:"hand",name:"Hand",parentId:"elbow",rest:{translation:{x:1,y:0,z:0}}}
 ]};
 const result=solveGame3DSkeletonCCD(chainRig,createGame3DPose(chainRig),{chain:["shoulder","elbow","hand"],target:{x:1,y:1,z:0},iterations:64,tolerance:.02});
 assert.equal(result.ok,true);
 assert.equal(result.converged,true);
 assert.ok(result.error<=.02);
 assert.ok(Number.isFinite(result.effectorPosition.x));
});
test("CCD inverse kinematics rejects a chain that is not parent-connected",()=>{
 const result=solveGame3DSkeletonCCD(rig,createGame3DPose(rig),{chain:["root","head","left-arm"],target:{x:0,y:2,z:0}});
 assert.equal(result.ok,false);
 assert.ok(result.errors.some(error=>error.reason==="IK_CHAIN_NOT_HIERARCHICAL"));
});
