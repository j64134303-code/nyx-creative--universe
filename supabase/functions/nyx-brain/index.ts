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

// Only the standalone Research studio is registered until each other specialist engine passes its adapter tests.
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
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) return json({ error: "Please describe what you want NYX to accomplish." }, 400, headers);
  if (message.length > 20000) return json({ error: "Your request is too long." }, 413, headers);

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
        brainVersion:"2.0.0",...result,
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

    // Deliberate safety boundary: this endpoint is not connected to studio
    // adapters or live execution yet. It returns a validated internal work
    // order only and is not deployed or wired into production at this stage.
    return json({
      brainVersion: "2.0.0",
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
