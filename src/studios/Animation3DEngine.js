const VERTEX=`
attribute vec3 position; uniform mat4 mvp;
void main(){gl_Position=mvp*vec4(position,1.0);}
`;
const FRAGMENT=`
precision mediump float; uniform vec4 tint;
void main(){gl_FragColor=tint;}
`;
function compile(gl,type,source){const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){const message=gl.getShaderInfoLog(shader)||"WebGL shader compilation failed.";gl.deleteShader(shader);throw new Error(message);}return shader;}
function matMul(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];return o;}
function perspective(fov,aspect,near,far){const f=1/Math.tan(fov/2),nf=1/(near-far);return new Float32Array([f/aspect,0,0,0,0,f,0,0,0,0,(far+near)*nf,-1,0,0,2*far*near*nf,0]);}
function translate(x,y,z){return new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1]);}
function rotateY(a){const c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1]);}
function rotateX(a){const c=Math.cos(a),s=Math.sin(a);return new Float32Array([1,0,0,0,0,c,s,0,0,-s,c,0,0,0,0,1]);}
function rotateZ(a){const c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,s,0,0,-s,c,0,0,0,0,1,0,0,0,0,1]);}
function scale(x,y,z){return new Float32Array([x,0,0,0,0,y,0,0,0,0,z,0,0,0,0,1]);}
function cubeVertices(){return new Float32Array([-1,-1,1,1,-1,1,1,1,1,-1,-1,1,1,1,1,-1,1,1,1,-1,-1,-1,-1,-1,-1,1,-1,1,-1,-1,-1,1,-1,1,1,-1,-1,1,1,1,1,1,-1,-1,1,1,1,1,-1,-1,1,-1,-1,-1,-1,1,-1,1,-1,-1,-1,1,1,-1,1,-1,-1,1,1,-1,1,1,1,-1,1,1,1,1,-1,-1,-1,-1,-1,1,-1,1,1,-1,-1,-1,-1,1,1,-1,1,-1]);}
function sphereVertices(rows=16,cols=24){const v=[];for(let y=0;y<rows;y++){const a=y*Math.PI/rows,b=(y+1)*Math.PI/rows;for(let x=0;x<cols;x++){const c=x*2*Math.PI/cols,d=(x+1)*2*Math.PI/cols,p=(t,q)=>[Math.sin(t)*Math.cos(q),Math.cos(t),Math.sin(t)*Math.sin(q)],A=p(a,c),B=p(b,c),C=p(b,d),D=p(a,d);v.push(...A,...B,...C,...A,...C,...D);}}return new Float32Array(v);}
export function parseOBJ(text){
 const positions=[],vertices=[];
 for(const raw of String(text||"").split(/\r?\n/)){const line=raw.trim();if(line.startsWith("v ")){const n=line.slice(2).trim().split(/\s+/).slice(0,3).map(Number);if(n.length===3&&n.every(Number.isFinite)){if(positions.length>=100000)throw new Error("This OBJ file exceeds the mobile editor vertex limit.");positions.push(n);}}else if(line.startsWith("f ")){const face=line.slice(2).trim().split(/\s+/).map(part=>{const i=Number(part.split("/")[0]);return i<0?positions.length+i:i-1;});for(let i=1;i<face.length-1;i++)for(const index of [face[0],face[i],face[i+1]]){if(!positions[index])throw new Error("OBJ face references a missing vertex.");vertices.push(...positions[index]);}}}
 if(vertices.length<9)throw new Error("This OBJ file has no triangulated faces to render.");
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];for(let i=0;i<vertices.length;i+=3)for(let axis=0;axis<3;axis++){min[axis]=Math.min(min[axis],vertices[i+axis]);max[axis]=Math.max(max[axis],vertices[i+axis]);}const center=min.map((v,i)=>(v+max[i])/2),extent=Math.max(...max.map((v,i)=>v-min[i]),.001),normalized=[];
 for(let i=0;i<vertices.length;i+=3)normalized.push((vertices[i]-center[0])/extent*2,(vertices[i+1]-center[1])/extent*2,(vertices[i+2]-center[2])/extent*2);
 return new Float32Array(normalized);
}
const clone=value=>JSON.parse(JSON.stringify(value));
export function create3DAnimationRenderer(canvas,{colour="#b68ae8",character={},pose="walk"}={}){
 if(!canvas)throw new Error("A canvas is required for 3D rendering.");
 const gl=canvas.getContext("webgl",{alpha:false,antialias:true,preserveDrawingBuffer:true});
 if(!gl)throw new Error("WebGL is unavailable on this device; NYX cannot render this 3D scene here.");
 const program=gl.createProgram(),vs=compile(gl,gl.VERTEX_SHADER,VERTEX),fs=compile(gl,gl.FRAGMENT_SHADER,FRAGMENT);
 gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)||"3D shader linking failed.");
 gl.useProgram(program);const position=gl.getAttribLocation(program,"position"),mvpLocation=gl.getUniformLocation(program,"mvp"),tint=gl.getUniformLocation(program,"tint");
 const makeBuffer=data=>{const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);return {buffer,count:data.length/3};};
 const buffers={cube:makeBuffer(cubeVertices()),sphere:makeBuffer(sphereVertices())};const customBuffers=new Map();
 gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);gl.clearColor(.035,.025,.06,1);
 const projection=perspective(Math.PI/4,canvas.width/canvas.height,.1,100),parse=hex=>{const h=/^#[0-9a-f]{6}$/i.test(hex)?hex:"#b68ae8";return [1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255);},base=parse(colour);
 const design=character&&typeof character==="object"?character:{};
 const description=[design.visualDescription,design.appearance,design.description,design.wardrobe].filter(Boolean).join(" ").toLowerCase();
 const resolveCharacterColor=(value,fallback,palette)=>{if(/^#[0-9a-f]{6}$/i.test(String(value||"")))return value;const match=Object.entries(palette).find(([word])=>new RegExp("\\b"+word+"\\b","i").test(String(value||"")+" "+description));return match?.[1]||fallback;};
 const wardrobeColor=resolveCharacterColor(design.wardrobeColor||design.clothingColor,"#73508f",{black:"#302832",green:"#426b4f",red:"#9b4550",blue:"#3b5c87",navy:"#293c59",white:"#d8d0c3",cream:"#d8c7a4",brown:"#72513c",purple:"#75508e",yellow:"#b99a45"});
 const skinColor=resolveCharacterColor(design.skinColor||design.skinTone,"#b98262",{pale:"#d7ad91",fair:"#d2a184",light:"#c78e70",olive:"#a97857",brown:"#8d5d43",dark:"#573a2f"});
 const hairColor=resolveCharacterColor(design.hairColor,"#241923",{black:"#1f1a22",brown:"#543a2f",blonde:"#c3a060",red:"#8b3e32",grey:"#8c8a8e",gray:"#8c8a8e",white:"#d8d3cf"});
 const boneDefinitions=[
  {name:"hips",parent:null,offset:[0,0,0],length:0.22,radius:0.34,colour:"#73508f"},
  {name:"spine",parent:"hips",offset:[0,0.08,0],length:0.68,radius:0.28,colour:"#9a70ba"},
  {name:"neck",parent:"spine",offset:[0,0.66,0],length:0.18,radius:0.12,colour:"#bd91d9"},
  {name:"head",parent:"neck",offset:[0,0.18,0],length:0.36,radius:0.25,colour:"#d5b2ed",head:true},
  {name:"leftShoulder",parent:"spine",offset:[-0.28,0.54,0],length:0.16,radius:0.14,colour:"#9a70ba"},
  {name:"leftUpperArm",parent:"leftShoulder",offset:[-0.04,-0.06,0],length:0.43,radius:0.105,colour:"#9a70ba"},
  {name:"leftForearm",parent:"leftUpperArm",offset:[0,-0.43,0],length:0.4,radius:0.085,colour:"#b68ae8"},
  {name:"leftHand",parent:"leftForearm",offset:[0,-0.4,0],length:0.17,radius:0.09,colour:"#d5b2ed"},
  {name:"rightShoulder",parent:"spine",offset:[0.28,0.54,0],length:0.16,radius:0.14,colour:"#9a70ba"},
  {name:"rightUpperArm",parent:"rightShoulder",offset:[0.04,-0.06,0],length:0.43,radius:0.105,colour:"#9a70ba"},
  {name:"rightForearm",parent:"rightUpperArm",offset:[0,-0.43,0],length:0.4,radius:0.085,colour:"#b68ae8"},
  {name:"rightHand",parent:"rightForearm",offset:[0,-0.4,0],length:0.17,radius:0.09,colour:"#d5b2ed"},
  {name:"leftThigh",parent:"hips",offset:[-0.17,-0.1,0],length:0.52,radius:0.14,colour:"#79569a"},
  {name:"leftShin",parent:"leftThigh",offset:[0,-0.52,0],length:0.5,radius:0.105,colour:"#9a70ba"},
  {name:"leftFoot",parent:"leftShin",offset:[0,-0.5,0],length:0.2,radius:0.12,colour:"#b68ae8"},
  {name:"rightThigh",parent:"hips",offset:[0.17,-0.1,0],length:0.52,radius:0.14,colour:"#79569a"},
  {name:"rightShin",parent:"rightThigh",offset:[0,-0.52,0],length:0.5,radius:0.105,colour:"#9a70ba"},
  {name:"rightFoot",parent:"rightShin",offset:[0,-0.5,0],length:0.2,radius:0.12,colour:"#b68ae8"}
];
boneDefinitions.forEach(bone=>{bone.colour=["head","neck","leftHand","rightHand"].includes(bone.name)?skinColor:wardrobeColor;});
const posePresets={
 idle:{},
 walk:{leftUpperArm:[-.45,0,0],rightUpperArm:[.45,0,0],leftThigh:[.48,0,0],rightThigh:[-.48,0,0],leftShin:[-.2,0,0],rightShin:[.2,0,0]},
 run:{leftUpperArm:[-.85,0,0],rightUpperArm:[.85,0,0],leftThigh:[.85,0,0],rightThigh:[-.85,0,0],leftShin:[-.65,0,0],rightShin:[.65,0,0]},
 wave:{rightUpperArm:[0,0,-2.35],rightForearm:[0,0,-1.1],leftUpperArm:[.08,0,0]},
 reach:{rightUpperArm:[0,0,-1.35],rightForearm:[0,0,-.45],leftUpperArm:[0,0,-.25]},
 crouch:{leftThigh:[.95,0,0],rightThigh:[-.95,0,0],leftShin:[-1.15,0,0],rightShin:[1.15,0,0],spine:[-.18,0,0]},
 startled:{leftUpperArm:[0,0,2.05],rightUpperArm:[0,0,-2.05],leftForearm:[0,0,.65],rightForearm:[0,0,-.65],spine:[-.08,0,0]}
};
let scene={version:1,objects:[],keyframes:[],skeleton:{bones:boneDefinitions.map(b=>({...b,rotation:clone(posePresets[pose]?.[b.name]||[0,0,0])})),pose:posePresets[pose]?pose:"walk"},boneKeyframes:[]},yaw=0,pitch=0,distance=8,drag=null,disposed=false;
 const pointerDown=e=>{drag={x:e.clientX,y:e.clientY};canvas.setPointerCapture?.(e.pointerId);};
 const pointerMove=e=>{if(!drag)return;yaw+=(e.clientX-drag.x)*.008;pitch=Math.max(-1.25,Math.min(1.25,pitch+(e.clientY-drag.y)*.008));drag={x:e.clientX,y:e.clientY};};
 const pointerUp=()=>{drag=null;};
 const wheel=e=>{e.preventDefault();distance=Math.max(3,Math.min(18,distance+e.deltaY*.01));};
 canvas.addEventListener("pointerdown",pointerDown);canvas.addEventListener("pointermove",pointerMove);canvas.addEventListener("pointerup",pointerUp);canvas.addEventListener("pointercancel",pointerUp);canvas.addEventListener("wheel",wheel,{passive:false});
 function addObject(type="cube",name){const id="obj-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,7);scene.objects.push({id,name:name||type,type,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],colour:"#b68ae8",visible:true});return id;}
 function setScene(value){if(!value||value.version!==1||!Array.isArray(value.objects))throw new Error("Unsupported or invalid NYX 3D scene document.");customBuffers.forEach(x=>gl.deleteBuffer(x.buffer));customBuffers.clear();scene=clone({version:1,objects:value.objects,keyframes:Array.isArray(value.keyframes)?value.keyframes:[],skeleton:value.skeleton||{bones:boneDefinitions.map(b=>({...b,rotation:[0,0,0]})),pose:"walk"},boneKeyframes:Array.isArray(value.boneKeyframes)?value.boneKeyframes:[]});scene.objects.forEach(o=>{if(o.type==="obj"){if(!Array.isArray(o.geometry)||o.geometry.length<9)throw new Error("The scene document is missing imported OBJ geometry.");customBuffers.set(o.id,makeBuffer(new Float32Array(o.geometry)));}});}
 function addOBJ(name,source){const data=parseOBJ(source);if(data.length>540000)throw new Error("This OBJ model is too large for the mobile 3D editor.");const id=addObject("obj",name||"Imported OBJ");const item=scene.objects.find(o=>o.id===id);item.geometry=Array.from(data);customBuffers.set(id,makeBuffer(data));return id;}
 function updateObject(id,patch){const item=scene.objects.find(o=>o.id===id);if(!item)throw new Error("3D scene object was not found.");for(const key of ["name","position","rotation","scale","colour","visible"])if(patch[key]!==undefined)item[key]=clone(patch[key]);return clone(item);}
 function removeObject(id){scene.objects=scene.objects.filter(o=>o.id!==id);const buffer=customBuffers.get(id);if(buffer){gl.deleteBuffer(buffer.buffer);customBuffers.delete(id);}scene.keyframes=scene.keyframes.filter(k=>k.objectId!==id);}
 function setKeyframe(objectId,time){const item=scene.objects.find(o=>o.id===objectId);if(!item)throw new Error("Select a scene object before adding a keyframe.");const t=Math.max(0,Number(time)||0);scene.keyframes=scene.keyframes.filter(k=>!(k.objectId===objectId&&k.time===t));scene.keyframes.push({objectId,time:t,position:clone(item.position),rotation:clone(item.rotation),scale:clone(item.scale)});scene.keyframes.sort((a,b)=>a.time-b.time);return clone(scene.keyframes);}
 function setBoneRotation(name,rotation){const bone=scene.skeleton.bones.find(b=>b.name===name);if(!bone)throw new Error("Skeleton bone was not found: "+name);if(!Array.isArray(rotation)||rotation.length!==3||!rotation.every(Number.isFinite))throw new Error("Bone rotation must contain three numeric values.");bone.rotation=clone(rotation);return clone(bone);}
 function setPose(name){if(!posePresets[name])throw new Error("Unknown character pose.");scene.skeleton.pose=name;scene.skeleton.bones.forEach(b=>{b.rotation=clone(posePresets[name][b.name]||[0,0,0]);});return clone(scene.skeleton);}
 function setBoneKeyframe(name,time){const bone=scene.skeleton.bones.find(b=>b.name===name);if(!bone)throw new Error("Select a skeleton bone before adding a keyframe.");const t=Math.max(0,Number(time)||0);scene.boneKeyframes=scene.boneKeyframes.filter(k=>!(k.bone===name&&k.time===t));scene.boneKeyframes.push({bone:name,time:t,rotation:clone(bone.rotation)});scene.boneKeyframes.sort((a,b)=>a.time-b.time);return clone(scene.boneKeyframes);}
 function boneRotationAt(bone,time){
  const frames=scene.boneKeyframes.filter(k=>k.bone===bone.name);
  let rotation=bone.rotation;
  if(frames.length){
   let a=frames[0],b=frames[frames.length-1];
   for(let i=0;i<frames.length-1;i++)if(time>=frames[i].time&&time<=frames[i+1].time){a=frames[i];b=frames[i+1];break;}
   if(time<=a.time)rotation=a.rotation;
   else if(time>=b.time)rotation=b.rotation;
   else{const p=(time-a.time)/Math.max(.001,b.time-a.time);rotation=a.rotation.map((v,i)=>v+(b.rotation[i]-v)*p);}
  }
  const phase=time*3,pose=scene.skeleton.pose;
  if(pose==="walk"){
   if(bone.name==="leftUpperArm"||bone.name==="leftThigh")rotation=[rotation[0]+Math.sin(phase)*.35,...rotation.slice(1)];
   if(bone.name==="rightUpperArm"||bone.name==="rightThigh")rotation=[rotation[0]-Math.sin(phase)*.35,...rotation.slice(1)];
  }else if(pose==="run"){
   if(bone.name==="leftThigh"||bone.name==="leftUpperArm")rotation=[rotation[0]+Math.sin(phase*1.35)*.55,...rotation.slice(1)];
   if(bone.name==="rightThigh"||bone.name==="rightUpperArm")rotation=[rotation[0]-Math.sin(phase*1.35)*.55,...rotation.slice(1)];
  }else if(pose==="idle"&&bone.name==="spine"){
   rotation=[rotation[0]+Math.sin(time*2.1)*.025,...rotation.slice(1)];
  }else if(pose==="wave"&&bone.name==="rightForearm"){
   rotation=[rotation[0],rotation[1],rotation[2]+Math.sin(time*7)*.34];
  }else if(pose==="reach"&&(bone.name==="rightUpperArm"||bone.name==="rightForearm")){
   rotation=[rotation[0]+Math.sin(time*1.8)*.07,...rotation.slice(1)];
  }else if(pose==="crouch"&&bone.name==="spine"){
   rotation=[rotation[0]+Math.sin(time*2.5)*.018,...rotation.slice(1)];
  }else if(pose==="startled"&&(bone.name==="leftUpperArm"||bone.name==="rightUpperArm"||bone.name==="spine")){
   rotation=[rotation[0]+Math.sin(time*11)*.035,...rotation.slice(1)];
  }
  return rotation;
 }
 function transformAt(item,time){const frames=scene.keyframes.filter(k=>k.objectId===item.id);if(!frames.length)return item;let a=frames[0],b=frames[frames.length-1];for(let i=0;i<frames.length-1;i++)if(time>=frames[i].time&&time<=frames[i+1].time){a=frames[i];b=frames[i+1];break;}if(time<=a.time)return a;if(time>=b.time)return b;const p=(time-a.time)/Math.max(.001,b.time-a.time),mix=(x,y)=>x.map((v,i)=>v+(y[i]-v)*p);return {position:mix(a.position,b.position),rotation:mix(a.rotation,b.rotation),scale:mix(a.scale,b.scale)};}
 function draw(time=0){
  if(disposed)return;gl.viewport(0,0,canvas.width,canvas.height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  const camera=matMul(translate(0,0,-distance),matMul(rotateX(pitch),rotateY(yaw))),bodyBob=Math.sin(time*2)*.035;
  const render=(item,model,shade=1)=>{const mesh=item.type==="obj"?customBuffers.get(item.id):buffers[item.mesh||item.type];if(!mesh)return;gl.bindBuffer(gl.ARRAY_BUFFER,mesh.buffer);gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,3,gl.FLOAT,false,0,0);gl.uniformMatrix4fv(mvpLocation,false,matMul(projection,matMul(camera,model)));const c=parse(item.colour||colour);gl.uniform4f(tint,Math.min(1,c[0]*shade),Math.min(1,c[1]*shade),Math.min(1,c[2]*shade),1);gl.drawArrays(gl.TRIANGLES,0,mesh.count);};
  const bones=scene.skeleton.bones,world=new Map(),drawBone=bone=>{if(world.has(bone.name))return world.get(bone.name);const parent=bone.parent?drawBone(bones.find(b=>b.name===bone.parent)):translate(0,bodyBob,0);const rotation=boneRotationAt(bone,time);const pivot=matMul(parent,matMul(translate(...bone.offset),matMul(rotateY(rotation[1]),matMul(rotateX(rotation[0]),rotateZ(rotation[2])))));world.set(bone.name,pivot);const segment=matMul(pivot,matMul(translate(0,-bone.length/2,0),scale(bone.radius,bone.length/2,bone.radius)));render({type:"cube",colour:bone.colour},segment);const joint=matMul(pivot,scale(bone.radius*1.15,bone.radius*1.15,bone.radius*1.15));render({type:"sphere",colour:bone.colour},joint);if(bone.head){const head=matMul(pivot,matMul(translate(0,bone.length*.75,0),scale(.28,.34,.25)));render({type:"sphere",colour:skinColor},head);const hair=matMul(pivot,matMul(translate(0,bone.length*.98,-.025),scale(.3,.19,.28)));render({type:"sphere",colour:hairColor},hair);}return pivot;};bones.forEach(drawBone);
  scene.objects.filter(o=>o.visible!==false).forEach(item=>{const tr=transformAt(item,time),model=matMul(translate(...tr.position),matMul(rotateY(tr.rotation[1]),matMul(rotateX(tr.rotation[0]),matMul(rotateZ(tr.rotation[2]),scale(...tr.scale)))));render(item,model);});
 }
 return {draw,addObject,addOBJ,updateObject,removeObject,setKeyframe,setScene,setBoneRotation,setPose,setBoneKeyframe,getSkeleton:()=>clone(scene.skeleton),getPoseNames:()=>Object.keys(posePresets),exportScene:()=>clone(scene),getScene:()=>clone(scene),dispose(){disposed=true;canvas.removeEventListener("pointerdown",pointerDown);canvas.removeEventListener("pointermove",pointerMove);canvas.removeEventListener("pointerup",pointerUp);canvas.removeEventListener("pointercancel",pointerUp);canvas.removeEventListener("wheel",wheel);Object.values(buffers).forEach(x=>gl.deleteBuffer(x.buffer));customBuffers.forEach(x=>gl.deleteBuffer(x.buffer));gl.deleteProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);}};
}
