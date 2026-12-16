import { createClient } from "npm:@supabase/supabase-js@2";
import { NYXReasoningModel } from "./provider.ts";
import { listRuntimeCapabilities, getRuntimeCapability } from "./adapter-registry.ts";
import { compileWorkPlan } from "./plan-graph.ts";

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

  try {
    const model = new NYXReasoningModel();
    const capabilities = listRuntimeCapabilities();
    const intent = await model.interpret({
      message,
      history,
      availableStudios: capabilities
    });
    const proposed = await model.plan({ intent, capabilities });
    if (!Array.isArray(proposed.operations) || proposed.operations.length === 0) {
      return json({brainVersion:"2.0.0",status:"capability_gap",executionStarted:false,intent,unresolvedCapabilityGaps:proposed.unresolvedCapabilityGaps||[],note:"The requested work cannot be dispatched until its required studio capabilities have verified adapters. No studio work was started."},200,headers);
    }
    const plan = compileWorkPlan({
      ...proposed,
      runId: crypto.randomUUID(),
      intent,
      planVersion: 1
    }, getRuntimeCapability);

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
