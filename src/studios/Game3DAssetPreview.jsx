import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";

function disposeObject(root){
 root?.traverse?.(object=>{
  object.geometry?.dispose?.();
  const materials=Array.isArray(object.material)?object.material:[object.material];
  for(const material of materials.filter(Boolean)){for(const value of Object.values(material))if(value?.isTexture)value.dispose();material.dispose?.();}
 });
}

export default function Game3DAssetPreview({assets=[],onVertexPick=()=>{}}){
 const hostRef=useRef(null),mixersRef=useRef([]);
 const [status,setStatus]=useState("Import a 3D model to preview its geometry, materials and animations.");
 const [playing,setPlaying]=useState(true),[speed,setSpeed]=useState(1);
 useEffect(()=>{for(const mixer of mixersRef.current)mixer.timeScale=playing?speed:0;},[playing,speed]);
 useEffect(()=>{
  const host=hostRef.current;if(!host)return;
  let disposed=false,frame=0;const scene=new THREE.Scene();scene.background=new THREE.Color("#0b0712");
  const camera=new THREE.PerspectiveCamera(48,1,.01,5000);camera.position.set(4,3.2,6);
  let renderer;try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:"high-performance"});}catch(error){setStatus("WebGL is unavailable on this device: "+(error?.message||"Use a browser with WebGL support."));return ()=>{disposed=true;};}
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;host.appendChild(renderer.domElement);
  const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.target.set(0,1,0);
  scene.add(new THREE.HemisphereLight(0xe6dcff,0x292038,2));
  const key=new THREE.DirectionalLight(0xffffff,3);key.position.set(4,8,5);scene.add(key);
  const fill=new THREE.DirectionalLight(0x9c7bff,1.2);fill.position.set(-5,2,-4);scene.add(fill);
  const grid=new THREE.GridHelper(20,40,0x72558c,0x352644);scene.add(grid);
  const loaded=[],mixers=[],urls=new Map(),raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();
  for(const item of assets){if(item?.file instanceof File&&!urls.has(item.file.name))urls.set(item.file.name,URL.createObjectURL(item.file));}
  const manager=new THREE.LoadingManager();
  manager.setURLModifier(url=>{
   if(/^(data:|blob:|https?:)/i.test(url))return url;
   const name=decodeURIComponent(url.split(/[?#]/)[0].split("/").pop()||"");
   return urls.get(name)||url;
  });
  const gltfLoader=new GLTFLoader(manager),objLoader=new OBJLoader(manager),fbxLoader=new FBXLoader(manager);
  const loadOne=async item=>{
   const file=item?.file;if(!(file instanceof File))return;
   const ext=(file.name.split(".").pop()||"").toLowerCase();
   let root=null,animations=[];
   if(ext==="glb"||ext==="gltf"){
    const buffer=await file.arrayBuffer();
    const gltf=await new Promise((resolve,reject)=>gltfLoader.parse(buffer,"",resolve,reject));
    root=gltf.scene;animations=gltf.animations||[];
   }else if(ext==="obj")root=objLoader.parse(await file.text());
   else if(ext==="fbx"){root=fbxLoader.parse(await file.arrayBuffer(),"");animations=root.animations||[];}
   if(!root)return;
   root.name=file.name;let meshIndex=0;root.traverse(object=>{object.userData.nyxAssetId=item.id;if(object.isMesh){object.userData.nyxAssetId=item.id;object.userData.nyxMeshIndex=meshIndex++;object.castShadow=true;object.receiveShadow=true;if(object.material){const materials=Array.isArray(object.material)?object.material:[object.material];for(const material of materials){material.side=THREE.DoubleSide;material.needsUpdate=true;}}}});
   const bounds=new THREE.Box3().setFromObject(root),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
   root.position.x+=loaded.length*(Math.max(size.x,size.z,1)+2)-center.x;root.position.y-=bounds.min.y;root.position.z-=center.z;
   scene.add(root);loaded.push(root);
   if(animations.length){const mixer=new THREE.AnimationMixer(root);for(const clip of animations)mixer.clipAction(clip).play();mixers.push(mixer);}
  };
  const resize=()=>{if(disposed)return;const width=Math.max(1,host.clientWidth),height=Math.max(240,host.clientHeight);camera.aspect=width/height;camera.updateProjectionMatrix();renderer.setSize(width,height,false);};
  const observer=typeof ResizeObserver!=="undefined"?new ResizeObserver(resize):null;
  observer?.observe(host);window.addEventListener("resize",resize);resize();
  setStatus(assets.length?"Loading imported 3D assets…":"3D preview ready · add a GLB, glTF, OBJ or FBX model.");
  Promise.all(assets.map(loadOne)).then(()=>{
   if(disposed)return;
   mixersRef.current=mixers;for(const mixer of mixers)mixer.timeScale=playing?speed:0;
   if(loaded.length){const bounds=new THREE.Box3();for(const root of loaded)bounds.expandByObject(root);const size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3()),radius=Math.max(size.x,size.y,size.z,2);controls.target.copy(center);camera.position.set(center.x+radius*1.3,center.y+radius*.8,center.z+radius*1.7);camera.near=Math.max(.01,radius/1000);camera.far=radius*100;camera.updateProjectionMatrix();controls.update();}
   const boneCount=loaded.reduce((sum,root)=>{let count=0;root.traverse(object=>{if(object.isBone)count++;});return sum+count;},0);
   setStatus(loaded.length+" model(s) rendered · "+boneCount+" skeleton bone(s) detected · "+mixers.length+" animated model(s).");
  }).catch(error=>{if(!disposed)setStatus("3D import error: "+(error?.message||"The selected model could not be rendered."));});
  const pickVertex=event=>{
   if(!event.shiftKey)return;
   const rect=renderer.domElement.getBoundingClientRect();
   pointer.x=((event.clientX-rect.left)/Math.max(1,rect.width))*2-1;
   pointer.y=-((event.clientY-rect.top)/Math.max(1,rect.height))*2+1;
   raycaster.setFromCamera(pointer,camera);
   const hit=raycaster.intersectObjects(loaded,true)[0];
   if(!hit?.object?.geometry?.getAttribute?.("position")||!hit.face)return;
   const mesh=hit.object,position=mesh.geometry.getAttribute("position"),indices=[hit.face.a,hit.face.b,hit.face.c];
   let bestIndex=indices[0],bestDistance=Infinity;
   for(const index of indices){
    const vertex=new THREE.Vector3();
    if(mesh.isSkinnedMesh)mesh.getVertexPosition(index,vertex);else vertex.fromBufferAttribute(position,index);
    vertex.applyMatrix4(mesh.matrixWorld);
    const distance=vertex.distanceToSquared(hit.point);
    if(distance<bestDistance){bestDistance=distance;bestIndex=index;}
   }
   const selected={assetId:mesh.userData.nyxAssetId||mesh.parent?.userData?.nyxAssetId||"",meshName:mesh.name||mesh.parent?.name||"Mesh",meshIndex:mesh.userData.nyxMeshIndex,vertexIndex:bestIndex,position:{x:hit.point.x,y:hit.point.y,z:hit.point.z}};
   setStatus("Selected "+selected.meshName+" vertex #"+selected.vertexIndex+" · use the rig editor to paint its bone influences.");
   onVertexPick(selected);
  };
  renderer.domElement.addEventListener("pointerdown",pickVertex);
  const clock=new THREE.Clock();
  const animate=()=>{if(disposed)return;frame=requestAnimationFrame(animate);const delta=Math.min(clock.getDelta(),.05);for(const mixer of mixers)mixer.update(delta);controls.update();renderer.render(scene,camera);};
  animate();
  return ()=>{disposed=true;cancelAnimationFrame(frame);observer?.disconnect();window.removeEventListener("resize",resize);renderer.domElement.removeEventListener("pointerdown",pickVertex);controls.dispose();for(const root of loaded)disposeObject(root);for(const mixer of mixers)mixer.stopAllAction();mixersRef.current=[];for(const url of urls.values())URL.revokeObjectURL(url);renderer.dispose();renderer.domElement.remove();};
 },[assets,onVertexPick]);
 return <section style={{margin:"12px 0",border:"1px solid #49365f",borderRadius:12,padding:12}}>
  <strong>Imported 3D model preview</strong>
  <p>Real WebGL rendering through Three.js. Shift-click a point on an imported model to select its nearest vertex, then assign bone weights in the rig editor. GLB/glTF skeletal animations play in this preview.</p>
  <div ref={hostRef} style={{width:"100%",height:360,minHeight:240,overflow:"hidden",borderRadius:10,background:"#0b0712"}}/>
  <div className="nyx-game-grid" style={{marginTop:8}}>
   <div><label><input type="checkbox" checked={playing} onChange={e=>setPlaying(e.target.checked)}/> Play model animations</label></div>
   <div><label htmlFor="nyx-model-animation-speed">Animation speed</label><input id="nyx-model-animation-speed" type="range" min="0.1" max="2" step="0.1" value={speed} onChange={e=>setSpeed(Number(e.target.value))}/></div>
  </div>
  <div className="nyx-game-status" role="status">{status}</div>
 </section>;
}
