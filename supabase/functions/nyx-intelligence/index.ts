const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};

/**
 * Legacy chat-only NYX Intelligence is not part of the production request path.
 * Retain this explicit tombstone so old callers cannot create a second brain,
 * bypass the shared studio queue, or silently invoke the retired Gemini stack.
 */
Deno.serve((request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }
  return new Response(JSON.stringify({
    success: false,
    error: "This legacy NYX Intelligence endpoint is retired. Submit creator requests through the canonical NYX execution service.",
    code: "NYX_INTELLIGENCE_RETIRED",
    executionStarted: false,
    canonicalEndpoint: "nyx-core"
  }), { status: 410, headers: corsHeaders });
});
