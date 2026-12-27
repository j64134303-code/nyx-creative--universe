export function solveGame3DRuntimePaletteIK(paletteInput, bonesInput, chainInput, targetInput, options = {}) {
  const palette = paletteInput instanceof Float32Array ? new Float32Array(paletteInput) : new Float32Array(paletteInput || []);
  const bones = Array.isArray(bonesInput) ? bonesInput : [];
  const chain = Array.isArray(chainInput) ? chainInput.map(value => Number.isInteger(value) ? value : bones.findIndex(bone => String(bone?.id || "") === String(value) || String(bone?.name || "") === String(value))) : [];
  const target = { x: Number(targetInput?.x), y: Number(targetInput?.y), z: Number(targetInput?.z) };
  const tolerance = Math.max(0.0001, Math.min(1, Number(options.tolerance) || 0.015));
  const iterations = Math.max(1, Math.min(64, Math.floor(Number(options.iterations) || 12)));
  const weight = Math.max(0, Math.min(1, Number(options.weight ?? 1)));
  const errors = [];
  if (palette.length !== bones.length * 16) errors.push("BONE_PALETTE_SIZE_MISMATCH");
  if (chain.length < 2 || chain.some(index => !Number.isInteger(index) || index < 0 || index >= bones.length)) errors.push("IK_CHAIN_INVALID");
  for (let index = 1; index < chain.length; index++) if (Number(bones[chain[index]]?.parentIndex) !== chain[index - 1]) errors.push("IK_CHAIN_NOT_HIERARCHICAL");
  if (![target.x, target.y, target.z].every(Number.isFinite)) errors.push("IK_TARGET_INVALID");
  if (errors.length || weight <= 0) return { ok: errors.length === 0, converged: false, errors, palette, iterations: 0, error: null, effectorPosition: null };
  const multiply = (a, b) => {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return out;
  };
  const point = (index) => {
    const m = palette.subarray(index * 16, index * 16 + 16), p = bones[index].bindPosition || { x: 0, y: 0, z: 0 };
    return { x: m[0]*p.x+m[4]*p.y+m[8]*p.z+m[12], y: m[1]*p.x+m[5]*p.y+m[9]*p.z+m[13], z: m[2]*p.x+m[6]*p.y+m[10]*p.z+m[14] };
  };
  const fromTo = (a, b) => {
    const al=Math.hypot(a.x,a.y,a.z), bl=Math.hypot(b.x,b.y,b.z);
    if(al<1e-8||bl<1e-8)return {x:0,y:0,z:0,w:1};
    const x=a.x/al,y=a.y/al,z=a.z/al,u=b.x/bl,v=b.y/bl,w=b.z/bl,d=Math.max(-1,Math.min(1,x*u+y*v+z*w));
    if(d<-.999999){let ax=y,ay=-x,az=0;if(Math.hypot(ax,ay,az)<1e-6){ax=0;ay=z;az=-y;}const n=Math.hypot(ax,ay,az)||1;return {x:ax/n,y:ay/n,z:az/n,w:0};}
    const cx=y*w-z*v,cy=z*u-x*w,cz=x*v-y*u,n=Math.hypot(cx,cy,cz,1+d)||1;
    return {x:cx/n,y:cy/n,z:cz/n,w:(1+d)/n};
  };
  const weighted = q => {
    if(weight>=.999999)return q;
    const angle=Math.acos(Math.max(-1,Math.min(1,q.w)));
    if(angle<1e-8)return {x:0,y:0,z:0,w:1};
    const scale=Math.sin(angle*weight)/Math.max(Math.sin(angle),1e-8);
    return {x:q.x*scale,y:q.y*scale,z:q.z*scale,w:Math.cos(angle*weight)};
  };
  const quaternionMultiply = (a,b) => ({x:a.w*b.x+a.x*b.w+a.y*b.z-a.z*b.y,y:a.w*b.y-a.x*b.z+a.y*b.w+a.z*b.x,z:a.w*b.z+a.x*b.y-a.y*b.x+a.z*b.w,w:a.w*b.w-a.x*b.x-a.y*b.y-a.z*b.z});
  const quaternionInverse = q => ({x:-q.x,y:-q.y,z:-q.z,w:q.w});
  const quaternionToEuler = q => {
    const sinr=2*(q.w*q.x+q.y*q.z),cosr=1-2*(q.x*q.x+q.y*q.y),sinp=2*(q.w*q.y-q.z*q.x),siny=2*(q.w*q.z+q.x*q.y),cosy=1-2*(q.y*q.y+q.z*q.z);
    return {x:Math.atan2(sinr,cosr)*180/Math.PI,y:(Math.abs(sinp)>=1?Math.sign(sinp)*Math.PI/2:Math.asin(sinp))*180/Math.PI,z:Math.atan2(siny,cosy)*180/Math.PI};
  };
  const eulerToQuaternion = e => {
    const x=e.x*Math.PI/360,y=e.y*Math.PI/360,z=e.z*Math.PI/360,c1=Math.cos(x),c2=Math.cos(y),c3=Math.cos(z),s1=Math.sin(x),s2=Math.sin(y),s3=Math.sin(z);
    return {x:s1*c2*c3-c1*s2*s3,y:c1*s2*c3+s1*c2*s3,z:c1*c2*s3-s1*s2*c3,w:c1*c2*c3+s1*s2*s3};
  };
  const accumulatedRotations = new Map();
  const constrainJointDelta = (index, delta) => {
    const constraints=Array.isArray(bones[index]?.constraints)?bones[index].constraints:[];
    if(constraints.some(constraint=>constraint?.type==="fixed"))return {x:0,y:0,z:0,w:1};
    const limits=constraints.filter(constraint=>constraint?.type==="rotation-limit");
    if(!limits.length)return delta;
    const previous=accumulatedRotations.get(index)||{x:0,y:0,z:0,w:1};
    const combined=quaternionMultiply(delta,previous),angles=quaternionToEuler(combined);
    for(const constraint of limits)for(const axis of ["x","y","z"]){
      const min=Number(constraint.min?.[axis]??-90),max=Number(constraint.max?.[axis]??90);
      angles[axis]=Math.max(Math.min(min,max),Math.min(Math.max(min,max),angles[axis]));
    }
    const next=eulerToQuaternion(angles);
    accumulatedRotations.set(index,next);
    return quaternionMultiply(next,quaternionInverse(previous));
  };
  const rotateAround = (matrix, p, q) => {
    const {x,y,z,w}=q;
    const r=new Float32Array([1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w),0,2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w),0,2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y),0,0,0,0,1]);
    const to=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,p.x,p.y,p.z,1]),from=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,-p.x,-p.y,-p.z,1]);
    return multiply(multiply(multiply(to,r),from),matrix);
  };
  const endIndex=chain[chain.length-1],distance=p=>Math.hypot(p.x-target.x,p.y-target.y,p.z-target.z);
  let end=point(endIndex),error=distance(end),used=0;
  for(;used<iterations&&error>tolerance;used++){
    for(let i=chain.length-2;i>=0&&error>tolerance;i--){
      const jointIndex=chain[i],pivot=point(jointIndex);end=point(endIndex);
      const delta=constrainJointDelta(jointIndex,weighted(fromTo({x:end.x-pivot.x,y:end.y-pivot.y,z:end.z-pivot.z},{x:target.x-pivot.x,y:target.y-pivot.y,z:target.z-pivot.z})));
      for(let j=i;j<chain.length;j++){const index=chain[j],offset=index*16;palette.set(rotateAround(palette.subarray(offset,offset+16),pivot,delta),offset);}
      end=point(endIndex);error=distance(end);
    }
  }
  end=point(endIndex);error=distance(end);
  return {ok:true,converged:error<=tolerance,errors:[],palette,iterations:used,error,effectorPosition:end};
}