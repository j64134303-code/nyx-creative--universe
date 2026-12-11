import React,{useMemo,useState}from"react";
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);}
export default function Animation3DSceneControls({rendererRef,duration=5}){
 const [objects,setObjects]=useState([]),[selected,setSelected]=useState(""),[time,setTime]=useState(0),[message,setMessage]=useState("Drag the 3D preview to orbit; use the mouse wheel or touchpad to zoom.");
 const current=useMemo(()=>objects.find(item=>item.id===selected)||null,[objects,selected]);
 const sync=()=>{const scene=rendererRef.current?.getScene?.();setObjects(scene?.objects||[]);};
 const add=type=>{try{const id=rendererRef.current?.addObject(type);if(!id)throw new Error("3D renderer is not ready.");sync();setSelected(id);setMessage(type+" added to the editable scene.");}catch(e){setMessage(e.message);}};
 const change=(key,value)=>{if(!selected)return;try{rendererRef.current?.updateObject(selected,{[key]:value});sync();}catch(e){setMessage(e.message);}};
 const changeVector=(key,index,value)=>{if(!current)return;const next=[...current[key]];next[index]=Number(value);change(key,next);};
 const importOBJ=async file=>{if(!file)return;try{if(!file.name.toLowerCase().endsWith(".obj"))throw new Error("Choose a Wavefront .obj model file.");const source=await file.text(),id=rendererRef.current?.addOBJ(file.name.replace(/\.obj$/i,""),source);if(!id)throw new Error("3D renderer is not ready.");sync();setSelected(id);setMessage("OBJ model imported and added to the editable scene.");}catch(e){setMessage(e.message);}};
 const saveScene=()=>{try{const scene=rendererRef.current?.exportScene();if(!scene)throw new Error("3D renderer is not ready.");download(new Blob([JSON.stringify(scene,null,2)],{type:"application/json"}),"nyx-3d-scene.json");setMessage("Editable scene document exported.");}catch(e){setMessage(e.message);}};
 const loadScene=async file=>{if(!file)return;try{const scene=JSON.parse(await file.text());rendererRef.current?.setScene(scene);sync();setSelected(scene.objects?.[0]?.id||"");setMessage("Scene document loaded. Re-import OBJ source files if the scene references custom geometry.");}catch(e){setMessage(e.message||"Could not load this scene document.");}};
 const addKeyframe=()=>{try{rendererRef.current?.setKeyframe(selected,time);sync();setMessage("Keyframe saved at "+time.toFixed(1)+" seconds.");}catch(e){setMessage(e.message);}};
 return <div className="nyx-3d-controls" style={{marginTop:10,padding:10,border:"1px solid #49365f",borderRadius:9,background:"#0d0914"}}>
  <strong style={{fontSize:12}}>3D scene editor</strong>
  <p style={{margin:"5px 0",fontSize:10,color:"#aa9ab9"}}>Add and transform objects, import OBJ models, set animation keyframes and save an editable scene document.</p>
  <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
   <button type="button" onClick={()=>add("cube")}>Add cube</button><button type="button" onClick={()=>add("sphere")}>Add sphere</button>
   <label style={{display:"inline-flex",alignItems:"center",padding:"8px 10px",border:"1px solid #60447a",borderRadius:8,fontSize:11}}>Import OBJ<input type="file" accept=".obj,text/plain" style={{display:"none"}} onChange={e=>{importOBJ(e.target.files?.[0]);e.target.value="";}}/></label>
   <button type="button" onClick={saveScene}>Export scene JSON</button>
   <label style={{display:"inline-flex",alignItems:"center",padding:"8px 10px",border:"1px solid #60447a",borderRadius:8,fontSize:11}}>Open scene JSON<input type="file" accept=".json,application/json" style={{display:"none"}} onChange={e=>{loadScene(e.target.files?.[0]);e.target.value="";}}/></label>
  </div>
  {objects.length>0&&<><label style={{display:"block",marginTop:9,fontSize:10}}>Scene object</label><select value={selected} onChange={e=>setSelected(e.target.value)} style={{width:"100%",padding:9,background:"#0b0712",color:"white",border:"1px solid #49365f",borderRadius:7}}>{objects.map(item=><option key={item.id} value={item.id}>{item.name} · {item.type}</option>)}</select></>}
  {current&&<><label style={{display:"block",marginTop:9,fontSize:10}}>Object name</label><input value={current.name} onChange={e=>change("name",e.target.value)} style={{width:"100%",padding:8,boxSizing:"border-box",background:"#0b0712",color:"white",border:"1px solid #49365f",borderRadius:7}}/>
   {["position","rotation","scale"].map(key=><div key={key} style={{marginTop:8}}><label style={{display:"block",fontSize:10,textTransform:"capitalize"}}>{key} {key==="rotation"?"(degrees)":""}</label><div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:5}}>{current[key].map((value,index)=><input key={index} aria-label={key+" "+["X","Y","Z"][index]} type="number" step={key==="scale"?.1:.1} value={key==="rotation"?Number((value*180/Math.PI).toFixed(1)):value} onChange={e=>changeVector(key,index,key==="rotation"?Number(e.target.value)*Math.PI/180:e.target.value)} style={{minWidth:0,width:"100%",padding:7,boxSizing:"border-box",background:"#0b0712",color:"white",border:"1px solid #49365f",borderRadius:6}}/>)}</div></div>)}
   <label style={{display:"block",marginTop:8,fontSize:10}}>Object colour</label><input type="color" value={current.colour||"#b68ae8"} onChange={e=>change("colour",e.target.value)}/>
   <button type="button" onClick={()=>{rendererRef.current?.removeObject(selected);setSelected("");sync();setMessage("Object removed.");}}>Remove object</button>
   <label style={{display:"block",marginTop:10,fontSize:10}}>Keyframe time · {time.toFixed(1)}s</label><input type="range" min="0" max={Math.max(1,duration)} step=".1" value={Math.min(time,duration)} onChange={e=>setTime(Number(e.target.value))} style={{width:"100%"}}/><button type="button" className="primary" onClick={addKeyframe}>Set keyframe</button>
  </>}
  <div role="status" style={{marginTop:8,fontSize:10,color:"#c9b5dc"}}>{message}</div>
 </div>;
}
