import React, { useEffect, useMemo, useState } from "react";
import { createGame3DSkeleton, validateGame3DSkeleton, normalizeGame3DSkinWeights, retargetGame3DSkeletonClip } from "./Game3DSkeletonSystem.js";

export const createDefaultGame3DRig=()=>createGame3DSkeleton({id:"humanoid-rig",name:"Humanoid Character",bones:[
 {id:"root",name:"Root"},
 {id:"hips",name:"Hips",parentId:"root",rest:{translation:{x:0,y:1,z:0}}},
 {id:"spine",name:"Spine",parentId:"hips",rest:{translation:{x:0,y:.45,z:0}}},
 {id:"chest",name:"Chest",parentId:"spine",rest:{translation:{x:0,y:.4,z:0}}},
 {id:"neck",name:"Neck",parentId:"chest",rest:{translation:{x:0,y:.35,z:0}}},
 {id:"head",name:"Head",parentId:"neck",rest:{translation:{x:0,y:.2,z:0}}},
 {id:"left-shoulder",name:"Left Shoulder",parentId:"chest",rest:{translation:{x:-.25,y:.25,z:0}}},
 {id:"left-arm",name:"Left Upper Arm",parentId:"left-shoulder",rest:{translation:{x:-.3,y:0,z:0}}},
 {id:"left-forearm",name:"Left Forearm",parentId:"left-arm",rest:{translation:{x:-.35,y:0,z:0}}},
 {id:"right-shoulder",name:"Right Shoulder",parentId:"chest",rest:{translation:{x:.25,y:.25,z:0}}},
 {id:"right-arm",name:"Right Upper Arm",parentId:"right-shoulder",rest:{translation:{x:.3,y:0,z:0}}},
 {id:"right-forearm",name:"Right Forearm",parentId:"right-arm",rest:{translation:{x:.35,y:0,z:0}}},
 {id:"left-thigh",name:"Left Thigh",parentId:"hips",rest:{translation:{x:-.18,y:-.2,z:0}}},
 {id:"left-shin",name:"Left Shin",parentId:"left-thigh",rest:{translation:{x:0,y:-.45,z:0}}},
 {id:"right-thigh",name:"Right Thigh",parentId:"hips",rest:{translation:{x:.18,y:-.2,z:0}}},
 {id:"right-shin",name:"Right Shin",parentId:"right-thigh",rest:{translation:{x:0,y:-.45,z:0}}}
]});

export default function Game3DRigEditor({value=[],onChange=()=>{},importedAssets=[],selectedMeshVertex=null}){
 const rigs=Array.isArray(value)?value:[];
 const [selectedId,setSelectedId]=useState(rigs[0]?.id||"");
 const [weightVertex,setWeightVertex]=useState("0"),[weightBone,setWeightBone]=useState(""),[weightValue,setWeightValue]=useState("1"),[meshBinding,setMeshBinding]=useState(null);
 const [constraintBone,setConstraintBone]=useState(""),[retargetSourceId,setRetargetSourceId]=useState(""),[retargetClipData,setRetargetClipData]=useState(null),[retargetStatus,setRetargetStatus]=useState("");
 const selected=rigs.find(r=>r.id===selectedId)||rigs[0]||null;
 const validation=useMemo(()=>selected?validateGame3DSkeleton(selected):null,[selected]);
 const updateRig=(next)=>onChange(rigs.map(r=>r.id===selected?.id?createGame3DSkeleton(next):r));
 useEffect(()=>{setMeshBinding(selected?.meshBinding||null);},[selected?.id]);
 useEffect(()=>{if(selectedMeshVertex&&Number.isInteger(selectedMeshVertex.vertexIndex)){setWeightVertex(String(selectedMeshVertex.vertexIndex));setMeshBinding({assetId:String(selectedMeshVertex.assetId||""),meshName:String(selectedMeshVertex.meshName||""),meshIndex:Number.isInteger(selectedMeshVertex.meshIndex)?selectedMeshVertex.meshIndex:null,vertexIndex:selectedMeshVertex.vertexIndex});}},[selectedMeshVertex]);
 const vertexIndex=Math.max(0,Math.min(99999,Math.floor(Number(weightVertex)||0)));
 const vertexWeights=selected?.skinWeights?.[vertexIndex]||[];
 const selectedWeightBone=selected?.bones.some(b=>b.id===weightBone)?weightBone:selected?.bones[0]?.id||"";
 const setVertexWeights=(next)=>{if(!selected)return;const all=Array.from({length:Math.max(selected.skinWeights?.length||0,vertexIndex+1)},(_,i)=>selected.skinWeights?.[i]||[]);all[vertexIndex]=next;const normalized=normalizeGame3DSkinWeights(all,selected,4);updateRig({...selected,meshBinding:meshBinding||selected.meshBinding||null,skinWeights:normalized.vertices.map(weights=>weights.map(item=>({boneId:selected.bones[item.boneIndex]?.id,weight:item.weight})).filter(item=>item.boneId))});};
 const paintInfluence=()=>{if(!selected||!selected.bones.some(b=>b.id===selectedWeightBone))return;const weight=Math.max(0,Math.min(1,Number(weightValue)||0));setVertexWeights([...vertexWeights.filter(item=>item.boneId!==selectedWeightBone),{boneId:selectedWeightBone,weight}]);};
 const addRotationLimit=()=>{if(!selected)return;const boneId=selected.bones.some(b=>b.id===constraintBone)?constraintBone:selected.bones[0]?.id;if(!boneId)return;updateRig({...selected,constraints:[...(selected.constraints||[]),{id:"rotation-limit-"+((selected.constraints||[]).length+1),boneId,type:"rotation-limit",min:{x:-90,y:-90,z:-90},max:{x:90,y:90,z:90}}]});};
 const addTranslationLimit=()=>{if(!selected)return;const boneId=selected.bones.some(b=>b.id===constraintBone)?constraintBone:selected.bones[0]?.id;if(!boneId)return;updateRig({...selected,constraints:[...(selected.constraints||[]),{id:"translation-limit-"+((selected.constraints||[]).length+1),boneId,type:"translation-limit",min:{x:-.5,y:-.5,z:-.5},max:{x:.5,y:.5,z:.5}}]});};
 const runRetargetClip=()=>{const source=rigs.find(r=>r.id===retargetSourceId);if(!source||!selected||!retargetClipData)return;const result=retargetGame3DSkeletonClip(source,selected,retargetClipData);if(!result.ok){setRetargetStatus("No animation tracks matched the target rig bone names.");return;}updateRig({...selected,retargetedClips:[...(selected.retargetedClips||[]),result.clip]});setRetargetStatus(result.matchedBoneCount+" bone(s) mapped · "+result.unmappedSourceBones.length+" source bone(s) and "+result.unmappedTargetBones.length+" target bone(s) remain unmapped.");};
 const createRig=()=>{const id="custom-rig-"+(rigs.length+1);const next=createGame3DSkeleton({id,name:"New Character Rig",bones:[{id:"root",name:"Root"}]});onChange([...rigs,next]);setSelectedId(id);};
 const addBone=()=>{if(!selected)return;const index=selected.bones.length+1,id="bone-"+index;updateRig({...selected,bones:[...selected.bones,{id,name:"New Bone "+index,parentId:selected.bones.at(-1)?.id||null}]});};
 const importRig=(asset,skin)=>{const id=(asset.id||asset.filename)+"-skin-"+skin.skinIndex;const rig=createGame3DSkeleton({id,name:skin.name||asset.filename+" Rig",bones:skin.bones||[],meshBinding:{assetId:asset.id,skinIndex:skin.skinIndex,meshName:asset.filename}});if(!rig.bones.length)return;onChange([...rigs.filter(r=>r.id!==id),rig]);setSelectedId(id);};
 return <section style={{margin:"12px 0",padding:"12px",border:"1px solid #49365f",borderRadius:12}}>
  <strong>Character skeleton &amp; rig editor</strong>
  <p>Build a bone hierarchy, edit rest translation, quaternion rotation and scale, and import rig structures detected in glTF files. Imported GLB/glTF animations are baked into standalone playable meshes. Shift-click a model vertex in the preview to select it and save up to four normalized bone influences. Bound custom weights are applied to the matching imported skinned mesh when the offline game bundle is compiled.</p>
  <div className="nyx-game-grid">
   <div><label htmlFor="nyx-rig-select">Character rig</label><select id="nyx-rig-select" value={selected?.id||""} onChange={e=>setSelectedId(e.target.value)}><option value="">Choose a rig</option>{rigs.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
   <div><label>&nbsp;</label><button type="button" onClick={createRig}>Create rig</button></div>
   <div><label>&nbsp;</label><button type="button" disabled={!selected} onClick={addBone}>Add child bone</button></div>
  </div>
  {importedAssets.flatMap(asset=>(asset.inspection?.skeletons||[]).map(skin=>({asset,skin}))).map(({asset,skin})=><button key={asset.id+"-"+skin.skinIndex} type="button" onClick={()=>importRig(asset,skin)} style={{margin:"4px"}}>Import {skin.name||"Rig"} from {asset.filename} ({skin.boneCount} bones)</button>)}
  {selected&&<>
   <div className="nyx-game-status">{selected.bones.length} bones · {validation?.valid?"Hierarchy valid":"Hierarchy needs correction"}</div>
   {selected.bones.map(bone=><div key={bone.id} style={{borderTop:"1px solid #49365f",padding:"8px 0"}}>
    <div className="nyx-game-grid">
     <div><label htmlFor={"rig-name-"+bone.id}>Bone name</label><input id={"rig-name-"+bone.id} value={bone.name} onChange={e=>updateRig({...selected,bones:selected.bones.map(b=>b.id===bone.id?{...b,name:e.target.value}:b)})}/></div>
     <div><label htmlFor={"rig-parent-"+bone.id}>Parent joint</label><select id={"rig-parent-"+bone.id} value={bone.parentId||""} onChange={e=>updateRig({...selected,bones:selected.bones.map(b=>b.id===bone.id?{...b,parentId:e.target.value||null}:b)})}><option value="">Root</option>{selected.bones.filter(b=>b.id!==bone.id).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
     {["x","y","z"].map(axis=><div key={axis}><label htmlFor={"rig-"+bone.id+"-"+axis}>Rest {axis.toUpperCase()}</label><input id={"rig-"+bone.id+"-"+axis} type="number" step=".05" value={bone.rest?.translation?.[axis]??0} onChange={e=>updateRig({...selected,bones:selected.bones.map(b=>b.id===bone.id?{...b,rest:{...b.rest,translation:{...(b.rest?.translation||{}),[axis]:Number(e.target.value)}}}:b)})}/></div>)}
     {["x","y","z","w"].map(axis=><div key={"rotation-"+axis}><label htmlFor={"rig-"+bone.id+"-rotation-"+axis}>Quaternion {axis.toUpperCase()}</label><input id={"rig-"+bone.id+"-rotation-"+axis} type="number" min="-1" max="1" step=".01" value={bone.rest?.rotation?.[axis]??(axis==="w"?1:0)} onChange={e=>updateRig({...selected,bones:selected.bones.map(b=>b.id===bone.id?{...b,rest:{...b.rest,rotation:{...(b.rest?.rotation||{x:0,y:0,z:0,w:1}),[axis]:Number(e.target.value)}}}:b)})}/></div>)}
     {["x","y","z"].map(axis=><div key={"scale-"+axis}><label htmlFor={"rig-"+bone.id+"-scale-"+axis}>Rest scale {axis.toUpperCase()}</label><input id={"rig-"+bone.id+"-scale-"+axis} type="number" min=".001" max="100" step=".05" value={bone.rest?.scale?.[axis]??1} onChange={e=>updateRig({...selected,bones:selected.bones.map(b=>b.id===bone.id?{...b,rest:{...b.rest,scale:{...(b.rest?.scale||{x:1,y:1,z:1}),[axis]:Math.max(.001,Number(e.target.value)||.001)}}}:b)})}/></div>)}
     <div><label>&nbsp;</label><button type="button" disabled={selected.bones.length<=1} onClick={()=>updateRig({...selected,bones:selected.bones.filter(b=>b.id!==bone.id).map(b=>b.parentId===bone.id?{...b,parentId:bone.parentId}:b)})}>Remove bone</button></div>
    </div>
   </div>)}
   <div style={{borderTop:"1px solid #49365f",paddingTop:10,marginTop:8}}>
    <strong>Joint constraints</strong>
    <p>Rotation and translation limits are applied by the skeleton pose solver before skin matrices are calculated.</p>
    <div className="nyx-game-grid">
     <div><label htmlFor="nyx-rig-constraint-bone">Constrained bone</label><select id="nyx-rig-constraint-bone" value={constraintBone||selected.bones[0]?.id||""} onChange={e=>setConstraintBone(e.target.value)}>{selected.bones.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
     <div><label>&nbsp;</label><button type="button" onClick={addRotationLimit}>Add ±90° rotation limit</button><button type="button" onClick={addTranslationLimit}>Add ±0.5 translation limit</button></div>
    </div>
    {(selected.constraints||[]).map((constraint,index)=><div key={constraint.id} className="nyx-game-grid" style={{borderTop:"1px solid #49365f",padding:"8px 0"}}>
     <strong>{constraint.type} · {selected.bones.find(b=>b.id===constraint.boneId)?.name||constraint.boneId}</strong>
     {["x","y","z"].map(axis=><div key={axis}><label htmlFor={"constraint-"+constraint.id+"-min-"+axis}>Min {axis.toUpperCase()}</label><input id={"constraint-"+constraint.id+"-min-"+axis} type="number" value={constraint.min?.[axis]??-90} onChange={e=>updateRig({...selected,constraints:selected.constraints.map(item=>item.id===constraint.id?{...item,min:{...item.min,[axis]:Number(e.target.value)}}:item)})}/></div>)}
     {["x","y","z"].map(axis=><div key={"max-"+axis}><label htmlFor={"constraint-"+constraint.id+"-max-"+axis}>Max {axis.toUpperCase()}</label><input id={"constraint-"+constraint.id+"-max-"+axis} type="number" value={constraint.max?.[axis]??90} onChange={e=>updateRig({...selected,constraints:selected.constraints.map(item=>item.id===constraint.id?{...item,max:{...item.max,[axis]:Number(e.target.value)}}:item)})}/></div>)}
     <button type="button" onClick={()=>updateRig({...selected,constraints:selected.constraints.filter(item=>item.id!==constraint.id)})}>Remove constraint</button>
    </div>)}
   </div>
   <div style={{borderTop:"1px solid #49365f",paddingTop:10,marginTop:8}}>
    <strong>Animation retargeting</strong>
    <p>Load a skeletal animation clip JSON, choose its source rig and retarget tracks to the selected target rig by bone names. Retargeted clips are saved with this rig.</p>
    <div className="nyx-game-grid">
     <div><label htmlFor="nyx-rig-retarget-source">Source rig</label><select id="nyx-rig-retarget-source" value={retargetSourceId} onChange={e=>setRetargetSourceId(e.target.value)}><option value="">Choose source rig</option>{rigs.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
     <div><label htmlFor="nyx-rig-retarget-file">Animation clip JSON</label><input id="nyx-rig-retarget-file" type="file" accept=".json,application/json" onChange={async e=>{const file=e.target.files?.[0];if(!file)return;try{const parsed=JSON.parse(await file.text());if(!Array.isArray(parsed.tracks)||!Number.isFinite(Number(parsed.duration)))throw new Error("Clip JSON must include duration and tracks.");setRetargetClipData(parsed);setRetargetStatus("Loaded "+parsed.tracks.length+" animation track(s).");}catch(error){setRetargetClipData(null);setRetargetStatus(error.message||"Animation clip could not be read.");}e.target.value="";}}/></div>
     <div><label>&nbsp;</label><button type="button" disabled={!retargetClipData||!retargetSourceId} onClick={runRetargetClip}>Retarget to selected rig</button></div>
    </div>
    <div className="nyx-game-status">{retargetStatus||((selected.retargetedClips||[]).length+" retargeted clip(s) saved.")}</div>
   </div>
   <div style={{borderTop:"1px solid #49365f",paddingTop:10,marginTop:8}}>
    <strong>Vertex skin-weight authoring</strong>
    <p>Assign up to four normalized bone influences to the vertex selected in the 3D preview, or enter an index manually. The selected mesh binding and weight data are saved with the rig and applied to the matching imported skinned mesh during standalone compilation.</p>
    <div className="nyx-game-status">{meshBinding?.assetId?"Bound selection: "+meshBinding.assetId+" · "+(meshBinding.meshName||"mesh"):"Shift-click a model vertex in the preview to select it."}</div>
    <div className="nyx-game-grid">
     <div><label htmlFor="nyx-rig-weight-vertex">Vertex index</label><input id="nyx-rig-weight-vertex" type="number" min="0" max="99999" step="1" value={weightVertex} onChange={e=>setWeightVertex(e.target.value)}/></div>
     <div><label htmlFor="nyx-rig-weight-bone">Influence bone</label><select id="nyx-rig-weight-bone" value={selectedWeightBone} onChange={e=>setWeightBone(e.target.value)}>{selected.bones.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
     <div><label htmlFor="nyx-rig-weight-value">Weight (0–1)</label><input id="nyx-rig-weight-value" type="number" min="0" max="1" step=".05" value={weightValue} onChange={e=>setWeightValue(e.target.value)}/></div>
     <div><label>&nbsp;</label><button type="button" onClick={paintInfluence}>Assign influence</button></div>
    </div>
    {vertexWeights.map((influence,index)=><div key={influence.boneId} className="nyx-game-grid"><span>{selected.bones.find(b=>b.id===influence.boneId)?.name||influence.boneId} · {influence.weight.toFixed(3)}</span><button type="button" onClick={()=>setVertexWeights(vertexWeights.filter((_,i)=>i!==index))}>Remove influence</button></div>)}
    <div className="nyx-game-status">{selected.skinWeights?.length||0} vertex entries saved · up to 4 normalized influences per vertex.</div>
   </div>
   {!validation?.valid&&<div className="nyx-game-status">Rig errors: {validation?.errors.map(e=>e.reason).join(", ")}</div>}
  </>}
 </section>;
}
