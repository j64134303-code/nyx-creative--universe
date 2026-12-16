import { createClient } from "npm:@supabase/supabase-js@2";
import { NYXReasoningModel } from "./provider.ts";
import { listRuntimeCapabilities, getRuntimeCapability, registerStudioAdapter } from "./adapter-registry.ts";
import { STUDIO_IDS } from "./studio-catalog.ts";
import type { StudioId, WorkPlan } from "./contracts.ts";
import { compileWorkPlan } from "./plan-graph.ts";
import { runNYXRequest } from "./orchestrator.ts";
import { createResearchDiscoveryService } from "./research-discovery.ts";
import { createTavilyResearchProvider } from "./tavily-research-provider.ts";
import { createCommonsArchiveMediaProvider } from "./media-discovery-provider.ts";
import { createResearchAdapter } from "./research-adapter.ts";
import { createFilmRetrievalAdapter } from "./film-retrieval-adapter.ts";
import { transcribeVoiceAttachments } from "./voice-input.ts";
import { assessMediaContent } from "./media-content-verification.ts";

// Register only the specialist capabilities that have real execution and verification tests.
registerStudioAdapter(createFilmRetrievalAdapter());
registerStudioAdapter(createResearchAdapter());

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
    const playbackCheck={name:"browser_playback",passed:true,detail:"The stored video was decoded, a frame was loaded and seeking succeeded in the creator's browser."};
    const oldVerification=manifest.data.verification||{};
    const verification={...oldVerification,passed:true,complete:true,pendingChecks:[],verifiedAt:new Date().toISOString(),
      checks:[...(oldVerification.checks||[]).filter((item:any)=>item.name!=="browser_playback"),playbackCheck]};
    const saveManifest=await supabase.from("nyx_brain_deliverables").update({verification})
      .eq("id",manifest.data.id).eq("user_id",data.user.id);
    if(saveManifest.error)return json({error:"Playback passed, but NYX could not save the verification record."},500,headers);
    const updateNested=(value:any):any=>{
      if(Array.isArray(value))return value.map(updateNested);
      if(!value||typeof value!=="object")return value;
      if(value.id===assetId)return {...value,metadata:{...(value.metadata||{}),playbackVerified:true,playbackVerification:"stored-file-browser-decoded-and-seeked",durationSeconds:actual}};
      return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,updateNested(item)]));
    };
    const prior=operation.data.result||{};
    const checks=[...((prior.quality?.checks)||[]).filter((item:any)=>item.name!=="browser_playback"),playbackCheck];
    const allChecksPassed=checks.every((item:any)=>item.passed===true);
    const updatedResult={...updateNested(prior),status:allChecksPassed?"completed":"failed",quality:{passed:allChecksPassed,checks}};
    const saveOperation=await supabase.from("nyx_brain_operations")
      .update({status:allChecksPassed?"completed":"failed",result:updatedResult,error:allChecksPassed?null:{code:"QUALITY_GATE_FAILED",message:"A required verification check remains incomplete."},finished_at:new Date().toISOString()})
      .eq("id",operation.data.id).eq("user_id",data.user.id);
    if(saveOperation.error)return json({error:"Playback passed, but NYX could not update the operation status."},500,headers);
    const remaining=await supabase.from("nyx_brain_operations").select("status")
      .eq("run_id",runId).eq("user_id",data.user.id);
    if(remaining.error)return json({error:"Playback was verified, but NYX could not refresh the run status."},500,headers);
    const allFinished=Array.isArray(remaining.data)&&remaining.data.length>0&&remaining.data.every((item:any)=>["completed","skipped"].includes(item.status));
    if(allFinished){
      const runUpdate=await supabase.from("nyx_brain_runs").update({status:"completed",finished_at:new Date().toISOString()})
        .eq("id",runId).eq("user_id",data.user.id);
      if(runUpdate.error)return json({error:"Playback was verified, but NYX could not finalize the run."},500,headers);
      await supabase.from("nyx_brain_events").insert({run_id:runId,operation_id:operation.data.id,user_id:data.user.id,
        event_type:"verification_passed",payload:{assetId,check:"browser_playback"}});
      await supabase.from("nyx_brain_events").insert({run_id:runId,user_id:data.user.id,
        event_type:"run_completed",payload:{status:"completed",completionGate:"browser_playback"}});
    }
    return json({success:true,playbackVerified:true,runCompleted:allFinished,assetId,runId},200,headers);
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
    const researchService = createResearchDiscoveryService(createCommonsArchiveMediaProvider(createTavilyResearchProvider({
      synthesize: (question, sources) => model.synthesizeResearch({question,sources}),
      planQueries: request => model.planResearchQueries({task:request.task,domain:request.domain,studioId:request.studioId,purpose:request.purpose,constraints:request.constraints})
    }),{
      planQueries: request => model.planResearchQueries({task:request.task,domain:request.domain,studioId:request.studioId,purpose:request.purpose,constraints:request.constraints})
    }));
    const capabilities = listRuntimeCapabilities();
    if (Deno.env.get("NYX_BRAIN_EXECUTION_ENABLED") === "true") {
      const result = await runNYXRequest({
        client:supabase,model,userId:data.user.id,message,history,projectId,activeStudioId,
        relevantProjectContext:relevantProjectContext||undefined,
        services:researchService?{research:researchService}:undefined,
        hooks:{signal:req.signal}
      });
      return json({
        brainVersion:"2.0.0",...result,voiceInput:{transcribed:voiceTranscription.files.length>0,noteCount:voiceTranscription.files.length},
        executionStarted:Boolean(result.runId),
        note:result.status==="capability_gap"?"Required studio adapters are not yet available; no production work was started.":undefined
      },200,headers);
    }
    const intent = await model.interpret({
      message,
      history,
      availableStudios: capabilities,
      relevantProjectContext: relevantProjectContext || undefined,
      activeStudioId
    });
    let proposed = await model.plan({ intent, capabilities });
    if (!Array.isArray(proposed.operations) || proposed.operations.length === 0) {
      return json({brainVersion:"2.0.0",status:"capability_gap",executionStarted:false,intent,unresolvedCapabilityGaps:proposed.unresolvedCapabilityGaps||[],note:"The requested work cannot be dispatched until its required studio capabilities have verified adapters. No studio work was started."},200,headers);
    }
    let planReview = await model.reviewPlan({intent,proposedPlan:proposed,capabilities});
    if (!planReview.approved || !planReview.collaborationValid) {
      const feedback = [...planReview.issues,...planReview.missingRequirements.map(item=>"Missing requirement: "+item),...planReview.unnecessaryStudios.map(item=>"Remove unnecessary studio: "+item)].join("\n");
      proposed = await model.plan({intent,capabilities,reviewFeedback:feedback});
      if (!Array.isArray(proposed.operations) || proposed.operations.length === 0) {
        return json({brainVersion:"2.0.0",status:"capability_gap",executionStarted:false,intent,unresolvedCapabilityGaps:proposed.unresolvedCapabilityGaps||[],planReview},200,headers);
      }
      planReview = await model.reviewPlan({intent,proposedPlan:proposed,capabilities});
      if (!planReview.approved || !planReview.collaborationValid) {
        return json({brainVersion:"2.0.0",status:"planning_review_failed",executionStarted:false,intent,planReview,unresolvedCapabilityGaps:proposed.unresolvedCapabilityGaps||[]},200,headers);
      }
    }

    let plan: WorkPlan;
    try {
      plan = compileWorkPlan({
        ...proposed,
        runId: crypto.randomUUID(),
        intent,
        planVersion: 1
      }, getRuntimeCapability);
    } catch (error) {
      return json({brainVersion:"2.0.0",status:"planning_review_failed",executionStarted:false,intent,planReview:{...planReview,approved:false,issues:[...planReview.issues,error instanceof Error?error.message:"The work plan failed capability validation."]}},200,headers);
    }

    // Execution remains disabled unless the runtime owner explicitly enables
    // it after applying the matching migrations and validating the deployment.
    // The default path returns a validated plan and starts no studio work.
    return json({
      brainVersion: "2.0.0",
      voiceInput:{transcribed:voiceTranscription.files.length>0,noteCount:voiceTranscription.files.length},
      status: "validated_plan_only",
      executionStarted: false,
      runId: plan.runId,
      intent: plan.intent,
      plan,
      planReview,
      note: "The new reasoning and planning core validated this work order. Studio execution will only be enabled after all required adapters, persistence and verification gates are connected."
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
