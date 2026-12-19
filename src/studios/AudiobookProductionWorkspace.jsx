import React, { useEffect, useMemo, useRef, useState } from "react";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";
import { supabase } from "../lib/supabase";
import { listProjectAssets, saveProjectAsset } from "./ProjectAssets";
import { combineWavFiles, decodeBase64Audio, splitNarrationText } from "./AudiobookStudioEngine";

function downloadAudio(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function requestNarrationPart({projectId,script,voice,direction}) {
  let lastError=null;
  for(let attempt=0;attempt<3;attempt++){
    const result=await supabase.functions.invoke("nyx-core",{body:{action:"film_narration",projectId,script,voice,direction}});
    const status=Number(result.error?.context?.status||result.data?.status||0);
    if(!result.error&&result.data?.success&&Array.isArray(result.data.chunks)&&result.data.chunks.length)return result.data;
    const message=result.error?.message||result.data?.error||result.data?.warning||"NYX did not return usable narration audio.";
    lastError=new Error(message);
    const retryable=[429,500,502,503,504].includes(status)||/rate.?limit|too many requests|temporarily unavailable|timeout/i.test(message);
    if(!retryable||attempt===2)break;
    await new Promise(resolve=>window.setTimeout(resolve,900*Math.pow(2,attempt)));
  }
  throw lastError||new Error("Audiobook narration failed.");
}

function fileBase(value) {
  return String(value || "nyx-audiobook").normalize("NFKD").replace(/[^a-z0-9_-]+/gi,"-").replace(/^-+|-+$/g,"").slice(0,70) || "nyx-audiobook";
}

export default function AudiobookProductionWorkspace({ projectId, onProjectSaved, onOperationCompleted, onOperationFailed, execution }) {
  const handledExecution = useRef("");
  const [title,setTitle] = useState("Untitled Audiobook");
  const [chapters,setChapters] = useState([{title:"Chapter 1",text:""}]);
  const [active,setActive] = useState(0);
  const [voice,setVoice] = useState("daniel");
  const [direction,setDirection] = useState("warm");
  const [audioByChapter,setAudioByChapter] = useState({});
  const [busy,setBusy] = useState("");
  const [status,setStatus] = useState("");
  const [error,setError] = useState("");
  const wordCount = useMemo(()=>chapters.reduce((sum,item)=>sum+item.text.trim().split(/\s+/).filter(Boolean).length,0),[chapters]);
  const update = patch => setChapters(items=>items.map((item,index)=>index===active?{...item,...patch}:item));
  const addChapter = () => {setChapters(items=>[...items,{title:"Chapter "+(items.length+1),text:""}]);setActive(chapters.length);};
  const base = fileBase(title);
  useEffect(() => {
    if (!execution?.id || execution.studioId !== "audiobooks" || handledExecution.current === execution.id) return;
    const operation = (execution.plan?.operations || []).find(item =>
      item.studioId === "audiobooks" && ["create_document", "narrate_chapter", "assemble_audiobook"].includes(item.operation)
    );
    if (!operation) return;
    const params = operation.parameters || {};
    const requireOperationTag = (execution.allOperations || execution.plan?.operations || []).length > 1;

    if (operation.operation === "create_document") {
      handledExecution.current = execution.id;
      const deliverable = (execution.output?.deliverables || []).find(item =>
        typeof item.content === "string" && item.content.trim() &&
        (item.studioId === "audiobooks" || /audiobook|narration/i.test(String(item.type || "") + " " + String(item.title || ""))) && (!requireOperationTag || (item.studioId === "audiobooks" && item.operation === operation.operation))
        && (!item.operation || item.operation === operation.operation || (operation.operation === "narrate_chapter" && item.operation === "create_document"))
      );
      const parameterText = [params.narrationScript, params.script, params.chapterText, params.manuscriptText, params.content, params.text]
        .find(value => typeof value === "string" && value.trim().length >= 240);
      const responseText = String(execution.output?.response || "").trim();
      const usableResponse = responseText.length >= 400 &&
        !/prepared the production work order|deliverable.*pending|studios? (?:are|is) preparing|recovered the production/i.test(responseText);
      const narrationText = String(deliverable?.content || parameterText || (usableResponse ? responseText : "")).trim();
      if (!narrationText) { const reason="No audiobook-ready narration text was returned in the assigned deliverable, parameters or complete response."; setError("Audiobook Studio received the task, but "+reason); onOperationFailed?.({studioId:"audiobooks",operation:operation.operation,error:reason}); return; }
      const nextTitle = String(deliverable?.title || params.title || title).trim();
      const text = narrationText;
      setTitle(nextTitle);
      setChapters([{ title: nextTitle, text }]);
      if (!projectId) { const reason="No project is available to save the audiobook narration."; setError("The narration text is ready, but "+reason); onOperationFailed?.({studioId:"audiobooks",operation:operation.operation,error:reason}); return; }
      (async () => {
        setBusy("save"); setError(""); setStatus("Saving audiobook-ready narration to NYX Project Files…");
        try {
          const file = new File([text], fileBase(nextTitle) + "-narration.md", { type: "text/markdown;charset=utf-8" });
          const asset = await saveProjectAsset({ projectId, studioId: "audiobooks", file, assetType: "document", metadata: { deliverableType: "audiobook-ready-script", title: nextTitle, createdFromChat: true, productionRunId: execution.productionRunId || null, studioExecutionId: execution.id, studioOperation: operation.operation } });
          await confirmStudioAssetHandoff(onProjectSaved, asset, execution.id);
          setStatus("Audiobook-ready narration saved to NYX Project Files.");
          onOperationCompleted?.({studioId:"audiobooks",operation:operation.operation,executionId:execution.id});
        } catch (err) { setError(err.message || "Audiobook narration text could not be saved."); setStatus(""); onOperationFailed?.({studioId:"audiobooks",operation:operation.operation,error:err.message||"Audiobook narration save failed."}); }
        finally { setBusy(""); }
      })();
      return;
    }

    // Assembly is a file operation, not another narration request. Reopen the
    // chapter WAVs already saved in this project and combine them in chapter
    // order without calling the speech provider or duplicating narration cost.
    if (operation.operation === "assemble_audiobook") {
      handledExecution.current = execution.id;
      if (!projectId) { const reason="Audiobook assembly needs a saved NYX project."; setError(reason); onOperationFailed?.({studioId:"audiobooks",operation:operation.operation,error:reason}); return; }
      (async () => {
        setBusy("assemble"); setError(""); setStatus("Loading saved audiobook chapters…");
        try {
          const assets = await listProjectAssets({ projectId });
          const requestedChapterIds = Array.isArray(params.chapterAudioAssetIds)
            ? new Set(params.chapterAudioAssetIds.filter(id => typeof id === "string" && id))
            : null;
          const candidates = requestedChapterIds?.size
            ? assets.filter(asset => requestedChapterIds.has(asset.id) && asset.asset_type === "audio" && asset.signedUrl)
            : assets.filter(asset => asset.studio_id === "audiobooks" && asset.asset_type === "audio" &&
                asset.metadata?.deliverableType === "audiobook-chapter-wav" && asset.signedUrl);
          const nextTitle = String(params.title || candidates[0]?.metadata?.bookTitle || title || "NYX Audiobook").trim();
          const chapterAssets = requestedChapterIds?.size
            ? candidates.sort((a, b) => Number(a.metadata?.chapterIndex ?? 0) - Number(b.metadata?.chapterIndex ?? 0))
            : candidates
                .filter(asset => String(asset.metadata?.bookTitle || "").trim().toLowerCase() === nextTitle.toLowerCase())
                .sort((a, b) => Number(a.metadata?.chapterIndex ?? 0) - Number(b.metadata?.chapterIndex ?? 0));
          if (!chapterAssets.length) {
            throw new Error("No saved chapter WAVs for “" + nextTitle + "” were found in this project. Narrate its chapters first.");
          }
          setTitle(nextTitle);
          const chapterBlobs = [];
          for (const asset of chapterAssets) {
            const response = await fetch(asset.signedUrl);
            if (!response.ok) throw new Error("NYX could not reopen the saved chapter “" + (asset.file_name || "audio") + "”.");
            chapterBlobs.push(new Uint8Array(await response.arrayBuffer()));
          }
          const full = combineWavFiles(chapterBlobs);
          const fullFile = new File([full], safeName(nextTitle) + ".wav", { type: "audio/wav" });
          const fullAsset = await saveProjectAsset({
            projectId, studioId: "audiobooks", file: fullFile, assetType: "audio",
            metadata: {
              deliverableType: "complete-audiobook-wav", bookTitle: nextTitle,
              chapterCount: chapterAssets.length, chapterAssets: chapterAssets.map(asset => asset.id),
              assembledFromSavedChapters: true, createdFromChat: true, productionRunId: execution.productionRunId || null, studioExecutionId: execution.id, studioOperation: operation.operation
            }
          });
          await confirmStudioAssetHandoff(onProjectSaved, fullAsset, execution.id);
          setStatus("Assembled " + chapterAssets.length + " saved chapters into a complete audiobook and saved it to NYX Project Files.");
          onOperationCompleted?.({studioId:"audiobooks",operation:operation.operation,executionId:execution.id});
        } catch (err) {
          setError(err.message || "Audiobook assembly failed."); onOperationFailed?.({studioId:"audiobooks",operation:operation.operation,error:err.message||"Audiobook assembly failed."});
        } finally {
          setBusy("");
        }
      })();
      return;
    }

    const allTextDeliverables = (execution.output?.deliverables || []).filter(item =>
      typeof item.content === "string" && item.content.trim() &&
      (item.studioId === "audiobooks" || /audiobook|narration|script|chapter|voice.?over/i.test(String(item.type || "") + " " + String(item.title || ""))) &&
      (!requireOperationTag || (item.studioId === "audiobooks" && (item.operation === operation.operation || (operation.operation === "narrate_chapter" && item.operation === "create_document")))) &&
      (!item.operation || item.operation === operation.operation || (operation.operation === "narrate_chapter" && item.operation === "create_document"))
    );
    const audiobookTextDeliverables = allTextDeliverables.filter(item =>
      (item.studioId === "audiobooks" || /audiobook|narration/i.test(String(item.type || "") + " " + String(item.title || ""))) &&
      (!requireOperationTag || (item.studioId === "audiobooks" && (item.operation === operation.operation || (operation.operation === "narrate_chapter" && item.operation === "create_document")))) &&
      (!item.operation || item.operation === operation.operation || (operation.operation === "narrate_chapter" && item.operation === "create_document"))
    );
    const deliverables = audiobookTextDeliverables.length
      ? audiobookTextDeliverables
      : allTextDeliverables.filter(item =>
          /script|chapter|voice.?over/i.test(String(item.type || "") + " " + String(item.title || ""))
        );
    const sourceChapters = deliverables.length
      ? deliverables.map((item, index) => ({ title: item.title || "Chapter " + (index + 1), text: item.content }))
      : [params.narrationScript, params.script, params.chapterText, params.manuscriptText, params.content, params.text].find(value => typeof value === "string" && value.trim()) ? [{ title: params.chapterTitle || params.title || "Chapter 1", text: String([params.narrationScript, params.script, params.chapterText, params.manuscriptText, params.content, params.text].find(value => typeof value === "string" && value.trim())) }] : [];
    handledExecution.current = execution.id;
    if (!sourceChapters.length) { const reason="No audiobook chapter text was returned."; setError("The chat request reached Audiobook Production, but "+reason); onOperationFailed?.({studioId:"audiobooks",operation:operation.operation,error:reason}); return; }
    if (!projectId) { const reason="No project is available to save audiobook content."; setError("Audiobook content was prepared, but "+reason); onOperationFailed?.({studioId:"audiobooks",operation:operation.operation,error:reason}); return; }
    const nextTitle = String(params.title || "NYX Audiobook"), nextVoice = String(params.voice || "daniel"), nextDirection = String(params.direction || params.delivery || "warm");
    setTitle(nextTitle); setVoice(nextVoice); setDirection(nextDirection); setChapters(sourceChapters); setActive(0);
    (async () => {
      setBusy("generate"); setError(""); setStatus("Generating audiobook chapters from your chat instruction…");
      try {
        const chapterBlobs = [];
        const chapterAssets = [];
        for (let index = 0; index < sourceChapters.length; index++) {
          const chapter = sourceChapters[index];
          const text = String(chapter.text || "").trim();
          if (!text) continue;
          const parts = splitNarrationText(text,2800);
          const renderedParts = [];
          for (const part of parts) {
            const data = await requestNarrationPart({projectId,script:part,voice:nextVoice,direction:nextDirection});
            const chunks = Array.isArray(data.chunks) ? data.chunks : [];
            renderedParts.push(...chunks.map(item => decodeBase64Audio(item.audioBase64)));
          }
          const wav = combineWavFiles(renderedParts);
          const chapterFile = new File([wav], safeName(chapter.title) + ".wav", { type: "audio/wav" });
          const asset = await saveProjectAsset({ projectId, studioId: "audiobooks", file: chapterFile, assetType: "audio", metadata: { deliverableType: "audiobook-chapter-wav", bookTitle: nextTitle, chapterTitle: chapter.title, chapterIndex: index, voice: nextVoice, direction: nextDirection, createdFromChat: true, productionRunId: execution.productionRunId || null, studioExecutionId: execution.id, studioOperation: operation.operation } });
          chapterBlobs.push(wav); chapterAssets.push(asset);
          setAudioByChapter(items => ({ ...items, [index]: { blob: wav, fileName: chapterFile.name, asset, partial: false, warning: "" } }));
        }
        if (!chapterBlobs.length) throw new Error("No audiobook chapters were rendered.");
        const full = combineWavFiles(chapterBlobs);
        const fullFile = new File([full], safeName(nextTitle) + ".wav", { type: "audio/wav" });
        const fullAsset = await saveProjectAsset({ projectId, studioId: "audiobooks", file: fullFile, assetType: "audio", metadata: { deliverableType: "complete-audiobook-wav", bookTitle: nextTitle, chapterCount: chapterBlobs.length, voice: nextVoice, direction: nextDirection, chapterAssets: chapterAssets.map(asset => asset.id), createdFromChat: true, productionRunId: execution.productionRunId || null, studioExecutionId: execution.id, studioOperation: operation.operation } });
        await confirmStudioAssetHandoff(onProjectSaved, fullAsset, execution.id);
        setStatus("Audiobook chapters narrated, assembled and saved to NYX Project Files.");
        onOperationCompleted?.({studioId:"audiobooks",operation:operation.operation,executionId:execution.id});
      } catch (err) { setError(err.message || "Audiobook production failed."); onOperationFailed?.({studioId:"audiobooks",operation:operation.operation,error:err.message||"Audiobook production failed."}); }
      finally { setBusy(""); }
    })();
  }, [execution, projectId, onProjectSaved, onOperationCompleted, onOperationFailed]);

  const generateChapter = async () => {
    setError("");setStatus("");
    const chapter=chapters[active];
    if(!projectId){setError("Send a message in this studio first so NYX can create your project.");return;}
    if(!chapter?.text.trim()){setError("Add the chapter text before generating narration.");return;}
    setBusy("generate");
    try{
      const narrationParts=splitNarrationText(chapter.text,2800),responses=[];
      for(const part of narrationParts)responses.push(await requestNarrationPart({projectId,script:part,voice,direction}));
      const chunks=responses.flatMap(data=>Array.isArray(data.chunks)?data.chunks:[]);
      if(!chunks.length)throw new Error("The voice provider returned no audio. No empty audiobook file was saved.");
      const wavParts=chunks.map(item=>decodeBase64Audio(item.audioBase64));
      const wav=combineWavFiles(wavParts);
      const partial=responses.some(data=>data.partial===true),warning=responses.map(data=>data.warning).filter(Boolean).join(" ");
      const chapterName=fileBase(chapter.title||("chapter-"+(active+1)));
      const file=new File([wav],base+"-"+chapterName+".wav",{type:"audio/wav"});
      const saved=await saveProjectAsset({projectId,studioId:"audiobooks",file,assetType:"audio",metadata:{
        deliverableType:"audiobook-chapter-wav",bookTitle:title,chapterTitle:chapter.title,
        chapterIndex:active,voice,direction,completedSegments:responses.reduce((sum,data)=>sum+Number(data.completedSegments||0),0),totalSegments:responses.reduce((sum,data)=>sum+Number(data.totalSegments||0),0),
        partial,provider:"Groq Orpheus"
      }});
      await confirmStudioAssetHandoff(onProjectSaved, saved);
      setAudioByChapter(items=>({...items,[active]:{blob:wav,fileName:file.name,asset:saved,partial,warning}}));
      setStatus("Generated and saved this chapter's narration to NYX Project Files."+(warning?" Some speech segments were not generated: "+warning:""));
    }catch(err){setError(err.message||"Audiobook narration failed.");}
    finally{setBusy("");}
  };
  const buildFull = async (save) => {
    setError("");setStatus("");
    if(!projectId){setError("Send a message in this studio first so NYX can create your project.");return;}
    const missing=chapters.map((chapter,index)=>chapter.text.trim()&&!audioByChapter[index]?chapter.title||("Chapter "+(index+1)):null).filter(Boolean);
    if(missing.length){setError("Generate audio for every written chapter first. Still missing: "+missing.join(", "));return;}
    const ordered=chapters.map((chapter,index)=>audioByChapter[index]?.blob).filter(Boolean);
    if(!ordered.length){setError("Generate at least one chapter narration first.");return;}
    setBusy(save?"save":"export");
    try{
      const full=combineWavFiles(ordered);
      const file=new File([full],base+".wav",{type:"audio/wav"});
      if(save){
        const asset=await saveProjectAsset({projectId,studioId:"audiobooks",file,assetType:"audio",metadata:{
          deliverableType:"complete-audiobook-wav",bookTitle:title,chapterCount:ordered.length,voice,direction,
          chapterAssets:chapters.map((chapter,index)=>audioByChapter[index]?.asset?.id).filter(Boolean)
        }});
        await confirmStudioAssetHandoff(onProjectSaved, asset);
        setStatus("Complete audiobook assembled and saved to NYX Project Files.");
      }else{
        downloadAudio(full,file.name);
        setStatus("Complete audiobook assembled and downloaded.");
      }
    }catch(err){setError(err.message||"NYX could not assemble the audiobook.");}
    finally{setBusy("");}
  };
  return <section className="nyx-audiobook-workspace" aria-label="Audiobook production workspace">
    <style>{`
      .nyx-audiobook-workspace{margin:10px 12px 12px;padding:13px;border:1px solid #49365f;border-radius:13px;background:#120d1a;color:#eee6f7}
      .nyx-audiobook-workspace h2{margin:0 0 5px;font-size:15px}.nyx-audiobook-workspace p{margin:0 0 11px;color:#aa9ab9;font-size:11px;line-height:1.5}
      .nyx-audiobook-workspace label{display:block;margin:9px 0 5px;color:#cbb9db;font-size:10px}
      .nyx-audiobook-workspace input,.nyx-audiobook-workspace textarea,.nyx-audiobook-workspace select{box-sizing:border-box;width:100%;min-width:0;padding:10px;border:1px solid #49365f;border-radius:8px;background:#0b0712;color:white;font:inherit;font-size:12px}
      .nyx-audiobook-workspace textarea{min-height:155px;resize:vertical;line-height:1.6}
      .nyx-audiobook-chapters,.nyx-audiobook-actions{display:flex;flex-wrap:wrap;gap:7px;margin-top:10px}
      .nyx-audiobook-workspace button{border:1px solid #60447a;border-radius:8px;padding:9px 11px;background:#241832;color:#eee1ff;font-size:11px}
      .nyx-audiobook-workspace button[aria-pressed=true],.nyx-audiobook-workspace button.primary{background:#7137a5;border-color:#9b63c8}
      .nyx-audiobook-workspace button:disabled{opacity:.5}.nyx-audiobook-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
      .nyx-audiobook-status{margin-top:9px;color:#b9edc9;font-size:11px}.nyx-audiobook-error{margin-top:9px;color:#ffb4c5;font-size:11px}
      @media(max-width:390px){.nyx-audiobook-grid{grid-template-columns:1fr}}
    `}</style>
    <h2>Audiobook production</h2>
    <p>Generate narration chapter by chapter, save each audio chapter, then assemble a single WAV audiobook.</p>
    <label htmlFor="nyx-audiobook-title">Audiobook title</label><input id="nyx-audiobook-title" value={title} onChange={event=>setTitle(event.target.value)}/>
    <div className="nyx-audiobook-grid">
      <div><label htmlFor="nyx-audiobook-voice">Narrator voice</label><select id="nyx-audiobook-voice" value={voice} onChange={event=>setVoice(event.target.value)}>{["autumn","diana","hannah","austin","daniel","troy"].map(name=><option key={name} value={name}>{name}</option>)}</select></div>
      <div><label htmlFor="nyx-audiobook-direction">Delivery direction</label><select id="nyx-audiobook-direction" value={direction} onChange={event=>setDirection(event.target.value)}>{["warm","serious","calm","dramatic","excited","sad","whispering","authoritative"].map(name=><option key={name} value={name}>{name}</option>)}</select></div>
    </div>
    <div className="nyx-audiobook-chapters">{chapters.map((chapter,index)=><button type="button" key={index} aria-pressed={active===index} onClick={()=>setActive(index)}>{chapter.title||"Chapter "+(index+1)} {audioByChapter[index]?"✓":""}</button>)}<button type="button" onClick={addChapter}>＋ Chapter</button></div>
    <label htmlFor="nyx-audiobook-chapter-name">Chapter title</label><input id="nyx-audiobook-chapter-name" value={chapters[active]?.title||""} onChange={event=>update({title:event.target.value})}/>
    <label htmlFor="nyx-audiobook-chapter-text">Chapter text (up to 3,000 characters per generation)</label><textarea id="nyx-audiobook-chapter-text" value={chapters[active]?.text||""} onChange={event=>update({text:event.target.value})} placeholder="Paste or write the chapter text to narrate…"/>
    <p>{wordCount} words · {Object.keys(audioByChapter).length} chapter audio file(s) generated</p>
    <div className="nyx-audiobook-actions">
      <button type="button" className="primary" disabled={!!busy} onClick={generateChapter}>{busy==="generate"?"Generating…":"Generate & save chapter audio"}</button>
      <button type="button" disabled={!!busy} onClick={()=>buildFull(false)}>{busy==="export"?"Assembling…":"Download complete audiobook"}</button>
      <button type="button" className="primary" disabled={!!busy} onClick={()=>buildFull(true)}>{busy==="save"?"Saving…":"Save complete audiobook in NYX"}</button>
    </div>
    {error&&<div className="nyx-audiobook-error" role="alert">{error}</div>}
    {status&&<div className="nyx-audiobook-status" role="status">{status}</div>}
  </section>;
}
