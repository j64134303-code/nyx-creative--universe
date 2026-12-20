import { createClient } from "npm:@supabase/supabase-js@2";
import { NYXReasoningModel } from "./provider.ts";
import { registerStudioAdapter, listRegisteredAdapters, listRuntimeCapabilities } from "./adapter-registry.ts";
import { combineStudioAdapters } from "./composite-adapter.ts";
import { createMusicMasteringAdapter, createAudioProductionAdapter } from "./audio-production-adapters.ts";
import { STUDIO_IDS } from "./studio-catalog.ts";
import { NYX_BRAIN_VERSION } from "./contracts.ts";
import type { StudioId } from "./contracts.ts";
import { prepareNYXPlan, runNYXRequest } from "./orchestrator.ts";
import { createResearchDiscoveryService } from "./research-discovery.ts";
import { createTavilyResearchProvider } from "./tavily-research-provider.ts";
import { createCommonsArchiveMediaProvider } from "./media-discovery-provider.ts";
import { createOpenStreetMapPlacesProvider } from "./places-discovery-provider.ts";
import { createResearchAdapter } from "./research-adapter.ts";
import { createFilmRetrievalAdapter } from "./film-retrieval-adapter.ts";
import { createFilmTimelineAdapter } from "./film-timeline-adapter.ts";
import { createAudioRetrievalAdapter } from "./audio-retrieval-adapter.ts";
import { createStudioArtifactAdapters } from "./studio-artifact-adapters.ts";
import { create3DModelAdapter } from "./3d-model-adapter.ts";
import { create2DMotionAdapter, createRigged3DSceneAdapter } from "./animation-production-adapters.ts";
import { createCharacterReferenceAdapter } from "./character-reference-adapter.ts";
import { createBookEpubAdapter } from "./book-epub-adapter.ts";
import { createMarketingVisualAdapter } from "./marketing-visual-adapter.ts";
import { createVoiceAdapter } from "./voice-adapter.ts";
import { createMusicCompositionAdapter } from "./nyx-creative-audio-adapters.ts";
import { createMusicSongwritingAdapter } from "./music-songwriting-adapter.ts";
import { createAudiobookAdapter } from "./nyx-audiobook-adapter.ts";
import { transcribeVoiceAttachments } from "./voice-input.ts";
import { assessMediaContent } from "./media-content-verification.ts";

// Register only the specialist capabilities that have real execution and verification tests.
const artifactAdapters = createStudioArtifactAdapters();
const filmDevelopmentAdapter = artifactAdapters.find(adapter => adapter.studioId === "film");
if (!filmDevelopmentAdapter) throw new Error("Film development adapter was not registered.");
const characterDesignAdapter = artifactAdapters.find(adapter => adapter.studioId === "characters");
if (!characterDesignAdapter) throw new Error("Character design adapter was not registered.");
const bookManuscriptAdapter = artifactAdapters.find(adapter => adapter.studioId === "books");
if (!bookManuscriptAdapter) throw new Error("Books manuscript adapter was not registered.");
const marketingCampaignAdapter = artifactAdapters.find(adapter => adapter.studioId === "marketing");
if (!marketingCampaignAdapter) throw new Error("Marketing campaign adapter was not registered.");
registerStudioAdapter(combineStudioAdapters(createFilmRetrievalAdapter(), filmDevelopmentAdapter, createFilmTimelineAdapter()));
registerStudioAdapter(combineStudioAdapters(characterDesignAdapter, createCharacterReferenceAdapter()));
registerStudioAdapter(combineStudioAdapters(bookManuscriptAdapter, createBookEpubAdapter()));
registerStudioAdapter(combineStudioAdapters(marketingCampaignAdapter, createMarketingVisualAdapter()));
registerStudioAdapter(combineStudioAdapters(createAudioRetrievalAdapter(), createAudioProductionAdapter()));
registerStudioAdapter(createResearchAdapter());
for (const adapter of artifactAdapters) if (!["film","characters","books","marketing"].includes(adapter.studioId)) registerStudioAdapter(adapter);
registerStudioAdapter(combineStudioAdapters(create3DModelAdapter(), create2DMotionAdapter(), createRigged3DSceneAdapter()));
registerStudioAdapter(createVoiceAdapter(Deno.env.get("GROQ_API_KEY") || ""));
registerStudioAdapter(combineStudioAdapters(createMusicCompositionAdapter(), createMusicSongwritingAdapter(), createMusicMasteringAdapter()));
if (Deno.env.get("GROQ_API_KEY")) registerStudioAdapter(createAudiobookAdapter());

const ALLOWED_ORIGINS = new Set([
  "https://nyx-creative-universe.pages.dev",
  "https://nyx-creative--universe.pages.dev",
  "http://localhost:5173",
  "http://127.0.0.1:5173"
]);

function cors(origin: string | null): Record<string,string> {
  const valid = !origin || ALLOWED_ORIGINS.has(origin) || /^https:\/\/[a-z0-9-]+\.nyx-creative--universe\.pages\.dev$/i.test(origin);
  return {
    "Access-Control-Allow-Origin": origin && valid ? origin : "",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function json(data: unknown, status: number, headers: Record<string,string>) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, "Content-Type": "application/json" } });
}

export async function handleNYXBrainRequest(req: Request): Promise<Response> {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405, headers);
  if (!headers["Access-Control-Allow-Origin"] && req.headers.get("origin")) return json({ error: "Origin not allowed." }, 403, headers);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ error: "Please sign in to use NYX." }, 401, headers);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
  if (!supabaseUrl || !supabaseKey) return json({ error: "NYX authentication is not configured." }, 500, headers);

  const supabase = createClient(supabaseUrl, supabaseKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return json({ error: "Your session is invalid. Please sign in again." }, 401, headers);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400, headers); }
  if(body.action==="engine_status"){
    const registered=listRegisteredAdapters();
    const runtimeCapabilities=listRuntimeCapabilities();
    const studioNames:Record<string,string>={film:"Film & Video",music:"Music",books:"Books & Writing",voice:"Storytelling & Voice",games:"Game Creation",marketing:"Marketing",characters:"Character Studio",audio:"Audio Production",animation:"Animation",comedy:"Comedy & Entertainment",audiobooks:"Audiobook Production",research:"Research & Discovery"};
    const engines=[
      {id:"nyx-brain",name:"NYX Brain",category:"Core",status:"active",note:"Authenticated Brain endpoint is responding. Version "+NYX_BRAIN_VERSION+"; "+registered.length+" of "+STUDIO_IDS.length+" studio adapters registered."},
      ...STUDIO_IDS.map(studioId=>{
        const capabilities=runtimeCapabilities.filter(item=>item.studioId===studioId);
        const implemented=capabilities.filter(item=>item.availability==="implemented").length;
        return {id:"studio-"+studioId,name:studioNames[studioId]||studioId,category:"Studio capability",status:implemented===capabilities.length&&implemented>0?"active":implemented>0?"partially_active":"not_implemented",note:implemented+" of "+capabilities.length+" catalogued capabilities currently have registered execution adapters."};
      }),
      {id:"groq",name:"Groq",category:"AI provider",status:Deno.env.get("GROQ_API_KEY")?"configured_unverified":"missing_credentials",note:"Key presence only; this check does not call the provider or reveal credentials."},
      {id:"openrouter",name:"OpenRouter",category:"AI provider",status:Deno.env.get("OPENROUTER_API_KEY")?"configured_unverified":"missing_credentials",note:"Key presence only; this check does not call the provider or reveal credentials."},
      {id:"tavily",name:"Tavily",category:"Research provider",status:Deno.env.get("TAVILY_API_KEY")?"configured_unverified":"missing_credentials",note:"Key presence only; this check does not call the provider or reveal credentials."}
    ];
    return json({success:true,engines,checkedAt:new Date().toISOString(),brainVersion:NYX_BRAIN_VERSION,executionEnabled:Deno.env.get("NYX_BRAIN_EXECUTION_ENABLED")==="true"},200,headers);
  }
  if(body.action==="confirm_game_runtime"||body.action==="confirm_animation_runtime"){
    const assetId=typeof body.assetId==="string"?body.assetId:"";
    const report=body.report&&typeof body.report==="object"&&!Array.isArray(body.report)?body.report as Record<string,unknown>:{};
    if(!assetId)return json({error:"A saved project asset is required for runtime verification."},400,headers);
    const isGame=body.action==="confirm_game_runtime";
    const required=isGame?["canvasReady","controlsReady","gameLoopReady","stateTransitions","restartWorks"]:["visualSurface","animationMechanism","visualChange"];
    if(required.some(key=>typeof report[key]!=="boolean"))return json({error:"The browser runtime report is incomplete."},400,headers);
    const asset=await supabase.from("nyx_project_assets").select("id,project_id,mime_type,asset_type,metadata")
      .eq("id",assetId).eq("user_id",data.user.id).maybeSingle();
    if(asset.error||!asset.data)return json({error:"NYX could not verify ownership of the saved runtime asset."},404,headers);
    const metadata=asset.data.metadata||{};
    const artifactMatches=isGame
      ?metadata.artifactType==="playable_html"&&asset.data.mime_type==="text/html"
      :metadata.generator==="nyx-animation-scene-engine"&&asset.data.mime_type==="text/html"&&["animated_html","rigged_3d_html"].includes(String(metadata.artifactType||""));
    if(!artifactMatches)return json({error:"This asset does not match the requested Brain runtime verification type."},409,headers);
    const runtimeVerification={passed:required.every(key=>report[key]===true),report,checkedAt:new Date().toISOString(),method:isGame?"sandboxed-browser-game-self-test":"sandboxed-browser-animation-frame-comparison"};
    const deliverable=await supabase.from("nyx_brain_deliverables").select("id,verification")
      .eq("project_asset_id",assetId).eq("user_id",data.user.id).maybeSingle();
    if(deliverable.error||!deliverable.data)return json({error:"NYX could not find the Brain deliverable record for this asset."},404,headers);
    const assetUpdate=await supabase.from("nyx_project_assets").update({metadata:{...metadata,runtimeVerification}})
      .eq("id",assetId).eq("user_id",data.user.id);
    if(assetUpdate.error)return json({error:"NYX could not save the browser runtime report to Project Files."},500,headers);
    const previousVerification=deliverable.data.verification&&typeof deliverable.data.verification==="object"?deliverable.data.verification:{};
    const deliverableUpdate=await supabase.from("nyx_brain_deliverables").update({
      verification:{...previousVerification,runtime_browser_check:runtimeVerification}
    }).eq("id",deliverable.data.id).eq("user_id",data.user.id);
    if(deliverableUpdate.error)return json({error:"The runtime report was saved to Project Files but could not be attached to the Brain deliverable record."},500,headers);
    return json({success:true,runtimeVerification},200,headers);
  }
  if(body.action==="confirm_media_playback"){
    const assetId=typeof body.assetId==="string"?body.assetId:"";
    const runId=typeof body.runId==="string"?body.runId:"";
    const operationKey=typeof body.operationKey==="string"?body.operationKey:"";
    if(!assetId||!runId||!operationKey)return json({error:"A saved asset, run and operation are required."},400,headers);
    const asset=await supabase.from("nyx_project_assets").select("id,metadata,mime_type")
      .eq("id",assetId).eq("user_id",data.user.id).maybeSingle();
    if(asset.error||!asset.data)return json({error:"NYX could not verify ownership of the imported media."},404,headers);
    const metadata=asset.data.metadata||{};
    if(metadata.playbackVerified!==true||metadata.playbackVerification!=="stored-file-browser-decoded-and-seeked"){
      return json({error:"The saved media has not passed browser decode and seek verification."},409,headers);
    }
    const expected=Number(metadata.expectedDurationSeconds||0),actual=Number(metadata.durationSeconds||0);
    if(expected>0&&actual>0&&Math.abs(expected-actual)>Math.max(3,Math.round(expected*0.1))){
      return json({error:"The browser playback duration does not match the requested media duration."},409,headers);
    }
    const manifest=await supabase.from("nyx_brain_deliverables").select("id,operation_id,verification")
      .eq("project_asset_id",assetId).eq("run_id",runId).eq("user_id",data.user.id).maybeSingle();
    if(manifest.error||!manifest.data)return json({error:"NYX could not find the Brain deliverable record for this asset."},404,headers);
    const operation=await supabase.from("nyx_brain_operations").select("id,result,status")
      .eq("run_id",runId).eq("operation_key",operationKey).eq("user_id",data.user.id).maybeSingle();
    if(operation.error||!operation.data)return json({error:"NYX could not find the Brain operation for this media import."},404,headers);
    if(manifest.data.operation_id&&manifest.data.operation_id!==operation.data.id)return json({error:"The media asset is linked to a different Brain operation."},403,headers);
    const run=await supabase.from("nyx_brain_runs").select("intent").eq("id",runId).eq("user_id",data.user.id).maybeSingle();
    if(run.error||!run.data)return json({error:"NYX could not recover the original creator request for visual verification."},404,headers);
    const frames=Array.isArray(body.frames)?body.frames.slice(0,3):[];
    let visual;
    try{
      visual=await assessMediaContent({expectedContent:String(run.data.intent?.goal||""),frames,mediaKind:"video"});
    }catch(error){
      const code=String((error as any)?.code||"MEDIA_VISION_FAILED");
      return json({error:error instanceof Error?error.message:"NYX could not verify the visible video content.",code,playbackVerified:true,contentVerified:false},code==="MEDIA_VISION_PROVIDER_UNAVAILABLE"?503:422,headers);
    }
    const oldVerification=manifest.data.verification||{};
    const contentCheck={name:"visual_subject_match",passed:visual.verified,detail:visual.verified
      ?"Sampled video frames visibly support the requested subject: "+visual.observedContent
      :"Visual evidence did not confirm the requested subject. Assessment: "+visual.match+". "+visual.observedContent};
    const verification={...oldVerification,passed:visual.verified,complete:visual.verified,pendingChecks:visual.verified?[]:[{name:"visual_subject_match",passed:false}],
      verifiedAt:visual.verified?new Date().toISOString():undefined,
      checks:[...(oldVerification.checks||[]).filter((item:any)=>item.name!=="visual_subject_match"),contentCheck]};
    const saveManifest=await supabase.from("nyx_brain_deliverables").update({verification})
      .eq("id",manifest.data.id).eq("user_id",data.user.id);
    if(saveManifest.error)return json({error:"Visual assessment finished, but NYX could not save its verification record."},500,headers);
    const contentVerification={match:visual.match,observedContent:visual.observedContent,matchedRequirements:visual.matchedRequirements,
      missingRequirements:visual.missingRequirements,caveats:visual.caveats,model:visual.model,verifiedAt:new Date().toISOString()};
    const saveAsset=await supabase.from("nyx_project_assets").update({metadata:{...metadata,contentVerified:visual.verified,contentVerification}})
      .eq("id",assetId).eq("user_id",data.user.id);
    if(saveAsset.error)return json({error:"Visual assessment passed, but NYX could not save it to Project Files."},500,headers);
    const updateNested=(value:any):any=>{
      if(Array.isArray(value))return value.map(updateNested);
      if(!value||typeof value!=="object")return value;
      if(value.id===assetId)return {...value,metadata:{...(value.metadata||{}),contentVerified:visual.verified,contentVerification}};
      return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,updateNested(item)]));
    };
    const prior=operation.data.result||{};
    const playbackCheck={name:"browser_playback",passed:true,detail:"The saved video was decoded, a frame was loaded and seeking succeeded in the creator browser."};
    const checks=[...((prior.quality?.checks)||[]).filter((item:any)=>!["visual_subject_match","browser_playback"].includes(item.name)),playbackCheck,contentCheck];
    const allChecksPassed=checks.every((item:any)=>item.passed===true);
    const updatedResult={...updateNested(prior),status:allChecksPassed?"completed":"failed",quality:{passed:allChecksPassed,checks}};
    const saveOperation=await supabase.from("nyx_brain_operations")
      .update({status:allChecksPassed?"completed":"failed",result:updatedResult,error:allChecksPassed?null:{code:"MEDIA_CONTENT_NOT_VERIFIED",message:"The imported video did not pass visual subject verification."},finished_at:new Date().toISOString()})
      .eq("id",operation.data.id).eq("user_id",data.user.id);
    if(saveOperation.error)return json({error:"Visual verification was saved, but NYX could not update the operation status."},500,headers);
    const remaining=await supabase.from("nyx_brain_operations").select("status").eq("run_id",runId).eq("user_id",data.user.id);
    if(remaining.error)return json({error:"Visual verification was saved, but NYX could not refresh the run status."},500,headers);
    const allFinished=Array.isArray(remaining.data)&&remaining.data.length>0&&remaining.data.every((item:any)=>["completed","skipped"].includes(item.status));
    if(allFinished&&visual.verified){
      const runUpdate=await supabase.from("nyx_brain_runs").update({status:"completed",finished_at:new Date().toISOString()}).eq("id",runId).eq("user_id",data.user.id);
      if(runUpdate.error)return json({error:"Visual verification passed, but NYX could not finalize the run."},500,headers);
      await supabase.from("nyx_brain_events").insert({run_id:runId,operation_id:operation.data.id,user_id:data.user.id,event_type:"verification_passed",payload:{assetId,check:"visual_subject_match"}});
      await supabase.from("nyx_brain_events").insert({run_id:runId,user_id:data.user.id,event_type:"run_completed",payload:{status:"completed",completionGate:"visual_subject_match"}});
    }
    return json({success:true,playbackVerified:true,contentVerified:visual.verified,assessment:contentVerification,runCompleted:allFinished&&visual.verified,assetId,runId},200,headers);
  }

  if(body.action==="confirm_client_execution"||body.action==="fail_client_execution"){
    const runId=typeof body.runId==="string"?body.runId:"";
    const operationKey=typeof body.operationKey==="string"?body.operationKey:"";
    if(!runId||!operationKey)return json({error:"A Brain run and operation key are required."},400,headers);
    const run=await supabase.from("nyx_brain_runs").select("id,project_id,status").eq("id",runId).eq("user_id",data.user.id).maybeSingle();
    if(run.error||!run.data)return json({error:"NYX could not find this creator-owned Brain run."},404,headers);
    const operation=await supabase.from("nyx_brain_operations").select("id,operation_key,result,status,studio_id,capability_id")
      .eq("run_id",runId).eq("operation_key",operationKey).eq("user_id",data.user.id).maybeSingle();
    if(operation.error||!operation.data||operation.data.studio_id!=="film"||operation.data.capability_id!=="film.timeline")return json({error:"NYX could not find the Film timeline operation for this run."},404,headers);
    const prior=operation.data.result||{};
    if(body.action==="fail_client_execution"){
      const message=typeof body.message==="string"?body.message.slice(0,700):"The browser Film renderer could not complete the MP4 export.";
      const checks=[...((prior.quality?.checks)||[]).filter((item:any)=>item.name!=="browser_mp4_render"),{name:"browser_mp4_render",passed:false,detail:message}];
      const updatedResult={...prior,status:"completed",structuredData:{...(prior.structuredData||{}),clientExecutionStatus:"failed",clientExecutionError:message},
        quality:{passed:false,checks}};
      const saved=await supabase.from("nyx_brain_operations").update({result:updatedResult})
        .eq("id",operation.data.id).eq("user_id",data.user.id);
      if(saved.error)return json({error:"NYX could not record the Film renderer failure."},500,headers);
      const runUpdate=await supabase.from("nyx_brain_runs").update({status:"partially_completed",finished_at:new Date().toISOString()})
        .eq("id",runId).eq("user_id",data.user.id);
      if(runUpdate.error)return json({error:"NYX recorded the timeline but could not update the run status."},500,headers);
      await supabase.from("nyx_brain_events").insert({run_id:runId,operation_id:operation.data.id,user_id:data.user.id,event_type:"client_execution_failed",payload:{studioId:"film",operationKey,message}});
      return json({success:true,runId,operationKey,runStatus:"partially_completed",message},200,headers);
    }
    const assetId=typeof body.assetId==="string"?body.assetId:"";
    if(!assetId)return json({error:"The saved MP4 asset ID is required."},400,headers);
    const asset=await supabase.from("nyx_project_assets")
      .select("id,project_id,user_id,storage_bucket,storage_path,file_name,mime_type,size_bytes,metadata,asset_type")
      .eq("id",assetId).eq("user_id",data.user.id).eq("project_id",run.data.project_id).maybeSingle();
    if(asset.error||!asset.data)return json({error:"NYX could not verify ownership of the rendered MP4."},404,headers);
    const metadata=asset.data.metadata||{};
    if(asset.data.mime_type!=="video/mp4"||asset.data.asset_type!=="video"||
      metadata.productionRunId!==runId||metadata.playbackVerified!==true||
      metadata.playbackVerification!=="browser-decoded-and-seeked"){
      return json({error:"The MP4 has not passed the Film browser playback and production-run checks."},409,headers);
    }
    if(!asset.data.storage_bucket||!asset.data.storage_path||!Number(asset.data.size_bytes)||Number(asset.data.size_bytes)>50*1024*1024){
      return json({error:"The rendered MP4 is missing a valid private storage reference or exceeds the project asset limit."},409,headers);
    }
    const downloaded=await supabase.storage.from(asset.data.storage_bucket).download(asset.data.storage_path);
    if(downloaded.error||!downloaded.data)return json({error:"NYX could not reopen the rendered MP4 from Project Files."},409,headers);
    const bytes=new Uint8Array(await downloaded.data.arrayBuffer());
    const ascii=(offset:number,length:number)=>String.fromCharCode(...bytes.slice(offset,offset+length));
    const hasBox=(name:string)=>{const target=[...name].map(char=>char.charCodeAt(0));for(let index=0;index<=bytes.length-4;index++){if(bytes[index]===target[0]&&bytes[index+1]===target[1]&&bytes[index+2]===target[2]&&bytes[index+3]===target[3])return true;}return false;};
    const mp4Signature=bytes.length>=16&&ascii(4,4)==="ftyp"&&hasBox("mdat")&&hasBox("moov");
    if(bytes.byteLength!==Number(asset.data.size_bytes)||!mp4Signature){
      return json({error:"The saved file failed MP4 container, media-data or storage readback validation."},422,headers);
    }
    const preview=await supabase.storage.from(asset.data.storage_bucket).createSignedUrl(asset.data.storage_path,3600);
    const download=await supabase.storage.from(asset.data.storage_bucket).createSignedUrl(asset.data.storage_path,3600,{download:asset.data.file_name});
    if(preview.error||!preview.data?.signedUrl||download.error||!download.data?.signedUrl)return json({error:"The MP4 is saved, but NYX could not create working preview and download references."},500,headers);
    const now=new Date().toISOString();
    const checks=[
      {name:"browser_mp4_render",passed:true,detail:"The Film editor decoded a playable frame and completed its browser seek check."},
      {name:"mp4_container_signature",passed:true,detail:"The saved file contains a valid MP4 ftyp header and media data."},
      {name:"private_storage_readback",passed:true,detail:"The MP4 was reopened from private storage and its byte size matched."},
      {name:"download_reference",passed:true,detail:"A signed MP4 download reference was created."}
    ];
    const existing=await supabase.from("nyx_brain_deliverables").select("id").eq("project_asset_id",assetId).eq("user_id",data.user.id).maybeSingle();
    if(existing.error)return json({error:"NYX could not check for an existing Film deliverable record."},500,headers);
    if(!existing.data){
      const manifest=await supabase.from("nyx_brain_deliverables").insert({
        run_id:runId,operation_id:operation.data.id,project_asset_id:assetId,user_id:data.user.id,studio_id:"film",
        deliverable_kind:"video",title:asset.data.file_name,mime_type:"video/mp4",storage_bucket:asset.data.storage_bucket,
        storage_path:asset.data.storage_path,byte_size:bytes.byteLength,
        provenance:{sourceOperationKey:operationKey,studioId:"film",sourceType:"rendered",checks:["browser_decode","browser_seek","mp4_signature","storage_readback"]},
        verification:{passed:true,complete:true,checks,verifiedAt:now},
        preview_metadata:{supported:true,durationSeconds:Number(metadata.durationSeconds||0)},
        import_metadata:{mimeType:"video/mp4",fileName:asset.data.file_name},
        download_metadata:{fileName:asset.data.file_name,verified:true}
      });
      if(manifest.error)return json({error:"The MP4 passed verification, but NYX could not save its deliverable manifest."},500,headers);
    }
    const assetRecord={id:assetId,ownerUserId:data.user.id,projectId:asset.data.project_id,kind:"video",title:asset.data.file_name,
      mimeType:"video/mp4",storagePath:asset.data.storage_path,byteSize:bytes.byteLength,metadata,
      provenance:{sourceOperationId:operationKey,studioId:"film",sourceType:"rendered"},verification:{passed:true,checks}};
    const priorAssets=Array.isArray(prior.assets)?prior.assets:[];
    const priorDeliveries=Array.isArray(prior.deliveries)?prior.deliveries:[];
    const updatedResult={...prior,status:"completed",assets:[...priorAssets.filter((item:any)=>item.id!==assetId),assetRecord],
      deliveries:[...priorDeliveries.filter((item:any)=>item.assetId!==assetId),{assetId,previewUrl:preview.data.signedUrl,downloadUrl:download.data.signedUrl,
        expiresAt:new Date(Date.now()+3600*1000).toISOString(),import:{storageBucket:asset.data.storage_bucket,storagePath:asset.data.storage_path,mimeType:"video/mp4",byteSize:bytes.byteLength}}],
      structuredData:{...(prior.structuredData||{}),clientExecutionStatus:"completed",mp4AssetId:assetId,mp4PreviewReference:preview.data.signedUrl,mp4DownloadReference:download.data.signedUrl},
      quality:{passed:true,checks:[...((prior.quality?.checks)||[]).filter((item:any)=>item.name!=="browser_mp4_render"),...checks]}};
    const operationUpdate=await supabase.from("nyx_brain_operations").update({status:"completed",result:updatedResult,error:null,finished_at:now})
      .eq("id",operation.data.id).eq("user_id",data.user.id);
    if(operationUpdate.error)return json({error:"NYX could not attach the verified MP4 to its Brain operation."},500,headers);
    const statuses=await supabase.from("nyx_brain_operations").select("status").eq("run_id",runId).eq("user_id",data.user.id);
    if(statuses.error)return json({error:"The MP4 was verified, but NYX could not finalize the run status."},500,headers);
    const allFinished=(statuses.data||[]).every((item:any)=>["completed","skipped"].includes(item.status));
    const hasFailures=(statuses.data||[]).some((item:any)=>["failed","blocked"].includes(item.status));
    const runStatus=allFinished&&!hasFailures?"completed":"partially_completed";
    const runUpdate=await supabase.from("nyx_brain_runs").update({status:runStatus,finished_at:now}).eq("id",runId).eq("user_id",data.user.id);
    if(runUpdate.error)return json({error:"The MP4 was verified, but NYX could not finalize the run status."},500,headers);
    await supabase.from("nyx_brain_events").insert({run_id:runId,operation_id:operation.data.id,user_id:data.user.id,event_type:"client_execution_verified",
      payload:{studioId:"film",operationKey,assetId,byteSize:bytes.byteLength,runStatus}});
    if(runStatus==="completed")await supabase.from("nyx_brain_events").insert({run_id:runId,user_id:data.user.id,event_type:"run_completed",payload:{status:runStatus,finalDeliverable:"video/mp4"}});
    return json({success:true,runId,operationKey,assetId,runStatus,previewUrl:preview.data.signedUrl,downloadUrl:download.data.signedUrl,checks},200,headers);
  }

  const attachments=Array.isArray(body.attachments)?body.attachments.slice(0,12).filter((item:any)=>item&&typeof item==="object").map((item:any)=>({
    name:typeof item.name==="string"?item.name.slice(0,120):"voice-note",
    mimeType:typeof item.mimeType==="string"?item.mimeType.slice(0,120):"",
    kind:typeof item.kind==="string"?item.kind.slice(0,20):"",
    bucket:typeof item.bucket==="string"?item.bucket.slice(0,80):"nyx-chat-attachments",
    path:typeof item.path==="string"?item.path.slice(0,500):""
  })): [];
  let message=typeof body.message==="string"?body.message.trim():"";
  let voiceTranscription:{transcript:string;files:Array<{name:string;transcript:string}>}={transcript:"",files:[]};
  try{
    voiceTranscription=await transcribeVoiceAttachments(supabase,data.user.id,attachments);
    if(voiceTranscription.transcript)message=[message,voiceTranscription.transcript].filter(Boolean).join("\n\n");
  }catch(error){
    const code=String((error as any)?.code||"VOICE_TRANSCRIPTION_FAILED");
    return json({error:error instanceof Error?error.message:"NYX could not transcribe the attached voice note.",code,executionStarted:false},code==="VOICE_TRANSCRIPTION_RATE_LIMIT"?429:502,headers);
  }
  if(!message)return json({error:"Please type a request or attach a voice note for NYX to transcribe."},400,headers);
  if(message.length>20000)return json({error:"Your request is too long."},413,headers);

  const history = Array.isArray(body.history)
    ? body.history.slice(-10).filter((item: any) =>
        (item?.role === "user" || item?.role === "assistant") &&
        typeof item.content === "string"
      ).map((item: any) => ({ role: item.role, content: item.content.slice(0, 4000) }))
    : [];

  const projectId = typeof body.projectId === "string" && body.projectId.trim() ? body.projectId.trim() : undefined;
  if (projectId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(projectId)) {
    return json({error:"The selected project ID is invalid.",executionStarted:false},400,headers);
  }

  const requestedStudioId = typeof body.studioId === "string" ? body.studioId.trim() : "";
  if (requestedStudioId && !STUDIO_IDS.includes(requestedStudioId as StudioId)) {
    return json({error:"The selected NYX studio is not recognised.",executionStarted:false},400,headers);
  }
  const activeStudioId = requestedStudioId ? requestedStudioId as StudioId : undefined;
  const studioContext = typeof body.studioContext === "string" ? body.studioContext.slice(0,5000) : "";

  let relevantProjectContext = "";
  if (projectId) {
    const project = await supabase.from("nyx_projects")
      .select("id,title,description,metadata")
      .eq("id",projectId).eq("user_id",data.user.id).maybeSingle();
    if (project.error || !project.data) return json({error:"NYX could not verify access to the selected project.",executionStarted:false},403,headers);
    relevantProjectContext = JSON.stringify({
      project:{id:project.data.id,title:project.data.title,description:project.data.description,metadata:project.data.metadata}
    });
  }

  const memorySettings = await supabase.from("nyx_memory_settings")
    .select("enabled,allow_personal_memory,allow_project_memory")
    .eq("user_id",data.user.id).maybeSingle();
  if (!memorySettings.error && memorySettings.data?.enabled !== false) {
    const allowProject = Boolean(projectId && memorySettings.data?.allow_project_memory !== false);
    const allowPersonal = memorySettings.data?.allow_personal_memory !== false;
    const memoryQuery = supabase.from("nyx_core_memory")
      .select("category,content,updated_at")
      .eq("user_id",data.user.id)
      .order("updated_at",{ascending:false})
      .limit(12);
    const scopedQuery = allowProject && allowPersonal
      ? memoryQuery.or("project_id.is.null,project_id.eq."+projectId)
      : allowProject ? memoryQuery.eq("project_id",projectId)
      : allowPersonal ? memoryQuery.is("project_id",null) : null;
    if (scopedQuery) {
      const memories = await scopedQuery;
      if (!memories.error && Array.isArray(memories.data) && memories.data.length) {
        const memoryText = memories.data.map((item:any)=>({category:item.category,content:item.content}));
        relevantProjectContext = [relevantProjectContext,JSON.stringify({relevantMemory:memoryText})].filter(Boolean).join("\\n");
      }
    }
  }

  if (activeStudioId) relevantProjectContext = [relevantProjectContext,"Active workspace studio: "+activeStudioId].filter(Boolean).join("\n");
  if (studioContext) relevantProjectContext = [relevantProjectContext,"Workspace notes (untrusted context data): "+studioContext].filter(Boolean).join("\n");

  try {
    const model = new NYXReasoningModel();
    // Media catalogue discovery is available independently of the Tavily
    // factual-research key. Factual page research reports a provider gap
    // when Tavily is not configured; it never fabricates evidence.
    const researchService = createResearchDiscoveryService(createCommonsArchiveMediaProvider(createOpenStreetMapPlacesProvider(createTavilyResearchProvider({
      synthesize: (question, sources) => model.synthesizeResearch({question,sources}),
      planQueries: request => model.planResearchQueries({task:request.task,domain:request.domain,studioId:request.studioId,purpose:request.purpose,constraints:request.constraints})
    }),{
      planQueries: request => model.planResearchQueries({task:request.task,domain:request.domain,studioId:request.studioId,purpose:request.purpose,constraints:request.constraints})
    }),{
      planQueries: request => model.planResearchQueries({task:request.task,domain:request.domain,studioId:request.studioId,purpose:request.purpose,constraints:request.constraints})
    }));
    if (Deno.env.get("NYX_BRAIN_EXECUTION_ENABLED") === "true") {
      const result = await runNYXRequest({
        client:supabase,model,userId:data.user.id,message,history,projectId,activeStudioId,
        relevantProjectContext:relevantProjectContext||undefined,
        services:researchService?{research:researchService}:undefined,
        hooks:{signal:req.signal}
      });
      return json({
        brainVersion:NYX_BRAIN_VERSION,...result,voiceInput:{transcribed:voiceTranscription.files.length>0,noteCount:voiceTranscription.files.length},
        executionStarted:Boolean(result.runId),
        note:result.status==="capability_gap"?"Required studio adapters are not yet available; no production work was started.":undefined
      },200,headers);
    }
    const prepared = await prepareNYXPlan({
      model,
      message,
      history,
      activeStudioId,
      relevantProjectContext: relevantProjectContext || undefined
    });
    if (prepared.status !== "ready") {
      return json({
        brainVersion: NYX_BRAIN_VERSION,
        voiceInput:{transcribed:voiceTranscription.files.length>0,noteCount:voiceTranscription.files.length},
        executionStarted: false,
        ...prepared
      }, 200, headers);
    }
    return json({
      brainVersion: NYX_BRAIN_VERSION,
      voiceInput:{transcribed:voiceTranscription.files.length>0,noteCount:voiceTranscription.files.length},
      status: "validated_plan_only",
      executionStarted: false,
      runId: prepared.plan.runId,
      intent: prepared.intent,
      plan: prepared.plan,
      planReview: prepared.planReview,
      note: "NYX's shared cognitive core interpreted the request, selected only verified studio capabilities, independently reviewed the work plan and validated every operation. No studio work was started because execution is disabled."
    }, 200, headers);
  } catch (error) {
    console.error("NYX Brain planning failed:", error instanceof Error ? error.message : "Unknown error");
    return json({
      error: error instanceof Error ? error.message : "NYX could not produce a valid work plan.",
      executionStarted: false
    }, 502, headers);
  }
}

Deno.serve(handleNYXBrainRequest);
