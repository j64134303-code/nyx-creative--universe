import React, { useEffect, useRef, useState } from "react";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";
import { supabase } from "../lib/supabase";
import { saveProjectAsset, importResearchMedia, verifyResearchMediaPlayback } from "./ProjectAssets";
import MediaSourceCard from "./MediaSourceCard";
import { getNYXResearchAdapter } from "./NYXResearchIntelligence";

const TYPES=[["all","Everything"],["images","Images"],["videos","Videos"],["memes","Memes & GIFs"],["news","News"],["documents","Documents"],["audio","Audio"]];
function safeName(value){return String(value||"research").normalize("NFKD").replace(/[^a-z0-9_-]+/gi,"-").slice(0,60)||"research";}
function mediaKind(source){
 const type=String(source?.resourceType||"").toLowerCase();
 if(source?.isMeme===true)return "image";
 if(type==="video"||type==="image"||type==="audio")return type;
 if(type==="document"||type==="dataset")return "document";
 const url=String(source?.downloadUrl||source?.url||"").toLowerCase().split("?")[0];
 if(/\.(mp4|webm|mov|m4v|ogv)$/.test(url))return "video";
 if(/\.(jpe?g|png|gif|webp|svg)$/.test(url))return "image";
 if(/\.(mp3|wav|m4a|ogg|flac|aac)$/.test(url))return "audio";
 if(/\.(pdf|docx?|xlsx?|pptx?|epub|csv|json|txt)$/.test(url))return "document";
 return "";
}
function directVideoPreview(source){return /\.(mp4|webm|mov|m4v|ogv)(?:$|[?#])/i.test(String(source?.previewUrl||source?.downloadUrl||""));}
function canImportResearchSource(source,kind){
 if(!source?.downloadUrl||!source?.url)return false;
 try{
  const file=new URL(source.downloadUrl),page=new URL(source.url);
  if(file.protocol!=="https:"||page.protocol!=="https:")return false;
  const allowed=value=>/(^|\.)(upload\.wikimedia\.org|commons\.wikimedia\.org|archive\.org|freesound\.org|jamendo\.com|pexels\.com|pixabay\.com|coverr\.co|mixkit\.co|videvo\.net)$/i.test(value);
  if(kind==="video")return /\.(mp4|webm|mov|m4v|ogv)(?:$|[?#])/i.test(file.toString())&&allowed(file.hostname)&&allowed(page.hostname);
  return allowed(file.hostname)&&allowed(page.hostname);
 }catch{return false;}
}
function inspectedPublisherSources(sources){
 return (sources||[]).filter(source=>{
  const pageText=String(source?.publisherPageText||"").trim();
  return source?.pageInspected===true && /^https?:\/\//i.test(String(source?.url||"")) && Boolean(String(source?.title||"").trim()) && pageText.length>=240;
 });
}
function reportMarkdown(query,studioId,research){
 const sources=research.sources||[];
 const inspected=new Set(inspectedPublisherSources(sources).map(source=>source.url));
 const lines=["# NYX Research Report","","**Studio:** "+studioId,"**Research request:** "+query,"**Generated:** "+new Date().toISOString(),"**Publisher pages inspected:** "+inspected.size,"**Unverified candidate references:** "+(sources.length-inspected.size),""];
  if(research.summary)lines.push("## NYX analysis","",research.summary,"");
 if(!sources.length)lines.push("No matching sources were returned. This report records the search result; no source was independently verified.","");
 sources.forEach((source,index)=>{
  const isInspected=inspected.has(source.url);
  const pageText=String(source.publisherPageText||"").trim();
  lines.push("## [S"+(index+1)+"] "+(source.title||"Untitled source"),"",isInspected?"Page inspection: publisher text was retrieved. Facts and claims still require independent corroboration.":"Reference only: publisher page text was unavailable or insufficient.",pageText||source.description||source.snippet||"", "",source.url||"",source.platform?"Platform: "+source.platform:"",source.creator?"Creator: "+source.creator:"",source.publishedDate?"Published: "+source.publishedDate:"",source.license?"Licence: "+source.license:"",source.reuseStatus?"Reuse status: "+source.reuseStatus:"","---","");
 });
 return lines.join("\n");
}
export default function ResearchProductionWorkspace({studioId,requestingStudioId=studioId,projectId,onProjectSaved,onOperationCompleted,onOperationFailed,execution}){
 const handledExecution=useRef(""),handledReport=useRef(""),handledAutoImport=useRef("");
 const [query,setQuery]=useState(""),[type,setType]=useState("all"),[results,setResults]=useState(null),[busy,setBusy]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState(""),[imports,setImports]=useState({});
 const sourceList=results?.sources||[];
 const researchAdapter=getNYXResearchAdapter(requestingStudioId);
 const importOne=async(source,sourceExecutionId=null)=>{
  const kind=mediaKind(source);
  if(!projectId)throw new Error("Select a saved NYX project before importing media.");
  if(!kind||!source?.downloadUrl||!source?.url)throw new Error("This result is a reference page, not a direct downloadable media file.");
  const key=source.url;
  setImports(current=>({...current,[key]:{state:"downloading",message:"Downloading and checking the original file…"}}));
  try{
   const asset=await importResearchMedia({projectId,studioId:requestingStudioId,mediaType:kind,source});
   let verifiedAsset=asset;
   if(kind==="video"){
    setImports(current=>({...current,[key]:{state:"verifying",asset,message:"Saved. Checking that the video actually plays…"}}));
    verifiedAsset=await verifyResearchMediaPlayback(asset);
   }
   const handoffAccepted=await confirmStudioAssetHandoff(onProjectSaved, verifiedAsset,sourceExecutionId);
    if(sourceExecutionId&&handoffAccepted===false)throw new Error("The imported file was saved but its production handoff was rejected.");
   setImports(current=>({...current,[key]:{state:"saved",asset:verifiedAsset,message:kind==="video"?"Imported, saved and playback verified.":"Imported and saved to NYX Project Files."}}));
   return verifiedAsset;
  }catch(err){
   setImports(current=>({...current,[key]:{state:"error",message:err.message||"Import failed."}}));
   throw err;
  }
 };
 useEffect(()=>{
  if(!execution?.id||execution.studioId!==studioId||handledExecution.current===execution.id)return;
  const operation=(execution.plan?.operations||[]).find(item=>["research_web","search_images","search_videos","search_audio","search_documents","verify_facts"].includes(item.operation));
  if(!operation)return;
  handledExecution.current=execution.id;
  const nextResults=execution.output?.research||{sources:execution.output?.sources||[],saveMessage:execution.output?.response||""};
  const nextQuery=execution.message||"";
  setQuery(nextQuery);setResults(nextResults);
  const candidates=(nextResults.sources||[]);
  const inspectedSources=inspectedPublisherSources(candidates);
  const count=candidates.length;
  const inspectedCount=inspectedSources.length;
  setStatus(inspectedCount+" publisher page(s) inspected; "+count+" candidate result(s) returned. Factual claims are not yet independently verified.");
  if(projectId&&handledReport.current!==execution.id){
   handledReport.current=execution.id;
   const report=new File([reportMarkdown(nextQuery,requestingStudioId,nextResults)],safeName(nextQuery)+"-research.md",{type:"text/markdown;charset=utf-8"});
   saveProjectAsset({projectId,studioId:requestingStudioId,file:report,assetType:"document",metadata:{deliverableType:"research-report",query:nextQuery,sourceCount:count,verifiedSourceCount:0,inspectedSourceCount:inspectedCount,searchType:"chat-request",createdFromChat:true,productionRunId:execution.productionRunId||null,studioExecutionId:execution.id,studioOperation:operation.operation,researchStatus:inspectedCount>0?"page-inspected-reference-only":"reference-only"}})
    .then(async asset=>{
      await confirmStudioAssetHandoff(onProjectSaved, asset,execution.id);
      if(inspectedCount>0){setStatus(inspectedCount+" publisher page(s) inspected and saved. Claims remain unverified until independently corroborated.");}
      else{setStatus(count+" candidate result(s) returned, but none contained enough publisher page text to verify. Diagnostic report saved; no research handoff was declared complete.");if(operation.parameters?.importMedia!==true)onOperationFailed?.({studioId:"research",operation:operation.operation,error:"No candidate exposed sufficient publisher page text for verification. The diagnostic report is saved as reference-only.",message:"Research found candidate references but no verifiable publisher sources. Independent studios will continue."});}
    })
    .catch(err=>{setStatus("Research report could not be saved: "+(err.message||"save failed"));if(operation.parameters?.importMedia!==true)onOperationFailed?.({studioId:"research",operation:operation.operation,error:err.message||"Research report save failed",message:"Research output could not be saved. Independent studios will continue."});});
  } else if(!projectId){
   onOperationFailed?.({studioId:"research",operation:operation.operation,error:"No project is available to save the research report.",message:"Research could not save its result because no project is open."});
  }
  // Import only when the structured plan explicitly authorizes it.
  // Natural-language interpretation belongs to NYX CORE, not client-side keyword matching.
  const explicitlyRequestsImport = operation.parameters?.importMedia === true;
  if(explicitlyRequestsImport&&requestingStudioId!=="film"&&projectId&&handledAutoImport.current!==execution.id){
   handledAutoImport.current=execution.id;
   // A direct media file does not need publisher-page text to be imported.
   // Page inspection checks factual evidence; the import endpoint separately
   // validates the original host, file type, size and media metadata.
   const candidates=(nextResults.sources||[]).filter(source=>source.downloadUrl&&source.url&&mediaKind(source));
   (async()=>{
    if(!candidates.length){const reason="Research completed, but no direct downloadable media files were exposed. Original source pages remain available; no post pages were scraped.";setStatus(reason);onOperationFailed?.({studioId:"research",operation:operation.operation,error:reason});return;}
    let saved=0,failed=0;
    for(const source of candidates.slice(0,8)){try{await importOne(source,execution.id);saved++;}catch{failed++;}}
    setStatus(saved+" media file(s) imported to "+studioId+" Project Files"+(failed?", "+failed+" failed.":"."));
    if(saved===0)onOperationFailed?.({studioId:"research",operation:operation.operation,executionId:execution.id,error:"No verified media file could be imported. "+failed+" import(s) failed."});
     else onOperationCompleted?.({studioId:"research",operation:operation.operation,executionId:execution.id});
   })();
  }
 },[execution,studioId,projectId,onProjectSaved,onOperationCompleted,onOperationFailed]);
 const search=async()=>{
  setError("");setStatus("");setResults(null);
  const topic=query.trim();
  if(!topic){setError("Enter what NYX should investigate.");return;}
  setBusy(true);
  try{
   // A full investigation is a coordinated set of focused searches, not one
   // broad query that can accidentally return only one media family.
   const passes=type==="all"
    ? [{key:"research",type:""},{key:"places",type:"places"},{key:"people",type:"people"},{key:"creator_content",type:"creator_content"},{key:"books",type:"books"},{key:"images",type:"images"},{key:"videos",type:"videos"},{key:"memes",type:"memes"},{key:"documents",type:"documents"},{key:"audio",type:"audio"}]
    : [{key:type,type}];
   const outcomes=new Array(passes.length);
   let cursor=0;
   const worker=async()=>{
    while(true){
     const index=cursor++;
     if(index>=passes.length)return;
     const pass=passes[index];
     try{
      const {data,error:invokeError}=await supabase.functions.invoke("nyx-core",{body:{action:"studio_research",studioId:requestingStudioId,requestingStudioId,researchStudioId:"research",studioContext:"Research focus for "+researchAdapter.name+": "+researchAdapter.focus,projectId,message:topic,searchType:pass.type}});
      if(invokeError)throw new Error(invokeError.message||"Research request failed.");
      if(!data?.success)throw new Error(data?.error||"Research pass failed.");
      outcomes[index]={key:pass.key,research:data.research||{sources:data.sources||[],saveMessage:data.response||""}};
     }catch(error){outcomes[index]={key:pass.key,error:error.message||"Search failed."};}
    }
   };
   await Promise.all(Array.from({length:Math.min(2,passes.length)},()=>worker()));
   const successful=outcomes.filter(item=>item?.research);
   if(!successful.length)throw new Error(outcomes.map(item=>item?.error).filter(Boolean).join(" · ")||"NYX did not return research results.");
   // Keep the broad investigation first so its [S1], [S2] citations remain
   // aligned; then append category-specific media and document discoveries.
   const merged=[],seen=new Set(),categoryCounts={};
   for(const item of successful){
    let count=0;
    for(const source of item.research.sources||[]){
     const key=String(source.url||source.downloadUrl||source.title||"").trim();
     if(!key||seen.has(key))continue;
     seen.add(key);merged.push({...source,discoveryPass:item.key});count++;
    }
    categoryCounts[item.key]=count;
   }
   const primary=successful.find(item=>item.key==="research")?.research||successful[0].research;
   const inspected=inspectedPublisherSources(merged).length;
   const failed=outcomes.filter(item=>item?.error);
   const next={...primary,sources:merged,categoryCounts,searchPasses:outcomes.map(item=>({category:item.key,success:Boolean(item.research),error:item.error||""})),available:merged.length>0,summary:primary.summary||"",saveMessage:primary.saveMessage||""};
   setResults(next);
   const counts=Object.entries(categoryCounts).map(([key,value])=>key+": "+value).join(" · ");
   setStatus("Completed "+successful.length+"/"+passes.length+" research passes. "+inspected+" publisher pages inspected; "+merged.length+" unique references. "+counts+(failed.length?" · Failed: "+failed.map(item=>item.key).join(", "):"")+". Search results are candidates; factual claims still require independent corroboration.");
  }catch(err){setError(err.message||"Research could not be completed.");}
  finally{setBusy(false);}
 };
 const save=async()=>{
  if(!projectId||!results){setError("Run research in a saved NYX project before saving the report.");return;}
  setSaving(true);setError("");
  try{
   const file=new File([reportMarkdown(query,requestingStudioId,results)],safeName(query)+".md",{type:"text/markdown;charset=utf-8"});
   const asset=await saveProjectAsset({projectId,studioId,file,assetType:"document",metadata:{deliverableType:"research-report",query,sourceCount:sourceList.length,verifiedSourceCount:0,inspectedSourceCount:inspectedPublisherSources(sourceList).length,searchType:type,researchStatus:inspectedPublisherSources(sourceList).length>0?"page-inspected-reference-only":"reference-only"}});
   await confirmStudioAssetHandoff(onProjectSaved, asset);setStatus("Research report saved to NYX Project Files.");
  }catch(err){setError(err.message||"Could not save the research report.");}
  finally{setSaving(false);}
 };
 return <section className="nyx-research-workspace" aria-label={studioId+" research workspace"}><style>{`
 .nyx-research-workspace{margin:10px 12px 12px;padding:13px;border:1px solid #49365f;border-radius:13px;background:#120d1a;color:#eee6f7}.nyx-research-workspace h2{margin:0 0 5px;font-size:15px}.nyx-research-workspace p{margin:0 0 11px;color:#aa9ab9;font-size:11px;line-height:1.5}
 .nyx-research-workspace label{display:block;margin:9px 0 5px;color:#cbb9db;font-size:10px}.nyx-research-workspace input,.nyx-research-workspace select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #49365f;border-radius:8px;background:#0b0712;color:white;font:inherit;font-size:12px}
 .nyx-research-workspace button{margin:9px 7px 0 0;border:1px solid #60447a;border-radius:8px;padding:9px 11px;background:#241832;color:#eee1ff;font-size:11px}.nyx-research-workspace button.primary{background:#7137a5;border-color:#9b63c8}.nyx-research-workspace button:disabled{opacity:.5}
 .nyx-research-analysis{padding:12px;margin:10px 0;border:1px solid #49365f;border-radius:9px;background:#191125}.nyx-research-result{padding:10px 0;border-top:1px solid #382a47}.nyx-research-result a{color:#c9a7ff;overflow-wrap:anywhere}.nyx-research-result p{margin:5px 0}.nyx-research-preview{display:block;width:100%;max-width:340px;max-height:240px;object-fit:contain;object-position:left center;margin:8px 0;border-radius:9px;background:#09060e}.nyx-research-video{display:block;width:100%;max-width:420px;max-height:260px;margin:8px 0;border-radius:9px;background:#09060e}.nyx-research-meta{font-size:10px;color:#9988a8}.nyx-research-status{margin-top:9px;color:#b9edc9;font-size:11px}.nyx-research-error{margin-top:9px;color:#ffb4c5;font-size:11px}
 `}</style><h2>Research & Discovery</h2><p>Search credible sources, images, videos, memes and GIFs, documents and audio for {studioId}. NYX separates inspected pages from unverified references, and only offers imports when the original file and source pass its checks.</p>
 <label htmlFor={"nyx-research-query-"+studioId}>What should NYX research?</label><input id={"nyx-research-query-"+studioId} value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")search();}} placeholder="Describe the topic in your own words…"/>
 <label htmlFor={"nyx-research-type-"+studioId}>Research material</label><select id={"nyx-research-type-"+studioId} value={type} onChange={e=>setType(e.target.value)}>{TYPES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
 <button type="button" className="primary" disabled={busy} onClick={search}>{busy?"Researching…":"Research now"}</button>
 {results&&<><div className="nyx-research-status">{status}</div>{results.summary&&<div className="nyx-research-analysis"><strong>NYX analysis</strong><div style={{whiteSpace:"pre-wrap",fontSize:12,lineHeight:1.6,marginTop:7}}>{results.summary}</div>{results.summaryProvider&&<div className="nyx-research-meta">Analysis: {results.summaryProvider}</div>}</div>}{sourceList.map((source,index)=>{
  const item=imports[source.url]||{};
  return <div className="nyx-research-result" key={source.url||index}>
    <MediaSourceCard source={source} sourceNumber={index + 1} onImport={projectId?value=>importOne(value).catch(err=>setError(err.message||"Media import failed.")):undefined} importing={["downloading","verifying"].includes(item.state)}/>
    {item.message&&<div className={item.state==="error"?"nyx-research-error":"nyx-research-meta"}>{item.message}</div>}
  </div>;
 })}{!sourceList.length&&<p>No sources were returned. Try a narrower or differently worded query.</p>}<button type="button" disabled={saving||!projectId} onClick={save}>{saving?"Saving…":"Save research report in NYX"}</button></>}
 {error&&<div className="nyx-research-error" role="alert">{error}</div>}{status&&!results&&<div className="nyx-research-status">{status}</div>}
 </section>;
}
