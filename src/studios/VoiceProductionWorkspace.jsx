import React, { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { saveProjectAsset } from "./ProjectAssets";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";
import { combineWavFiles, decodeBase64Audio, splitNarrationText } from "./AudiobookStudioEngine";

function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);}

const MAX_LONG_FORM_CHARACTERS = 9000;
async function generateVoiceWav({ projectId, script, voice, direction, onProgress }) {
 const batches = splitNarrationText(script, 2800);
 if (!batches.length || script.length > MAX_LONG_FORM_CHARACTERS) throw new Error("Voice Studio supports up to 9,000 characters per performance. Split a longer manuscript into separate parts.");
 const audioParts = [];
 let completedSegments = 0;
 let totalSegments = 0;
 for (let index = 0; index < batches.length; index += 1) {
  onProgress?.("Generating narration part " + (index + 1) + " of " + batches.length + "…");
  const { data, error } = await supabase.functions.invoke("nyx-core", { body: { action: "film_narration", projectId, script: batches[index], voice, direction } });
  if (error) throw new Error("Narration part " + (index + 1) + " failed: " + (error.message || "provider request failed."));
  if (!data?.success) throw new Error(data?.error || data?.warning || "Narration part " + (index + 1) + " returned no audio.");
  const chunks = Array.isArray(data.chunks) ? data.chunks : [];
  if (!chunks.length || data.partial === true || (Number(data.totalSegments) > 0 && chunks.length !== Number(data.totalSegments))) {
   throw new Error(data.warning || "Narration part " + (index + 1) + " was incomplete. NYX did not combine a partial performance.");
  }
  for (const chunk of chunks) {
   if (!chunk?.audioBase64) throw new Error("Narration part " + (index + 1) + " contains an audio segment without data.");
   audioParts.push(decodeBase64Audio(chunk.audioBase64));
  }
  completedSegments += Number(data.completedSegments || chunks.length);
  totalSegments += Number(data.totalSegments || chunks.length);
 }
 if (!audioParts.length || completedSegments !== totalSegments) throw new Error("NYX could not verify every narration segment.");
 return { wav: combineWavFiles(audioParts), segmentCount: completedSegments, batchCount: batches.length };
}
export default function VoiceProductionWorkspace({projectId,onProjectSaved,onOperationCompleted,onOperationFailed,execution}){
 const handledExecution=useRef("");
 const [text,setText]=useState("Welcome to NYX. Your imagination, with NYX.");const [voice,setVoice]=useState("daniel");const [direction,setDirection]=useState("warm");
 const [audio,setAudio]=useState(null),[url,setUrl]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState("");
 const generate=async()=>{setError("");setStatus("");if(!projectId){setError("Send a message in this studio first so NYX can create your project.");return;}if(!text.trim()){setError("Enter the words you want performed.");return;}if(text.trim().length>MAX_LONG_FORM_CHARACTERS){setError("This Voice Studio performance is limited to 9,000 characters. Split a longer manuscript into separate parts.");return;}
 setBusy(true);try{const result=await generateVoiceWav({projectId,script:text.trim(),voice,direction,onProgress:setStatus});if(url)URL.revokeObjectURL(url);setAudio(result.wav);setUrl(URL.createObjectURL(result.wav));setStatus("Complete narration generated from "+result.batchCount+" part(s) and "+result.segmentCount+" verified audio segment(s). Preview, download or save the WAV.");}catch(err){setError(err.message||"Voice production failed.");}finally{setBusy(false);}};
 useEffect(()=>{
  if(!execution?.id||execution.studioId!=="voice"||handledExecution.current===execution.id)return;
  const op=(execution.plan?.operations||[]).find(item=>item.studioId==="voice"&&["generate_voice","direct_performance"].includes(item.operation));
  if(!op)return;handledExecution.current=execution.id;
  const p=op.parameters||{},deliverables=execution.output?.deliverables||[],requireOperationTag=(execution.allOperations||execution.plan?.operations||[]).length>1,voiceScriptDeliverable=deliverables.find(item=>typeof item.content==="string"&&item.content.trim()&&item.studioId==="voice"&&(item.operation===op.operation||item.operation==="create_document"||(!requireOperationTag&&!item.operation))),screenplayFallback=deliverables.find(item=>typeof item.content==="string"&&item.content.trim().length>=80&&/film.?script|screenplay|shooting.?script/i.test(String(item.type||"")+" "+String(item.title||""))),script=String(p.script||p.text||p.narrationScript||voiceScriptDeliverable?.content||screenplayFallback?.content||"").trim(),nextVoice=String(p.voice||"daniel"),nextDirection=String(p.direction||p.delivery||"warm");
  if(!script){const reason="The production plan did not include a narration script.";setError("The chat request reached Voice Studio, but "+reason);onOperationFailed?.({studioId:"voice",operation:op.operation,error:reason,message:"Voice could not start because no narration script was supplied. Independent studios will continue."});return;}
  setText(script);setVoice(nextVoice);setDirection(nextDirection);
  if(!projectId){const reason="No project is available to save the voice performance.";setError("Voice request received, but "+reason);onOperationFailed?.({studioId:"voice",operation:op.operation,error:reason,message:"Voice could not save its output because no project is open."});return;}
  (async()=>{setBusy(true);setError("");setStatus("Generating the voice performance from your chat instruction…");try{
   if(script.length>MAX_LONG_FORM_CHARACTERS)throw new Error("The assigned narration exceeds Voice Studio’s 9,000-character limit. Ask NYX to split it into separate parts.");
   const result=await generateVoiceWav({projectId,script,voice:nextVoice,direction:nextDirection,onProgress:setStatus});
   const wav=result.wav;if(url)URL.revokeObjectURL(url);setAudio(wav);setUrl(URL.createObjectURL(wav));
   const file=new File([wav],"nyx-voice-performance.wav",{type:"audio/wav"});
   const asset=await saveProjectAsset({projectId,studioId:"voice",file,assetType:"audio",metadata:{deliverableType:"voice-performance-wav",voice:nextVoice,direction:nextDirection,script:script.slice(0,MAX_LONG_FORM_CHARACTERS),provider:"Groq Orpheus",segmentCount:result.segmentCount,batchCount:result.batchCount,createdFromChat:true,productionRunId:execution.productionRunId||null,studioExecutionId:execution.id,studioOperation:op.operation}});
   let handoffAccepted=false,handoffError=null;for(let attempt=0;attempt<3&&!handoffAccepted;attempt++){try{handoffAccepted=await onProjectSaved?.(asset,execution.id)===true;if(!handoffAccepted)throw new Error("NYX could not register the saved Voice file for studio handoff.");handoffError=null;}catch(error){handoffError=error;if(attempt<2&&/fetch|network|timeout|connection|load failed/i.test(String(error?.message||error))){await new Promise(resolve=>window.setTimeout(resolve,650*(attempt+1)));continue;}break;}}if(handoffError)throw handoffError;setStatus("Voice performance generated from chat and saved to NYX Project Files.");onOperationCompleted?.({studioId:"voice",operation:op.operation,executionId:execution.id});
  }catch(err){const reason=err.message||"Voice production failed.";setError(reason);onOperationFailed?.({studioId:"voice",operation:op.operation,error:reason,message:"Voice production failed. Independent studios will continue."});}finally{setBusy(false);}})();
 },[execution,projectId,onProjectSaved,onOperationFailed]);
 const save=async()=>{setError("");setStatus("");if(!audio||!projectId){setError("Generate a voice performance first.");return;}setBusy(true);try{const file=new File([audio],"nyx-voice-performance.wav",{type:"audio/wav"});const asset=await saveProjectAsset({projectId,studioId:"voice",file,assetType:"audio",metadata:{deliverableType:"voice-performance-wav",voice,direction,script:text.slice(0,MAX_LONG_FORM_CHARACTERS),provider:"Groq Orpheus"}});await confirmStudioAssetHandoff(onProjectSaved, asset);setStatus("Voice performance saved to NYX Project Files.");}catch(err){setError(err.message||"Could not save the voice performance.");}finally{setBusy(false);}};
 return <section className="nyx-voice-workspace" aria-label="Voice production workspace"><style>{`
 .nyx-voice-workspace{margin:10px 12px 12px;padding:13px;border:1px solid #49365f;border-radius:13px;background:#120d1a;color:#eee6f7}
 .nyx-voice-workspace h2{margin:0 0 5px;font-size:15px}.nyx-voice-workspace p{margin:0 0 11px;color:#aa9ab9;font-size:11px;line-height:1.5}
 .nyx-voice-workspace label{display:block;margin:9px 0 5px;color:#cbb9db;font-size:10px}.nyx-voice-workspace textarea,.nyx-voice-workspace select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #49365f;border-radius:8px;background:#0b0712;color:white;font:inherit;font-size:12px}
 .nyx-voice-workspace textarea{min-height:125px;line-height:1.6}.nyx-voice-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}.nyx-voice-workspace button{margin:9px 7px 0 0;border:1px solid #60447a;border-radius:8px;padding:9px 11px;background:#241832;color:#eee1ff;font-size:11px}.nyx-voice-workspace button.primary{background:#7137a5;border-color:#9b63c8}.nyx-voice-workspace button:disabled{opacity:.5}.nyx-voice-workspace audio{width:100%;margin-top:10px}
 .nyx-voice-status{margin-top:9px;color:#b9edc9;font-size:11px}.nyx-voice-error{margin-top:9px;color:#ffb4c5;font-size:11px}@media(max-width:390px){.nyx-voice-grid{grid-template-columns:1fr}}
 `}</style><h2>Voice production</h2><p>Direct a narrator or character performance, generate up to 9,000 characters across verified narration batches, then preview, download or save the complete WAV. Long jobs may take several minutes and remain subject to provider quotas.</p>
 <label htmlFor="nyx-voice-script">Performance text</label><textarea id="nyx-voice-script" value={text} onChange={e=>setText(e.target.value)}/>
 <div className="nyx-voice-grid"><div><label htmlFor="nyx-voice-name">Voice</label><select id="nyx-voice-name" value={voice} onChange={e=>setVoice(e.target.value)}>{["autumn","diana","hannah","austin","daniel","troy"].map(v=><option key={v}>{v}</option>)}</select></div><div><label htmlFor="nyx-voice-direction">Delivery</label><select id="nyx-voice-direction" value={direction} onChange={e=>setDirection(e.target.value)}>{["warm","conversational","intimate","reflective","suspenseful","serious","calm","dramatic","excited","sad","whispering","authoritative","cheerful"].map(v=><option key={v}>{v}</option>)}</select></div></div>
 <button type="button" className="primary" disabled={busy} onClick={generate}>{busy?"Generating…":"Generate voice performance"}</button>
 {audio&&<><audio controls src={url}/><button type="button" onClick={()=>download(audio,"nyx-voice-performance.wav")}>Download WAV</button><button type="button" className="primary" disabled={busy} onClick={save}>Save in NYX</button></>}
 {error&&<div className="nyx-voice-error" role="alert">{error}</div>}{status&&<div className="nyx-voice-status" role="status">{status}</div>}
 </section>;
}
