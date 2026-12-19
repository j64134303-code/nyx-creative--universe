import React,{useEffect,useMemo,useRef,useState}from"react";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";
import{saveProjectAsset}from"./ProjectAssets";
function esc(v){return '"'+String(v??"").replace(/"/g,'""')+'"';}
function campaignText(campaign){const isAdCopy=campaign.posts.length>0&&campaign.posts.every(post=>post.format==="Ad copy");return ["# "+campaign.name,"","Objective: "+campaign.objective,"Audience: "+campaign.audience,"Offer: "+campaign.offer,"Platforms: "+campaign.platforms.join(", "),"Tone: "+campaign.tone,"",isAdCopy?"## Ad copy variations":"## Content calendar",...campaign.posts.flatMap((p,i)=>[isAdCopy?"### "+p.hook:"### Day "+(i+1)+" — "+p.platform,"**Format:** "+p.format,"**Hook:** "+p.hook,"**Copy:** "+p.caption,"**Call to action:** "+p.cta,""])].join("\n");}
export default function MarketingProductionWorkspace({projectId,onProjectSaved,onOperationCompleted,onOperationFailed,execution}){
 const handledExecution=useRef("");
 const [name,setName]=useState("New campaign"),[objective,setObjective]=useState("Build awareness and drive engagement"),[audience,setAudience]=useState("People interested in the product"),[offer,setOffer]=useState(""),[platforms,setPlatforms]=useState(["TikTok","Instagram","YouTube"]),[tone,setTone]=useState("Confident and engaging"),[posts,setPosts]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState("");
 const toggle=p=>setPlatforms(items=>items.includes(p)?items.filter(x=>x!==p):[...items,p]);
 const campaign=useMemo(()=>({name,objective,audience,offer,platforms,tone,posts}),[name,objective,audience,offer,platforms,tone,posts]);
 const generate=()=>{setError("");setStatus("");if(!name.trim()||!audience.trim()||!platforms.length){setError("Add a campaign name, target audience and at least one platform.");return;}
 const templates=[
 ["Short video","Problem-led opening","Show the problem your audience recognizes, then introduce "+(offer||name)+".","Learn more"],
 ["Carousel","Three useful takeaways","Share three practical points that help "+audience+".","Save this post"],
 ["Behind the scenes","Show the process","Give people a genuine look at how "+(offer||name)+" comes together.","Follow the journey"],
 ["Story","Ask a direct question","Ask your audience what matters most to them about "+objective.toLowerCase()+".","Reply with your answer"],
 ["Proof","Show a real benefit","Demonstrate one verifiable benefit. Use only real testimonials or results with permission.","See the details"],
 ["Creator post","Tell the origin story","Explain why "+(offer||name)+" exists and who it is meant to help.","Share with someone"],
 ["Recap","Summarize the week","Recap the strongest lesson and invite the audience to take the next step.","Take the next step"]
 ];
 const next=templates.map((t,i)=>({platform:platforms[i%platforms.length],format:t[0],hook:t[1],caption:t[2]+" Tone: "+tone+".",cta:t[3]}));
 setPosts(next);setStatus("Seven-day campaign draft created. Edit the copy before publishing.");};
 useEffect(()=>{
  if(!execution?.id||execution.studioId!=="marketing"||handledExecution.current===execution.id)return;
  const op=(execution.plan?.operations||[]).find(item=>item.studioId==="marketing"&&["create_campaign","create_content_calendar","write_ad_copy"].includes(item.operation));
  if(!op)return;handledExecution.current=execution.id;const p=op.parameters||{};const requireOperationTag=(execution.allOperations||execution.plan?.operations||[]).length>1;
  const nextName=String(p.campaignName||p.title||name),nextObjective=String(p.objective||objective),nextAudience=String(p.audience||"Target audience"),nextOffer=String(p.offer||p.product||""),nextTone=String(p.tone||"Confident and engaging");
  const filteredPlatforms=Array.isArray(p.platforms)?p.platforms.filter(v=>["TikTok","Instagram","YouTube","Facebook","X","LinkedIn"].includes(v)):[];
  const nextPlatforms=filteredPlatforms.length?filteredPlatforms:(platforms.length?platforms:["Instagram"]);
  const returnedDeliverables=(execution.output?.deliverables||[]).filter(item=>typeof item.content==="string"&&item.content.trim()&&((item.studioId==="marketing"||/marketing|ad.?copy|campaign/i.test(String(item.type||"")+" "+String(item.title||"")))&&(!requireOperationTag||(item.studioId==="marketing"&&item.operation===op.operation))&&(!item.operation||item.operation===op.operation)));
  // The chat workspace must show the actual specialist output. Never replace
  // a missing campaign with invented generic posts or a fabricated calendar.
  const nextPosts=returnedDeliverables.map((item,index)=>({
   platform:nextPlatforms[index%nextPlatforms.length],
   format:op.operation==="write_ad_copy"?"Ad copy":String(item.type||"Campaign deliverable"),
   hook:String(item.title||"Creative deliverable"),
   caption:String(item.content).trim(),
   cta:String(p.cta||"Review before publishing")
  }));
  if(!nextPosts.length){
   const suppliedCopy=String(p.copy||p.text||p.body||p.content||"").trim();
   if(suppliedCopy)nextPosts.push({platform:nextPlatforms[0],format:op.operation==="write_ad_copy"?"Ad copy":"Campaign content",hook:String(p.headline||nextName),caption:suppliedCopy,cta:String(p.cta||"Review before publishing")});
  }
  if(!nextPosts.length){const reason="NYX returned no usable campaign or ad-copy content.";setError("The chat request reached Marketing, but "+reason);setStatus("");onOperationFailed?.({studioId:"marketing",operation:op.operation,error:reason});return;}
  setName(nextName);setObjective(nextObjective);setAudience(nextAudience);setOffer(nextOffer);setPlatforms(nextPlatforms);setTone(nextTone);setPosts(nextPosts);setStatus("Actual Marketing deliverables received from NYX. Saving the creator's draft to Project Files…");
  if(projectId){setBusy(true);const content=campaignText({name:nextName,objective:nextObjective,audience:nextAudience,offer:nextOffer,platforms:nextPlatforms,tone:nextTone,posts:nextPosts});const file=new File([content],"nyx-campaign.md",{type:"text/markdown;charset=utf-8"});
   saveProjectAsset({projectId,studioId:"marketing",file,assetType:"document",metadata:{deliverableType:nextPosts.every(post=>post.format==="Ad copy")?"marketing-ad-copy":"marketing-campaign-calendar",campaignName:nextName,platforms:nextPlatforms,postCount:nextPosts.length,publicationStatus:"draft",createdFromChat:true,productionRunId:execution.productionRunId||null,studioExecutionId:execution.id,studioOperation:op.operation}})
    .then(async asset=>{await confirmStudioAssetHandoff(onProjectSaved, asset,execution.id);setStatus("Campaign generated from chat and saved to NYX Project Files. It has not been published.");onOperationCompleted?.({studioId:"marketing",operation:op.operation,executionId:execution.id});})
    .catch(err=>{setError(err.message||"Campaign generated but could not be saved.");onOperationFailed?.({studioId:"marketing",operation:op.operation,error:err.message||"Campaign save failed."});}).finally(()=>setBusy(false));
  } else {const reason="No project is available to save the campaign.";onOperationFailed?.({studioId:"marketing",operation:op.operation,error:reason});setError(reason);}
 },[execution,projectId,onProjectSaved,onOperationCompleted,onOperationFailed]);
 const download=(content,mime,filename)=>{const blob=new Blob([content],{type:mime}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);};
 const save=async()=>{if(!projectId||!posts.length){setError("Generate a campaign draft and open a NYX project before saving.");return;}setBusy(true);setError("");try{const file=new File([campaignText(campaign)],"nyx-campaign.md",{type:"text/markdown;charset=utf-8"});const asset=await saveProjectAsset({projectId,studioId:"marketing",file,assetType:"document",metadata:{deliverableType:posts.every(post=>post.format==="Ad copy")?"marketing-ad-copy":"marketing-campaign-calendar",campaignName:name,platforms,postCount:posts.length,publicationStatus:"draft"}});await confirmStudioAssetHandoff(onProjectSaved, asset);setStatus("Campaign saved to NYX Project Files. It has not been published.");}catch(e){setError(e.message||"Could not save campaign.");}finally{setBusy(false);}};
 return <section className="nyx-marketing-workspace" aria-label="Marketing campaign workspace"><style>{`
 .nyx-marketing-workspace{margin:10px 12px 12px;padding:13px;border:1px solid #49365f;border-radius:13px;background:#120d1a;color:#eee6f7}.nyx-marketing-workspace h2{margin:0 0 5px;font-size:15px}.nyx-marketing-workspace p{margin:0 0 11px;color:#aa9ab9;font-size:11px;line-height:1.5}
 .nyx-marketing-workspace label{display:block;margin:9px 0 5px;color:#cbb9db;font-size:10px}.nyx-marketing-workspace input,.nyx-marketing-workspace textarea,.nyx-marketing-workspace select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #49365f;border-radius:8px;background:#0b0712;color:white;font:inherit;font-size:12px}.nyx-marketing-workspace textarea{min-height:60px}
 .nyx-marketing-platforms{display:flex;gap:7px;flex-wrap:wrap}.nyx-marketing-platforms label{display:flex;align-items:center;gap:5px;padding:7px 9px;border:1px solid #49365f;border-radius:8px;margin:0}.nyx-marketing-platforms input{width:auto}
 .nyx-marketing-workspace button{margin:9px 7px 0 0;border:1px solid #60447a;border-radius:8px;padding:9px 11px;background:#241832;color:#eee1ff;font-size:11px}.nyx-marketing-workspace button.primary{background:#7137a5;border-color:#9b63c8}.nyx-marketing-workspace button:disabled{opacity:.5}
 .nyx-marketing-post{padding:10px 0;border-top:1px solid #382a47}.nyx-marketing-post textarea{min-height:75px}.nyx-marketing-status{margin-top:9px;color:#b9edc9;font-size:11px}.nyx-marketing-error{margin-top:9px;color:#ffb4c5;font-size:11px}
 `}</style><h2>Marketing campaign production</h2><p>Create a seven-day campaign draft and export a content calendar. Publishing requires an authorized platform connection and is not triggered here.</p>
 <label htmlFor="nyx-marketing-name">Campaign name</label><input id="nyx-marketing-name" value={name} onChange={e=>setName(e.target.value)}/>
 <label htmlFor="nyx-marketing-objective">Campaign objective</label><textarea id="nyx-marketing-objective" value={objective} onChange={e=>setObjective(e.target.value)}/>
 <label htmlFor="nyx-marketing-audience">Target audience</label><input id="nyx-marketing-audience" value={audience} onChange={e=>setAudience(e.target.value)}/>
 <label htmlFor="nyx-marketing-offer">Product, service or message</label><input id="nyx-marketing-offer" value={offer} onChange={e=>setOffer(e.target.value)} placeholder="What is the campaign about?"/>
 <label>Platforms</label><div className="nyx-marketing-platforms">{["TikTok","Instagram","YouTube","Facebook","X","LinkedIn"].map(p=><label key={p}><input type="checkbox" checked={platforms.includes(p)} onChange={()=>toggle(p)}/>{p}</label>)}</div>
 <label htmlFor="nyx-marketing-tone">Campaign tone</label><input id="nyx-marketing-tone" value={tone} onChange={e=>setTone(e.target.value)}/>
 <button type="button" className="primary" onClick={generate}>Create campaign calendar</button>
 {posts.length>0&&<><h3 style={{fontSize:13,marginTop:14}}>Seven-day draft</h3>{posts.map((post,index)=><div className="nyx-marketing-post" key={index}><strong>Day {index+1} · {post.platform} · {post.format}</strong><label>Hook</label><input value={post.hook} onChange={e=>setPosts(items=>items.map((x,i)=>i===index?{...x,hook:e.target.value}:x))}/><label>Caption</label><textarea value={post.caption} onChange={e=>setPosts(items=>items.map((x,i)=>i===index?{...x,caption:e.target.value}:x))}/><label>Call to action</label><input value={post.cta} onChange={e=>setPosts(items=>items.map((x,i)=>i===index?{...x,cta:e.target.value}:x))}/></div>)}<button type="button" onClick={()=>download(campaignText(campaign),"text/markdown;charset=utf-8","nyx-campaign.md")}>Download campaign</button><button type="button" onClick={()=>download(["Day,Platform,Format,Hook,Caption,CTA",...posts.map((p,i)=>[i+1,p.platform,p.format,p.hook,p.caption,p.cta].map(esc).join(","))].join("\n"),"text/csv;charset=utf-8","nyx-campaign.csv")}>Download CSV</button><button type="button" className="primary" disabled={busy} onClick={save}>{busy?"Saving…":"Save campaign in NYX"}</button></>}
 {error&&<div className="nyx-marketing-error" role="alert">{error}</div>}{status&&<div className="nyx-marketing-status" role="status">{status}</div>}
 </section>;
}
