import React, { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { saveProjectAsset } from "./ProjectAssets";
import { combineWavFiles, decodeBase64Audio } from "./AudiobookStudioEngine";

function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);}
export default function VoiceProductionWorkspace({projectId,onProjectSaved,onOperationFailed,execution}){
 const handledExecution=useRef("");
 const [text,setText]=useState("Welcome to NYX. Your imagination, with NYX.");const [voice,setVoice]=useState("daniel");const [direction,setDirection]=useState("warm");
 const [audio,setAudio]=useState(null),[url,setUrl]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState("");
 const generate=async()=>{setError("");setStatus("");if(!projectId){setError("Send a message in this studio first so NYX can create your project.");return;}if(!text.trim()){setError("Enter the words you want performed.");return;}if(text.trim().length>3000){setError("This voice endpoint supports up to 3,000 characters per generation.");return;}
 setBusy(true);try{const {data,error:invokeError}=await supabase.functions.invoke("nyx-core",{body:{action:"film_narration",projectId,script:text.trim(),voice,direction}});if(invokeError)throw new Error(invokeError.message||"Voice generation failed.");if(!data?.success)throw new Error(data?.error||"NYX did not confirm voice generation.");const chunks=Array.isArray(data.chunks)?data.chunks:[];if(!chunks.length)throw new Error(data.warning||"No audio was returned.");if(data.partial===true||(Number(data.totalSegments)>0&&chunks.length!==Number(data.totalSegments)))throw new Error(data.warning||"Voice returned an incomplete narration. NYX did not save a partial performance as complete.");const wav=combineWavFiles(chunks.map(item=>decodeBase64Audio(item.audioBase64)));if(url)URL.revokeObjectURL(url);setAudio(wav);setUrl(URL.createObjectURL(wav));setStatus("Voice performance generated. Preview, download or save it.");}catch(err){setError(err.message||"Voice production failed.");}finally{setBusy(false);}};
 useEffect(()=>{
  if(!execution?.id||execution.studioId!=="voice"||handledExecution.current===execution.id)return;
  const op=(execution.plan?.operations||[]).find(item=>item.studioId==="voice"&&["generate_voice","direct_performance"].includes(item.operation));
  if(!op)return;handledExecution.current=execution.id;
  const p=op.parameters||{},script=String(p.script||p.text||p.narrationScript||"").trim(),nextVoice=String(p.voice||"daniel"),nextDirection=String(p.direction||p.delivery||"warm");
  if(!script){const reason="The production plan did not include a narration script.";setError("The chat request reached Voice Studio, but "+reason);onOperationFailed?.({studioId:"voice",operation:op.operation,error:reason,message:"Voice could not start because no narration script was supplied. Independent studios will continue."});return;}
  setText(script);setVoice(nextVoice);setDirection(nextDirection);
  if(!projectId){const reason="No project is available to save the voice performance.";setError("Voice request received, but "+reason);onOperationFailed?.({studioId:"voice",operation:op.operation,error:reason,message:"Voice could not save its output because no project is open."});return;}
  (async()=>{setBusy(true);setError("");setStatus("Generating the voice performance from your chat instruction…");try{
   const {data,error:invokeError}=await supabase.functions.invoke("nyx-core",{body:{action:"film_narration",projectId,script,voice:nextVoice,direction:nextDirection}});
   if(invokeError)throw new Error(invokeError.message||"Voice generation failed.");if(!data?.success)throw new Error(data?.error||"NYX did not confirm voice generation.");
   const chunks=Array.isArray(data.chunks)?data.chunks:[];if(!chunks.length)throw new Error(data.warning||"No audio was returned.");if(data.partial===true||(Number(data.totalSegments)>0&&chunks.length!==Number(data.totalSegments)))throw new Error(data.warning||"Voice returned an incomplete narration. NYX did not save a partial performance as complete.");
   const wav=combineWavFiles(chunks.map(item=>decodeBase64Audio(item.audioBase64)));if(url)URL.revokeObjectURL(url);setAudio(wav);setUrl(URL.createObjectURL(wav));
   const file=new File([wav],"nyx-voice-performance.wav",{type:"audio/wav"});
   const asset=await saveProjectAsset({projectId,studioId:"voice",file,assetType:"audio",metadata:{deliverableType:"voice-performance-wav",voice:nextVoice,direction:nextDirection,script:script.slice(0,3000),provider:"Groq Orpheus",createdFromChat:true,productionRunId:execution.productionRunId||null,studioExecutionId:execution.id,studioOperation:op.operation}});
   onProjectSaved?.(asset,execution.id);setStatus("Voice performance generated from chat and saved to NYX Project Files.");
  }catch(err){const reason=err.message||"Voice production failed.";setError(reason);onOperationFailed?.({studioId:"voice",operation:op.operation,error:reason,message:"Voice production failed. Independent studios will continue."});}finally{setBusy(false);}})();
 },[execution,projectId,onProjectSaved,onOperationFailed]);
 const save=async()=>{setError("");setStatus("");if(!audio||!projectId){setError("Generate a voice performance first.");return;}setBusy(true);try{const file=new File([audio],"nyx-voice-performance.wav",{type:"audio/wav"});const asset=await saveProjectAsset({projectId,studioId:"voice",file,assetType:"audio",metadata:{deliverableType:"voice-performance-wav",voice,direction,script:text.slice(0,3000),provider:"Groq Orpheus"}});onProjectSaved?.(asset);setStatus("Voice performance saved to NYX Project Files.");}catch(err){setError(err.message||"Could not save the voice performance.");}finally{setBusy(false);}};
 return <section className="nyx-voice-workspace" aria-label="Voice production workspace"><style>{`
 .nyx-voice-workspace{margin:10px 12px 12px;padding:13px;border:1px solid #49365f;border-radius:13px;background:#120d1a;color:#eee6f7}
 .nyx-voice-workspace h2{margin:0 0 5px;font-size:15px}.nyx-voice-workspace p{margin:0 0 11px;color:#aa9ab9;font-size:11px;line-height:1.5}
 .nyx-voice-workspace label{display:block;margin:9px 0 5px;color:#cbb9db;font-size:10px}.nyx-voice-workspace textarea,.nyx-voice-workspace select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #49365f;border-radius:8px;background:#0b0712;color:white;font:inherit;font-size:12px}
 .nyx-voice-workspace textarea{min-height:125px;line-height:1.6}.nyx-voice-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}.nyx-voice-workspace button{margin:9px 7px 0 0;border:1px solid #60447a;border-radius:8px;padding:9px 11px;background:#241832;color:#eee1ff;font-size:11px}.nyx-voice-workspace button.primary{background:#7137a5;border-color:#9b63c8}.nyx-voice-workspace button:disabled{opacity:.5}.nyx-voice-workspace audio{width:100%;margin-top:10px}
 .nyx-voice-status{margin-top:9px;color:#b9edc9;font-size:11px}.nyx-voice-error{margin-top:9px;color:#ffb4c5;font-size:11px}@media(max-width:390px){.nyx-voice-grid{grid-template-columns:1fr}}
 `}</style><h2>Voice production</h2><p>Direct a narrator or character performance, generate a real audio sample, then save or download the WAV.</p>
 <label htmlFor="nyx-voice-script">Performance text</label><textarea id="nyx-voice-script" value={text} onChange={e=>setText(e.target.value)}/>
 <div className="nyx-voice-grid"><div><label htmlFor="nyx-voice-name">Voice</label><select id="nyx-voice-name" value={voice} onChange={e=>setVoice(e.target.value)}>{["autumn","diana","hannah","austin","daniel","troy"].map(v=><option key={v}>{v}</option>)}</select></div><div><label htmlFor="nyx-voice-direction">Delivery</label><select id="nyx-voice-direction" value={direction} onChange={e=>setDirection(e.target.value)}>{["warm","serious","calm","dramatic","excited","sad","whispering","authoritative"].map(v=><option key={v}>{v}</option>)}</select></div></div>
 <button type="button" className="primary" disabled={busy} onClick={generate}>{busy?"Generating…":"Generate voice performance"}</button>
 {audio&&<><audio controls src={url}/><button type="button" onClick={()=>download(audio,"nyx-voice-performance.wav")}>Download WAV</button><button type="button" className="primary" disabled={busy} onClick={save}>Save in NYX</button></>}
 {error&&<div className="nyx-voice-error" role="alert">{error}</div>}{status&&<div className="nyx-voice-status" role="status">{status}</div>}
 </section>;
}
