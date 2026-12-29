const clean=(value,max=96)=>String(value??"").replace(/[\u0000-\u001f<>]/g," ").trim().slice(0,max);
const clamp=(value,min,max,fallback=min)=>Math.max(min,Math.min(max,Number.isFinite(Number(value))?Number(value):fallback));
const vector=(value={},fallback={x:0,y:0,z:0})=>({x:clamp(value.x,-1e7,1e7,fallback.x),y:clamp(value.y,-1e7,1e7,fallback.y),z:clamp(value.z,-1e7,1e7,fallback.z)});
const quaternion=(value={})=>{let q={x:clamp(value.x,-1,1,0),y:clamp(value.y,-1,1,0),z:clamp(value.z,-1,1,0),w:clamp(value.w,-1,1,1)};const n=Math.hypot(q.x,q.y,q.z,q.w)||1;return {x:q.x/n,y:q.y/n,z:q.z/n,w:q.w/n};};
const identity=()=>[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
const multiplyMatrix=(a,b)=>{const out=new Array(16).fill(0);for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)out[c*4+r]+=a[k*4+r]*b[c*4+k];return out;};
const quatMultiply=(a,b)=>quaternion({x:a.w*b.x+a.x*b.w+a.y*b.z-a.z*b.y,y:a.w*b.y-a.x*b.z+a.y*b.w+a.z*b.x,z:a.w*b.z+a.x*b.y-a.y*b.x+a.z*b.w,w:a.w*b.w-a.x*b.x-a.y*b.y-a.z*b.z});
const rotateVector=(v,q)=>{const u={x:q.x,y:q.y,z:q.z},s=q.w,d=u.x*v.x+u.y*v.y+u.z*v.z,c={x:u.y*v.z-u.z*v.y,y:u.z*v.x-u.x*v.z,z:u.x*v.y-u.y*v.x};return {x:2*d*u.x+(s*s-(u.x*u.x+u.y*u.y+u.z*u.z))*v.x+2*s*c.x,y:2*d*u.y+(s*s-(u.x*u.x+u.y*u.y+u.z*u.z))*v.y+2*s*c.y,z:2*d*u.z+(s*s-(u.x*u.x+u.y*u.y+u.z*u.z))*v.z+2*s*c.z};};
const trsMatrix=(p,q,s)=>{const {x,y,z,w}=q,xx=x*x,yy=y*y,zz=z*z,xy=x*y,xz=x*z,yz=y*z,wx=w*x,wy=w*y,wz=w*z;return [(1-2*(yy+zz))*s.x,(2*(xy+wz))*s.x,(2*(xz-wy))*s.x,0,(2*(xy-wz))*s.y,(1-2*(xx+zz))*s.y,(2*(yz+wx))*s.y,0,(2*(xz+wy))*s.z,(2*(yz-wx))*s.z,(1-2*(xx+yy))*s.z,0,p.x,p.y,p.z,1];};
function normalizeBone(raw,index){const id=clean(raw?.id||raw?.name||"bone-"+index),name=clean(raw?.name||id);const bind=Array.isArray(raw?.inverseBindMatrix)&&raw.inverseBindMatrix.length===16?raw.inverseBindMatrix.map(v=>clamp(v,-1e12,1e12)):identity();return {id,name,parentId:clean(raw?.parentId,96)||null,rest:{translation:vector(raw?.rest?.translation),rotation:quaternion(raw?.rest?.rotation),scale:vector(raw?.rest?.scale,{x:1,y:1,z:1})},inverseBindMatrix:bind,metadata:raw?.metadata&&typeof raw.metadata==="object"?raw.metadata:{}};}
function normalizeConstraint(raw,index){
 const type=["rotation-limit","translation-limit","fixed"].includes(raw?.type)?raw.type:"rotation-limit";
 return {id:clean(raw?.id||"constraint-"+index),boneId:clean(raw?.boneId),type,min:vector(raw?.min,{x:-90,y:-90,z:-90}),max:vector(raw?.max,{x:90,y:90,z:90})};
}
export function createGame3DSkeleton(input={}){
 const source=Array.isArray(input.bones)?input.bones:[],seen=new Set(),bones=source.map(normalizeBone).filter(b=>b.id&&!seen.has(b.id)&&seen.add(b.id));
 const known=new Set(bones.map(b=>b.id));for(const bone of bones)if(bone.parentId&&!known.has(bone.parentId))bone.parentId=null;
 const skinWeights=Array.isArray(input.skinWeights)?input.skinWeights.map(vertex=>(Array.isArray(vertex)?vertex:vertex?.influences||[]).slice(0,8).map(item=>({boneId:clean(item?.boneId||bones[Number(item?.boneIndex)]?.id),weight:clamp(item?.weight,0,1,0)})).filter(item=>item.boneId&&item.weight>0)):[];
 const binding=input.meshBinding&&typeof input.meshBinding==="object"?{assetId:clean(input.meshBinding.assetId,120),meshName:clean(input.meshBinding.meshName,160),skinIndex:Number.isInteger(input.meshBinding.skinIndex)?input.meshBinding.skinIndex:null,meshIndex:Number.isInteger(input.meshBinding.meshIndex)?input.meshBinding.meshIndex:null}:null;
 const constraints=Array.isArray(input.constraints)?input.constraints.map(normalizeConstraint):[];
 const retargetedClips=Array.isArray(input.retargetedClips)?input.retargetedClips.slice():[];
 return {version:1,id:clean(input.id||input.name||"skeleton"),name:clean(input.name||"NYX Skeleton",120),bones,skinWeights,meshBinding:binding,constraints,retargetedClips};
}
export function validateGame3DSkeleton(input={}){
 const skeleton=createGame3DSkeleton(input),byId=new Map(skeleton.bones.map(b=>[b.id,b])),errors=[];
 if(!skeleton.bones.length)errors.push({reason:"SKELETON_HAS_NO_BONES"});
 for(const bone of skeleton.bones){if(bone.parentId===bone.id)errors.push({boneId:bone.id,reason:"BONE_SELF_PARENT"});const seen=new Set([bone.id]);let parent=bone.parentId;while(parent){if(seen.has(parent)){errors.push({boneId:bone.id,reason:"BONE_HIERARCHY_CYCLE"});break;}seen.add(parent);parent=byId.get(parent)?.parentId||null;}}
 for(const constraint of skeleton.constraints){if(!byId.has(constraint.boneId))errors.push({constraintId:constraint.id,reason:"CONSTRAINT_BONE_MISSING"});for(const axis of ["x","y","z"])if(constraint.min[axis]>constraint.max[axis])errors.push({constraintId:constraint.id,reason:"CONSTRAINT_LIMITS_INVERTED",axis});}
 return {valid:errors.length===0,errors,skeleton,boneCount:skeleton.bones.length,rootBoneIds:skeleton.bones.filter(b=>!b.parentId).map(b=>b.id)};
}
export function normalizeGame3DSkinWeights(vertices=[],skeletonInput={},maxInfluences=4){const skeleton=createGame3DSkeleton(skeletonInput),byId=new Map(skeleton.bones.map((b,i)=>[b.id,i])),limit=Math.max(1,Math.min(8,Math.floor(Number(maxInfluences)||4))),errors=[];const normalized=(Array.isArray(vertices)?vertices:[]).map((raw,index)=>{const influences=(Array.isArray(raw)?raw:raw?.influences||[]).map(item=>({boneIndex:Number.isInteger(item.boneIndex)?item.boneIndex:byId.get(item.boneId),weight:Math.max(0,Number(item.weight)||0)})).filter(item=>Number.isInteger(item.boneIndex)&&item.boneIndex>=0&&item.boneIndex<skeleton.bones.length&&item.weight>0).sort((a,b)=>b.weight-a.weight).slice(0,limit);const total=influences.reduce((sum,item)=>sum+item.weight,0);if(!total)errors.push({vertex:index,reason:"VERTEX_HAS_NO_VALID_BONE_INFLUENCES"});return influences.map(item=>({boneIndex:item.boneIndex,weight:item.weight/(total||1)}));});return {ok:errors.length===0,vertices:normalized,errors,maxInfluences:limit};}
export function createGame3DPose(skeletonInput={},overrides={}){const skeleton=createGame3DSkeleton(skeletonInput),pose={};for(const bone of skeleton.bones){const patch=overrides[bone.id]||{};pose[bone.id]={translation:vector(patch.translation,bone.rest.translation),rotation:quaternion(patch.rotation||bone.rest.rotation),scale:vector(patch.scale,bone.rest.scale)};}return {skeletonId:skeleton.id,bones:pose};}
export function applyGame3DSkeletonConstraints(skeletonInput={},poseInput={}){
 const skeleton=createGame3DSkeleton(skeletonInput),source=poseInput.bones||{},bones={};
 for(const bone of skeleton.bones){const raw=source[bone.id]||{};bones[bone.id]={translation:vector(raw.translation,bone.rest.translation),rotation:quaternion(raw.rotation||bone.rest.rotation),scale:vector(raw.scale,bone.rest.scale)};}
 const toEuler=q=>{const sinr=2*(q.w*q.x+q.y*q.z),cosr=1-2*(q.x*q.x+q.y*q.y),sinp=2*(q.w*q.y-q.z*q.x),siny=2*(q.w*q.z+q.x*q.y),cosy=1-2*(q.y*q.y+q.z*q.z);return {x:Math.atan2(sinr,cosr)*180/Math.PI,y:(Math.abs(sinp)>=1?Math.sign(sinp)*Math.PI/2:Math.asin(sinp))*180/Math.PI,z:Math.atan2(siny,cosy)*180/Math.PI};};
 const fromEuler=e=>{const x=e.x*Math.PI/180/2,y=e.y*Math.PI/180/2,z=e.z*Math.PI/180/2,c1=Math.cos(x),c2=Math.cos(y),c3=Math.cos(z),s1=Math.sin(x),s2=Math.sin(y),s3=Math.sin(z);return quaternion({x:s1*c2*c3-c1*s2*s3,y:c1*s2*c3+s1*c2*s3,z:c1*c2*s3-s1*s2*c3,w:c1*c2*c3+s1*s2*s3});};
 const byId=new Map(skeleton.bones.map(b=>[b.id,b]));
 for(const constraint of skeleton.constraints){const bone=byId.get(constraint.boneId),pose=bones[constraint.boneId];if(!bone||!pose)continue;if(constraint.type==="fixed"){pose.translation={...bone.rest.translation};pose.rotation={...bone.rest.rotation};pose.scale={...bone.rest.scale};continue;}if(constraint.type==="translation-limit"){for(const axis of ["x","y","z"])pose.translation[axis]=clamp(pose.translation[axis],constraint.min[axis],constraint.max[axis],bone.rest.translation[axis]);continue;}const angles=toEuler(pose.rotation);for(const axis of ["x","y","z"])angles[axis]=clamp(angles[axis],constraint.min[axis],constraint.max[axis],0);pose.rotation=fromEuler(angles);}
 return {skeletonId:skeleton.id,bones};
}
export function computeGame3DSkinMatrices(skeletonInput={},poseInput={}){const skeleton=createGame3DSkeleton(skeletonInput),constrained=applyGame3DSkeletonConstraints(skeleton,poseInput),pose=constrained.bones||{},byId=new Map(skeleton.bones.map(b=>[b.id,b])),world=new Map(),visiting=new Set(),errors=[];function visit(bone){if(world.has(bone.id))return world.get(bone.id);if(visiting.has(bone.id)){errors.push({boneId:bone.id,reason:"BONE_HIERARCHY_CYCLE"});return {position:{x:0,y:0,z:0},rotation:{x:0,y:0,z:0,w:1},scale:{x:1,y:1,z:1},matrix:identity()};}visiting.add(bone.id);const local=pose[bone.id]||bone.rest,p=vector(local.translation,bone.rest.translation),q=quaternion(local.rotation||bone.rest.rotation),s=vector(local.scale,bone.rest.scale);let result={position:p,rotation:q,scale:s};if(bone.parentId&&byId.has(bone.parentId)){const parent=visit(byId.get(bone.parentId)),scaled={x:p.x*parent.scale.x,y:p.y*parent.scale.y,z:p.z*parent.scale.z},offset=rotateVector(scaled,parent.rotation);result={position:{x:parent.position.x+offset.x,y:parent.position.y+offset.y,z:parent.position.z+offset.z},rotation:quatMultiply(parent.rotation,q),scale:{x:parent.scale.x*s.x,y:parent.scale.y*s.y,z:parent.scale.z*s.z}};}result.matrix=trsMatrix(result.position,result.rotation,result.scale);visiting.delete(bone.id);world.set(bone.id,result);return result;}for(const bone of skeleton.bones)visit(bone);const matrices=skeleton.bones.map(bone=>multiplyMatrix(world.get(bone.id).matrix,bone.inverseBindMatrix));return {ok:errors.length===0,skeletonId:skeleton.id,boneIds:skeleton.bones.map(b=>b.id),matrices,worldTransforms:Object.fromEntries([...world.entries()].map(([id,v])=>[id,{position:v.position,rotation:v.rotation,scale:v.scale}])),errors};}
function interpolateQuaternion(a,b,t){
 const qa=quaternion(a),qb=quaternion(b);let dot=qa.x*qb.x+qa.y*qb.y+qa.z*qb.z+qa.w*qb.w;
 // q and -q represent the same orientation; choose the shortest arc.
 if(dot<0){dot=-dot;qb.x=-qb.x;qb.y=-qb.y;qb.z=-qb.z;qb.w=-qb.w;}
 if(dot>.9995)return quaternion({x:qa.x+(qb.x-qa.x)*t,y:qa.y+(qb.y-qa.y)*t,z:qa.z+(qb.z-qa.z)*t,w:qa.w+(qb.w-qa.w)*t});
 const theta=Math.acos(Math.max(-1,Math.min(1,dot))),sinTheta=Math.sin(theta);
 if(Math.abs(sinTheta)<1e-8)return qa;
 const left=Math.sin((1-t)*theta)/sinTheta,right=Math.sin(t*theta)/sinTheta;
 return quaternion({x:qa.x*left+qb.x*right,y:qa.y*left+qb.y*right,z:qa.z*left+qb.z*right,w:qa.w*left+qb.w*right});
}
function interpolate(a,b,t){if(a&&typeof a==="object"&&b&&typeof b==="object"&&["x","y","z","w"].every(key=>Number.isFinite(Number(a[key]))&&Number.isFinite(Number(b[key]))))return interpolateQuaternion(a,b,t);if(Array.isArray(a)&&Array.isArray(b))return a.map((v,i)=>Number(v)+(Number(b[i]??v)-Number(v))*t);if(a&&typeof a==="object"&&b&&typeof b==="object")return Object.fromEntries(Object.keys(a).map(k=>[k,(Number(a[k])||0)+((Number(b[k])||0)-(Number(a[k])||0))*t]));return (Number(a)||0)+((Number(b)||0)-(Number(a)||0))*t;}
export function sampleGame3DSkeletonClip(skeletonInput={},clip={},time=0){const skeleton=createGame3DSkeleton(skeletonInput),duration=Math.max(.0001,Number(clip.duration)||0.0001),t=Math.max(0,Math.min(duration,Number(time)||0)),pose=createGame3DPose(skeleton);for(const track of Array.isArray(clip.tracks)?clip.tracks:[]){const boneId=clean(track.boneId||track.target);if(!pose.bones[boneId])continue;const property=["translation","rotation","scale"].includes(track.property)?track.property:null;if(!property)continue;const keys=(Array.isArray(track.keys)?track.keys:[]).filter(k=>Number.isFinite(Number(k.time))).sort((a,b)=>a.time-b.time);if(!keys.length)continue;let left=keys[0],right=keys.at(-1);for(let i=1;i<keys.length;i++)if(Number(keys[i].time)>=t){left=keys[i-1];right=keys[i];break;}const span=Math.max(.000001,Number(right.time)-Number(left.time)),alpha=Math.max(0,Math.min(1,(t-Number(left.time))/span)),value=interpolate(left.value,right.value,alpha);pose.bones[boneId][property]=property==="rotation"?quaternion(value):vector(value,pose.bones[boneId][property]);}return {clipId:clean(clip.id||"clip"),time:t,duration,pose:applyGame3DSkeletonConstraints(skeleton,pose)};}
export function normalizeRetargetName(value){
 const name=clean(value,120).toLowerCase().replace(/^(mixamorig|armature|skeleton)[:_ -]?/,"").replace(/[^a-z0-9]+/g,"");
 const aliases={
  hips:"root",pelvis:"root",root:"root",
  spine1:"spine",spine2:"spine",spine:"spine",chest:"chest",upperchest:"chest",
  leftarm:"leftupperarm",leftupperarm:"leftupperarm",leftshoulder:"leftupperarm",
  rightarm:"rightupperarm",rightupperarm:"rightupperarm",rightshoulder:"rightupperarm",
  leftforearm:"leftlowerarm",leftlowerarm:"leftlowerarm",leftwrist:"lefthand",lefthand:"lefthand",
  rightforearm:"rightlowerarm",rightlowerarm:"rightlowerarm",rightwrist:"righthand",righthand:"righthand",
  leftupleg:"leftupperleg",leftupperleg:"leftupperleg",leftthigh:"leftupperleg",
  rightupleg:"rightupperleg",rightupperleg:"rightupperleg",rightthigh:"rightupperleg",
  leftleg:"leftlowerleg",leftshin:"leftlowerleg",leftlowerleg:"leftlowerleg",
  rightleg:"rightlowerleg",rightshin:"rightlowerleg",rightlowerleg:"rightlowerleg",
  leftfoot:"leftfoot",leftankle:"leftfoot",rightfoot:"rightfoot",rightankle:"rightfoot"
 };
 return aliases[name]||name;
}
function boneDepth(bone,byId){let depth=0,parent=bone.parentId,seen=new Set([bone.id]);while(parent&&byId.has(parent)&&!seen.has(parent)){seen.add(parent);depth++;parent=byId.get(parent).parentId;}return depth;}
function boneRestLength(bone,children){const child=children.get(bone.id)?.[0];if(!child)return 1;const offset=child.rest.translation;return Math.max(1e-4,Math.hypot(offset.x,offset.y,offset.z));}
function quatInverse(value){const q=quaternion(value);return {x:-q.x,y:-q.y,z:-q.z,w:q.w};}
export function retargetGame3DSkeletonClip(sourceInput={},targetInput={},clip={},options={}){
 const source=createGame3DSkeleton(sourceInput),target=createGame3DSkeleton(targetInput),sourceById=new Map(source.bones.map(b=>[b.id,b])),targetById=new Map(target.bones.map(b=>[b.id,b]));
 const sourceChildren=new Map(),targetChildren=new Map();
 for(const bone of source.bones)if(bone.parentId){const list=sourceChildren.get(bone.parentId)||[];list.push(bone);sourceChildren.set(bone.parentId,list);}
 for(const bone of target.bones)if(bone.parentId){const list=targetChildren.get(bone.parentId)||[];list.push(bone);targetChildren.set(bone.parentId,list);}
 const explicit=options.boneMap&&typeof options.boneMap==="object"?options.boneMap:{},mapping={};
 for(const bone of source.bones){const requested=explicit[bone.id];if(requested&&targetById.has(requested)){mapping[bone.id]=requested;continue;}
  const name=normalizeRetargetName(bone.name||bone.id),candidates=target.bones.filter(candidate=>normalizeRetargetName(candidate.name||candidate.id)===name);
  if(!candidates.length)continue;
  const sourceParent=bone.parentId?normalizeRetargetName(sourceById.get(bone.parentId)?.name):"";
  candidates.sort((a,b)=>{
   const score=candidate=>{const parent=candidate.parentId?normalizeRetargetName(targetById.get(candidate.parentId)?.name):"";const parentMatch=sourceParent&&parent===sourceParent?100:sourceParent&&!parent?-15:0;const depthMatch=boneDepth(bone,sourceById)===boneDepth(candidate,targetById)?20:0;const childCount=Math.abs((sourceChildren.get(bone.id)||[]).length-(targetChildren.get(candidate.id)||[]).length);return parentMatch+depthMatch-childCount*4;};
   return score(b)-score(a);
  });
  mapping[bone.id]=candidates[0].id;
 }
 const tracks=(Array.isArray(clip.tracks)?clip.tracks:[]).filter(track=>mapping[track.boneId||track.target]).map(track=>{
  const sourceId=track.boneId||track.target,targetId=mapping[sourceId],sourceBone=sourceById.get(sourceId),targetBone=targetById.get(targetId),property=track.property||(/\.quaternion$/.test(track.name||"")?"rotation":/\.position$/.test(track.name||"")?"translation":null);
  const sourceLength=boneRestLength(sourceBone,sourceChildren),targetLength=boneRestLength(targetBone,targetChildren),lengthRatio=Math.max(.1,Math.min(10,targetLength/sourceLength));
  const keys=(Array.isArray(track.keys)?track.keys:[]).map(key=>{
   if(property==="rotation"&&key.value&&typeof key.value==="object"){const correction=quatMultiply(targetBone.rest.rotation,quatInverse(sourceBone.rest.rotation));return {...key,value:quatMultiply(correction,quaternion(key.value))};}
   if(property==="translation"&&key.value&&typeof key.value==="object"){const base=sourceBone.rest.translation,targetBase=targetBone.rest.translation;return {...key,value:{x:targetBase.x+(Number(key.value.x??base.x)-base.x)*lengthRatio,y:targetBase.y+(Number(key.value.y??base.y)-base.y)*lengthRatio,z:targetBase.z+(Number(key.value.z??base.z)-base.z)*lengthRatio}};}
   return {...key};
  });
  return {...track,boneId:targetId,target:targetId,...(keys.length?{keys}:{})};
 });
 return {ok:tracks.length>0,mapping,matchedBoneCount:Object.keys(mapping).length,clip:{...clip,id:clean((clip.id||"clip")+"-retargeted"),tracks},unmappedSourceBones:source.bones.filter(b=>!mapping[b.id]).map(b=>b.id),unmappedTargetBones:target.bones.filter(b=>!Object.values(mapping).includes(b.id)).map(b=>b.id)};
}

export function blendGame3DSkeletonPoses(skeletonInput={},layers=[]){
 const skeleton=createGame3DSkeleton(skeletonInput),valid=(Array.isArray(layers)?layers:[]).filter(layer=>layer?.pose?.bones&&Number.isFinite(Number(layer.weight))&&Number(layer.weight)>0),total=valid.reduce((sum,layer)=>sum+Number(layer.weight),0);
 if(!valid.length||total<=0)return createGame3DPose(skeleton);
 const bones={};
 for(const bone of skeleton.bones){
  const base=bone.rest,entries=valid.map(layer=>({pose:layer.pose.bones[bone.id],weight:Number(layer.weight)/total})).filter(entry=>entry.pose);
  if(!entries.length){bones[bone.id]={translation:{...base.translation},rotation:{...base.rotation},scale:{...base.scale}};continue;}
  let translation={x:0,y:0,z:0},scale={x:0,y:0,z:0},rotation=quaternion(entries[0].pose.rotation||base.rotation),accumulated=entries[0].weight;
  translation={x:entries[0].pose.translation?.x??base.translation.x,y:entries[0].pose.translation?.y??base.translation.y,z:entries[0].pose.translation?.z??base.translation.z};
  scale={x:entries[0].pose.scale?.x??base.scale.x,y:entries[0].pose.scale?.y??base.scale.y,z:entries[0].pose.scale?.z??base.scale.z};
  for(let i=1;i<entries.length;i++){const entry=entries[i],nextWeight=entry.weight,combined=accumulated+nextWeight,alpha=nextWeight/combined,p=entry.pose;translation={x:translation.x+((p.translation?.x??base.translation.x)-translation.x)*alpha,y:translation.y+((p.translation?.y??base.translation.y)-translation.y)*alpha,z:translation.z+((p.translation?.z??base.translation.z)-translation.z)*alpha};scale={x:scale.x+((p.scale?.x??base.scale.x)-scale.x)*alpha,y:scale.y+((p.scale?.y??base.scale.y)-scale.y)*alpha,z:scale.z+((p.scale?.z??base.scale.z)-scale.z)*alpha};rotation=interpolateQuaternion(rotation,p.rotation||base.rotation,alpha);accumulated=combined;}
  bones[bone.id]={translation,rotation,scale};
 }
 return applyGame3DSkeletonConstraints(skeleton,{skeletonId:skeleton.id,bones});
}

function inverseQuaternion(q){const n=quaternion(q);return {x:-n.x,y:-n.y,z:-n.z,w:n.w};}
function cross3(a,b){return {x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x};}
function dot3(a,b){return a.x*b.x+a.y*b.y+a.z*b.z;}
function fromToQuaternion(from,to){
 const a=vector(from),b=vector(to),al=Math.hypot(a.x,a.y,a.z),bl=Math.hypot(b.x,b.y,b.z);
 if(al<1e-9||bl<1e-9)return {x:0,y:0,z:0,w:1};
 const u={x:a.x/al,y:a.y/al,z:a.z/al},v={x:b.x/bl,y:b.y/bl,z:b.z/bl},d=clamp(dot3(u,v),-1,1,1);
 if(d<-.999999){let axis=cross3(u,{x:1,y:0,z:0});if(Math.hypot(axis.x,axis.y,axis.z)<1e-6)axis=cross3(u,{x:0,y:1,z:0});const n=Math.hypot(axis.x,axis.y,axis.z)||1;return quaternion({x:axis.x/n,y:axis.y/n,z:axis.z/n,w:0});}
 const c=cross3(u,v);return quaternion({x:c.x,y:c.y,z:c.z,w:1+d});
}
/**
 * Iterative CCD inverse kinematics. chain is ordered root-to-effector and
 * target is expressed in skeleton/model space. Returns a constrained pose
 * plus convergence diagnostics; it never mutates the supplied pose.
 */
export function solveGame3DSkeletonCCD(skeletonInput={},poseInput={},options={}){
 const skeleton=createGame3DSkeleton(skeletonInput),byId=new Map(skeleton.bones.map(b=>[b.id,b]));
 const chain=(Array.isArray(options.chain)?options.chain:[]).map(String);
 const errors=[];
 if(chain.length<2||chain.some(id=>!byId.has(id)))errors.push({reason:"IK_CHAIN_INVALID"});
 for(let i=1;i<chain.length;i++)if(byId.get(chain[i]).parentId!==chain[i-1])errors.push({reason:"IK_CHAIN_NOT_HIERARCHICAL",boneId:chain[i]});
 const target=vector(options.target),tolerance=clamp(options.tolerance,1e-5,1,0.01),iterations=Math.floor(clamp(options.iterations,1,256,24));
 if(errors.length)return {ok:false,converged:false,errors,pose:applyGame3DSkeletonConstraints(skeleton,poseInput),iterations:0,effectorPosition:null,error:null};
 const pose={skeletonId:skeleton.id,bones:{...createGame3DPose(skeleton,poseInput.bones||{}).bones}};
 let result=computeGame3DSkinMatrices(skeleton,pose),effector=()=>result.worldTransforms[chain[chain.length-1]].position;
 let error=Math.hypot(effector().x-target.x,effector().y-target.y,effector().z-target.z),used=0;
 for(;used<iterations&&error>tolerance;used++){
  for(let index=chain.length-2;index>=0&&error>tolerance;index--){
   result=computeGame3DSkinMatrices(skeleton,pose);
   const joint=result.worldTransforms[chain[index]],end=effector();
   const delta=fromToQuaternion({x:end.x-joint.position.x,y:end.y-joint.position.y,z:end.z-joint.position.z},{x:target.x-joint.position.x,y:target.y-joint.position.y,z:target.z-joint.position.z});
   const parentId=byId.get(chain[index]).parentId,parentWorld=parentId?result.worldTransforms[parentId].rotation:{x:0,y:0,z:0,w:1};
   const localDelta=quatMultiply(quatMultiply(inverseQuaternion(parentWorld),delta),parentWorld);
   pose.bones[chain[index]]={...pose.bones[chain[index]],rotation:quatMultiply(localDelta,pose.bones[chain[index]].rotation)};
   pose.bones[chain[index]].rotation=quaternion(pose.bones[chain[index]].rotation);
   result=computeGame3DSkinMatrices(skeleton,pose);
   const current=effector();error=Math.hypot(current.x-target.x,current.y-target.y,current.z-target.z);
  }
 }
 const finalPose=applyGame3DSkeletonConstraints(skeleton,pose),finalResult=computeGame3DSkinMatrices(skeleton,finalPose),position=finalResult.worldTransforms[chain[chain.length-1]].position;
 error=Math.hypot(position.x-target.x,position.y-target.y,position.z-target.z);
 return {ok:finalResult.ok,converged:error<=tolerance,errors:finalResult.errors,pose:finalPose,iterations:used,effectorPosition:position,error};
}
