const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};

/**
 * NYX Brain was a parallel, unconnected orchestration stack.
 * The production app now has one planner and execution route: nyx-core.
 * Keep this authenticated tombstone to fail old callers clearly without
 * creating a second run, writing to legacy Brain tables, or executing work.
 */
Deno.serve((request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return new Response(JSON.stringify({
      success: false,
      error: "This legacy NYX Brain endpoint is retired. Use the canonical NYX execution service.",
      code: "NYX_BRAIN_RETIRED",
      executionStarted: false,
      canonicalEndpoint: "nyx-core"
    }), { status: 410, headers: corsHeaders });
  }
  return new Response(JSON.stringify({
    success: false,
    error: "This legacy NYX Brain endpoint is retired. Your request was not executed or saved. Submit it through NYX chat so the shared production queue can manage it.",
    code: "NYX_BRAIN_RETIRED",
    executionStarted: false,
    canonicalEndpoint: "nyx-core"
  }), { status: 410, headers: corsHeaders });
});
