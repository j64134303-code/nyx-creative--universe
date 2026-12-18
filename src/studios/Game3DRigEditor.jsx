import React, { useMemo, useState } from "react";
import { createGame3DSkeleton, validateGame3DSkeleton } from "./Game3DSkeletonSystem.js";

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

export default function Game3DRigEditor({value=[],onChange=()=>{},importedAssets=[]}){
 const rigs=Array.isArray(value)?value:[];
 const [selectedId,setSelectedId]=useState(rigs[0]?.id||"");
 const selected=rigs.find(r=>r.id===selectedId)||rigs[0]||null;
 const validation=useMemo(()=>selected?validateGame3DSkeleton(selected):null,[selected]);
 const updateRig=(next)=>onChange(rigs.map(r=>r.id===selected?.id?createGame3DSkeleton(next):r));
 const createRig=()=>{const id="custom-rig-"+(rigs.length+1);const next=createGame3DSkeleton({id,name:"New Character Rig",bones:[{id:"root",name:"Root"}]});onChange([...rigs,next]);setSelectedId(id);};
 const addBone=()=>{if(!selected)return;const index=selected.bones.length+1,id="bone-"+index;updateRig({...selected,bones:[...selected.bones,{id,name:"New Bone "+index,parentId:selected.bones.at(-1)?.id||null}]});};
 const importRig=(asset,skin)=>{const id=(asset.id||asset.filename)+"-skin-"+skin.skinIndex;const rig=createGame3DSkeleton({id,name:skin.name||asset.filename+" Rig",bones:skin.bones||[]});if(!rig.bones.length)return;onChange([...rigs.filter(r=>r.id!==id),rig]);setSelectedId(id);};
 return <section style={{margin:"12px 0",padding:"12px",border:"1px solid #49365f",borderRadius:12}}>
  <strong>Character skeleton &amp; rig editor</strong>
  <p>Build a bone hierarchy, edit rest translation, quaternion rotation and scale, and import rig structures detected in glTF files. These transforms are saved as rig data; imported mesh deformation and vertex-weight painting still need the renderer binding stage.</p>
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
   {!validation?.valid&&<div className="nyx-game-status">Rig errors: {validation?.errors.map(e=>e.reason).join(", ")}</div>}
  </>}
 </section>;
}
